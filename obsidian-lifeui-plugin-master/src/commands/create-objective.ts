import { normalizePath, Setting, TFile } from 'obsidian';
import type LifeUIPlugin from '../main';
import { TokenInput } from './token-input';
import { WizardModal, type WizardStep } from './wizard-modal';
import {
	applyFrontMatter,
	buildParentWikilink,
	createNoteFromTemplateOrInline,
	findChildCandidates,
	findParentCandidates,
	getDatePrefix,
	getDisplayName,
	getToday,
	isValidDate,
	openNote,
} from './note-creation';

interface ObjectiveData {
	name: string;
	reason: string;
	timespan: string;
	due: string;
	scheduled: string;
	start: string;
	area: TFile | null;
	linkedKRs: TFile[];
}

export function createObjectiveCommand(plugin: LifeUIPlugin): void {
	const initialData: ObjectiveData = {
		name: '',
		reason: '',
		timespan: '',
		due: '',
		scheduled: '',
		start: '',
		area: null,
		linkedKRs: [],
	};

	const steps: WizardStep<ObjectiveData>[] = [
		{
			id: 'name',
			required: true,
			render: (container, data, updateData) => {
				new Setting(container)
					.setName('Name*')
				.setDesc('Required')
				.addText((text) => {
						text.setValue(data.name).onChange((value) => updateData({ name: value }));
						text.inputEl.focus();
					});
				new Setting(container)
					.setName('Reason')
					.setDesc('Why this objective matters')
					.addText((text) => text.setValue(data.reason).onChange((value) => updateData({ reason: value })));
			},
			validate: (data) => validateObjectiveName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0 || data.reason.trim().length > 0,
		},
		{
			id: 'timetable',
			required: false,
			render: (container, data, updateData) => {
				renderDateField(container, 'Timespan', data.timespan, (value) => updateData({ timespan: value }));
				renderDateField(container, 'Due', data.due, (value) => updateData({ due: value }), true);
				renderDateField(container, 'Scheduled', data.scheduled, (value) => updateData({ scheduled: value }), true);
				renderDateField(container, 'Start', data.start, (value) => updateData({ start: value }), true);
			},
			validate: (data) => validateDates(data),
			hasInput: (data) => [data.timespan, data.due, data.scheduled, data.start].some((v) => v.trim().length > 0),
		},
		{
			id: 'area',
			required: false,
			render: (container, data, updateData) => {
				const candidates = findParentCandidates(plugin, 'area', plugin.settings.areasFolder);
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				new Setting(container).setClass('lifeui-wizard-no-border').setName('Related Area').addDropdown((dropdown) => {
					dropdown.addOption('', 'None');
					for (const f of candidates) {
						dropdown.addOption(f.path, getDisplayName(plugin, f));
					}
					if (data.area) dropdown.setValue(data.area.path);
					dropdown.onChange((value) => {
						updateData({ area: value ? plugin.app.vault.getAbstractFileByPath(value) as TFile | null : null });
					});
				});
			},
			hasInput: (data) => data.area !== null,
		},
		{
			id: 'link-key-results',
			required: false,
			render: (container, data, updateData) => {
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				container.createEl('label', { cls: 'lifeui-wizard-step-label lifeui-wizard-no-border', text: 'Related Key Results' });
				const candidates = findChildCandidates(plugin, 'key-result', 'objective', plugin.settings.objectivesFolder);
				new TokenInput(container, {
					candidates,
					displayName: (f) => getDisplayName(plugin, f),
					initialSelection: data.linkedKRs,
					onChange: (selected) => updateData({ linkedKRs: selected }),
				});
			},
			hasInput: (data) => data.linkedKRs.length > 0,
		},
	];

	new WizardModal(plugin.app, plugin, 'Create Objective', steps, initialData, async (data) => {
		const plainName = data.name.trim();
		const fileName = `${getDatePrefix()}${plainName}.md`;
		const folderPath = normalizePath(plugin.settings.objectivesFolder);
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'objective',
			templatePath: plugin.settings.objectiveTemplate,
			templateValues: {
				name: plainName,
				aliases: `["${plainName}"]`,
				object: 'objective',
				reason: data.reason,
				timespan: data.timespan,
				due: data.due,
				scheduled: data.scheduled,
				start: data.start,
				done: '',
				cancelled: '',
				created: getToday(),
				parent: data.area ? buildParentWikilink(data.area.basename) : '',
				status: 'unprocessed',
			},
		});
		await applyFrontMatter(plugin, file, {
			aliases: [plainName],
			object: 'objective',
			reason: data.reason,
			timespan: data.timespan,
			due: data.due,
			scheduled: data.scheduled,
			start: data.start,
			done: '',
			cancelled: '',
			created: getToday(),
			parent: data.area ? buildParentWikilink(data.area.basename) : '',
			status: 'unprocessed',
		});
		for (const child of data.linkedKRs) {
			await applyFrontMatter(plugin, child, { parent: buildParentWikilink(file.basename) });
		}
		openNote(plugin, file);
	}).open();
}

function validateObjectiveName(plugin: LifeUIPlugin, name: string): string | null {
	const trimmed = name.trim();
	if (!trimmed) return 'Name is required.';
	const fileName = `${getDatePrefix()}${trimmed}.md`;
	const folderPath = normalizePath(plugin.settings.objectivesFolder);
	const fullPath = normalizePath(`${folderPath}/${fileName}`);
	if (plugin.app.vault.getAbstractFileByPath(fullPath)) {
		return `A file named "${fileName}" already exists in ${folderPath}.`;
	}
	return null;
}

function validateDates(data: ObjectiveData): string | null {
	const entries: Array<[string, string]> = [
		['Due', data.due],
		['Scheduled', data.scheduled],
		['Start', data.start],
	];
	for (const [label, value] of entries) {
		if (value.trim() && !isValidDate(value)) {
			return `${label} must be a valid date in YYYY-MM-DD format.`;
		}
	}
	return null;
}

function renderDateField(
	container: HTMLElement,
	label: string,
	value: string,
	onChange: (value: string) => void,
	isDate = false
): void {
	new Setting(container).setName(label).addText((text) => {
		text.setValue(value).onChange(onChange);
		if (isDate) text.setPlaceholder('YYYY-MM-DD'); // eslint-disable-line obsidianmd/ui/sentence-case
	});
}
