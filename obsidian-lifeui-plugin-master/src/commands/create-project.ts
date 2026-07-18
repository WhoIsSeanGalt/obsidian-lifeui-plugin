import { normalizePath, Setting, TFile } from 'obsidian';
import { renderDatePicker } from './date-picker';
import { renderTimespanPicker } from './timespan-picker';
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
	openNote,
} from './note-creation';

const REQUIRED_DESCRIPTION = '(Required)';
const PROJECT_SUBTITLE_DESCRIPTION = 'How does this Project get accomplished?';

interface ProjectData {
	name: string;
	subtitle: string;
	timespan: string;
	due: string;
	scheduled: string;
	start: string;
	keyResult: TFile | null;
}

export function createProjectCommand(plugin: LifeUIPlugin, initialKeyResult?: TFile): void {
	const initialData: ProjectData = {
		name: '',
		subtitle: '',
		timespan: '',
		due: '',
		scheduled: '',
		start: '',
		keyResult: initialKeyResult ?? null,
	};

	const steps: WizardStep<ProjectData>[] = [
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
			validate: (data) => validateProjectName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0,
		},
		{
			id: 'subtitle',
			required: false,
			render: (container, data, updateData) => {
				new Setting(container)
					.setName('Subtitle')
					.setDesc(PROJECT_SUBTITLE_DESCRIPTION)
					.addText((text) => {
						text.setValue(data.subtitle).onChange((value) => updateData({ subtitle: value }));
						text.inputEl.focus();
					});
			},
			hasInput: (data) => data.subtitle.trim().length > 0,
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
			id: 'key-result',
			required: false,
			render: (container, data, updateData, wizard) => {
				const candidates = findParentCandidates(plugin, 'key-result', plugin.resolvePath('keyResultsFolder'));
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
				wizard.focusCreate();
			},
			hasInput: (data) => data.keyResult !== null,
		},
	];

	new WizardModal(plugin.app, plugin, 'New Project', steps, initialData, async (data) => {
		const plainName = data.name.trim();
		const fileName = `${getDatePrefix()}${plainName}.md`;
		const folderPath = normalizePath(plugin.resolvePath('projectsFolder'));
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'project',
			templatePath: plugin.resolvePath('projectTemplate'),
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
	const folderPath = normalizePath(plugin.resolvePath('projectsFolder'));
	const fullPath = normalizePath(`${folderPath}/${fileName}`);
	if (plugin.app.vault.getAbstractFileByPath(fullPath)) {
		return `A file named "${fileName}" already exists in ${folderPath}.`;
	}
	return null;
}

function validateDates(_data: ProjectData): string | null {
	return null;
}
