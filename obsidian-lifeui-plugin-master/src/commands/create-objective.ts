import { normalizePath, Setting, TFile } from 'obsidian';
import { renderDatePicker } from './date-picker';
import { renderTimespanPicker } from './timespan-picker';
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
	openNote,
} from './note-creation';

const REQUIRED_DESCRIPTION = '(Required)';
const OBJECTIVE_REASON_DESCRIPTION = 'Why does this Objective matter?';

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

export function createObjectiveCommand(plugin: LifeUIPlugin, initialArea?: TFile): void {
	const initialData: ObjectiveData = {
		name: '',
		reason: '',
		timespan: '',
		due: '',
		scheduled: '',
		start: '',
		area: initialArea ?? null,
		linkedKRs: [],
	};

	const steps: WizardStep<ObjectiveData>[] = [
		{
			id: 'name',
			required: true,
			render: (container, data, updateData) => {
				new Setting(container)
					.setName('Name*')
					.setDesc(REQUIRED_DESCRIPTION)
					.addText((text) => {
						text.setValue(data.name).onChange((value) => updateData({ name: value }));
						text.inputEl.focus();
					});
			},
			validate: (data) => validateObjectiveName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0,
		},
		{
			id: 'reason',
			required: false,
			render: (container, data, updateData) => {
				new Setting(container)
					.setName('Reason')
					.setDesc(OBJECTIVE_REASON_DESCRIPTION)
					.addText((text) => {
						text.setValue(data.reason).onChange((value) => updateData({ reason: value }));
						text.inputEl.focus();
					});
			},
			hasInput: (data) => data.reason.trim().length > 0,
		},
		{
			id: 'timetable',
			required: false,
			render: (container, data, updateData, wizard) => {
				renderTimespanPicker(container, data.timespan, (value) => updateData({ timespan: value }));
				renderDatePicker(container, 'Due', data.due, (value) => updateData({ due: value }));
				renderDatePicker(container, 'Scheduled', data.scheduled, (value) => updateData({ scheduled: value }));
				renderDatePicker(container, 'Start', data.start, (value) => updateData({ start: value }));
				wizard.focusNext();
			},
			validate: (data) => validateDates(data),
			hasInput: (data) => [data.timespan, data.due, data.scheduled, data.start].some((v) => v.trim().length > 0),
		},
		{
			id: 'area',
			required: false,
			render: (container, data, updateData) => {
				const candidates = findParentCandidates(plugin, 'area', plugin.resolvePath('areasFolder'));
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
			render: (container, data, updateData, wizard) => {
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				container.createEl('label', { cls: 'lifeui-wizard-step-label lifeui-wizard-no-border', text: 'Related Key Results' });
				const candidates = findChildCandidates(plugin, 'key-result', 'objective', plugin.resolvePath('objectivesFolder'));
				new TokenInput(container, {
					candidates,
					displayName: (f) => getDisplayName(plugin, f),
					initialSelection: data.linkedKRs,
					onChange: (selected) => updateData({ linkedKRs: selected }),
				});
				wizard.focusCreate();
			},
			hasInput: (data) => data.linkedKRs.length > 0,
		},
	];

	new WizardModal(plugin.app, plugin, 'New Objective', steps, initialData, async (data) => {
		const plainName = data.name.trim();
		const fileName = `${getDatePrefix()}${plainName}.md`;
		const folderPath = normalizePath(plugin.resolvePath('objectivesFolder'));
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'objective',
			templatePath: plugin.resolvePath('objectiveTemplate'),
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
	const folderPath = normalizePath(plugin.resolvePath('objectivesFolder'));
	const fullPath = normalizePath(`${folderPath}/${fileName}`);
	if (plugin.app.vault.getAbstractFileByPath(fullPath)) {
		return `A file named "${fileName}" already exists in ${folderPath}.`;
	}
	return null;
}

function validateDates(_data: ObjectiveData): string | null {
	return null;
}
