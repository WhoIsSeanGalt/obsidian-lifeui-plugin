import { normalizePath, Setting, TFile } from 'obsidian';
import type LifeUIPlugin from '../main';
import { WizardModal, type WizardStep } from './wizard-modal';
import {
	applyFrontMatter,
	buildParentWikilink,
	createNoteFromTemplateOrInline,
	findParentCandidates,
	getDatePrefix,
	getDisplayName,
	getToday,
	isValidDate,
	openNote,
} from './note-creation';

interface ProjectData {
	name: string;
	subtitle: string;
	timespan: string;
	due: string;
	scheduled: string;
	start: string;
	keyResult: TFile | null;
}

export function createProjectCommand(plugin: LifeUIPlugin): void {
	const initialData: ProjectData = {
		name: '',
		subtitle: '',
		timespan: '',
		due: '',
		scheduled: '',
		start: '',
		keyResult: null,
	};

	const steps: WizardStep<ProjectData>[] = [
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
					.setName('Subtitle')
					.setDesc('How this project will be accomplished')
					.addText((text) => text.setValue(data.subtitle).onChange((value) => updateData({ subtitle: value })));
			},
			validate: (data) => validateProjectName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0 || data.subtitle.trim().length > 0,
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
			id: 'key-result',
			required: false,
			render: (container, data, updateData) => {
				const candidates = findParentCandidates(plugin, 'key-result', plugin.settings.keyResultsFolder);
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				new Setting(container).setClass('lifeui-wizard-no-border').setName('Related Key Result').addDropdown((dropdown) => {
					dropdown.addOption('', 'None');
					for (const f of candidates) {
						dropdown.addOption(f.path, getDisplayName(plugin, f));
					}
					if (data.keyResult) dropdown.setValue(data.keyResult.path);
					dropdown.onChange((value) => {
						updateData({ keyResult: value ? (plugin.app.vault.getAbstractFileByPath(value) as TFile | null) : null });
					});
				});
			},
			hasInput: (data) => data.keyResult !== null,
		},
	];

	new WizardModal(plugin.app, plugin, 'Create Project', steps, initialData, async (data) => {
		const plainName = data.name.trim();
		const fileName = `${getDatePrefix()}${plainName}.md`;
		const folderPath = normalizePath(plugin.settings.projectsFolder);
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'project',
			templatePath: plugin.settings.projectTemplate,
			templateValues: {
				name: plainName,
				aliases: `["${plainName}"]`,
				object: 'project',
				subtitle: data.subtitle,
				timespan: data.timespan,
				due: data.due,
				scheduled: data.scheduled,
				start: data.start,
				done: '',
				cancelled: '',
				created: getToday(),
				parent: data.keyResult ? buildParentWikilink(data.keyResult.basename) : '',
				status: 'unprocessed',
			},
		});
		await applyFrontMatter(plugin, file, {
			aliases: [plainName],
			object: 'project',
			subtitle: data.subtitle,
			timespan: data.timespan,
			due: data.due,
			scheduled: data.scheduled,
			start: data.start,
			done: '',
			cancelled: '',
			created: getToday(),
			parent: data.keyResult ? buildParentWikilink(data.keyResult.basename) : '',
			status: 'unprocessed',
		});
		openNote(plugin, file);
	}).open();
}

function validateProjectName(plugin: LifeUIPlugin, name: string): string | null {
	const trimmed = name.trim();
	if (!trimmed) return 'Name is required.';
	const fileName = `${getDatePrefix()}${trimmed}.md`;
	const folderPath = normalizePath(plugin.settings.projectsFolder);
	const fullPath = normalizePath(`${folderPath}/${fileName}`);
	if (plugin.app.vault.getAbstractFileByPath(fullPath)) {
		return `A file named "${fileName}" already exists in ${folderPath}.`;
	}
	return null;
}

function validateDates(data: ProjectData): string | null {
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
