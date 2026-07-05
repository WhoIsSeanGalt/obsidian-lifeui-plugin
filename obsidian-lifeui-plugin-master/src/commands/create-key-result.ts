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

interface KeyResultData {
	name: string;
	tracking: string;
	direction: string;
	target: string;
	progress: string;
	timespan: string;
	due: string;
	scheduled: string;
	start: string;
	objective: TFile | null;
	linkedProjects: TFile[];
}

export function createKeyResultCommand(plugin: LifeUIPlugin): void {
	const initialData: KeyResultData = {
		name: '',
		tracking: 'auto',
		direction: 'up',
		target: '',
		progress: '0',
		timespan: '',
		due: '',
		scheduled: '',
		start: '',
		objective: null,
		linkedProjects: [],
	};

	const steps: WizardStep<KeyResultData>[] = [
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
			},
			validate: (data) => validateKeyResultName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0,
		},
		{
			id: 'tracking',
			required: true,
			render: (container, data, updateData, wizard) => {
				new Setting(container)
					.setClass('lifeui-kr-tracking-toggle')
					.setName('Auto tracking')
					.addToggle((toggle) => {
						toggle.setValue(data.tracking === 'auto');
						toggle.onChange((value) => {
								const tracking = value ? 'auto' : 'manual';
								updateData({ tracking });
								wizard.refreshTitle();
								renderTrackingHelp(container, tracking);
								renderTrackingDetails(container, { ...data, tracking }, updateData);
							});
					});
				renderTrackingHelp(container, data.tracking);
				renderTrackingDetails(container, data, updateData);
			},
			validate: (data) => validateTracking(data),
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
			id: 'objective',
			required: false,
			render: (container, data, updateData) => {
				const candidates = findParentCandidates(plugin, 'objective', plugin.settings.objectivesFolder);
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				new Setting(container).setClass('lifeui-wizard-no-border').setName('Related Objective').addDropdown((dropdown) => {
					dropdown.addOption('', 'None');
					for (const f of candidates) {
						dropdown.addOption(f.path, getDisplayName(plugin, f));
					}
					if (data.objective) dropdown.setValue(data.objective.path);
					dropdown.onChange((value) => {
						const file = value ? plugin.app.vault.getAbstractFileByPath(value) : null;
						updateData({ objective: file instanceof TFile ? file : null });
					});
					if (data.objective) dropdown.setValue(data.objective.path);
				});
			},
			hasInput: (data) => data.objective !== null,
		},
		{
			id: 'link-projects',
			required: false,
			render: (container, data, updateData) => {
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				container.createEl('label', { cls: 'lifeui-wizard-step-label lifeui-wizard-no-border', text: 'Related Projects' });
				const candidates = findChildCandidates(plugin, 'project', 'key-result', plugin.settings.keyResultsFolder);
				new TokenInput(container, {
					candidates,
					displayName: (f) => getDisplayName(plugin, f),
					initialSelection: data.linkedProjects,
					onChange: (selected) => updateData({ linkedProjects: selected }),
				});
			},
			hasInput: (data) => data.linkedProjects.length > 0,
		},
	];

	new WizardModal(plugin.app, plugin, 'Create Key Result', steps, initialData, async (data) => {
		const plainName = data.name.trim();
		const fileName = `${getDatePrefix()}${plainName}.md`;
		const folderPath = normalizePath(plugin.settings.keyResultsFolder);
		const isManual = data.tracking === 'manual';
		const targetNum = isManual ? Number(data.target) : 0;
		const progressNum = isManual ? Number(data.progress) : 0;
		const properties: Record<string, unknown> = {
			aliases: [plainName],
			object: 'key-result',
			timespan: data.timespan,
			due: data.due,
			scheduled: data.scheduled,
			start: data.start,
			done: '',
			cancelled: '',
			created: getToday(),
			tracking: data.tracking,
			parent: data.objective ? buildParentWikilink(data.objective.basename) : '',
			status: 'unprocessed',
		};
		if (isManual) {
			properties.target = targetNum;
			properties.direction = data.direction;
			properties.progress = progressNum;
		}
		const templateValues = {
			name: plainName,
			aliases: `["${plainName}"]`,
			object: 'key-result',
			timespan: data.timespan,
			due: data.due,
			scheduled: data.scheduled,
			start: data.start,
			done: '',
			cancelled: '',
			created: getToday(),
			tracking: data.tracking,
			target: isManual ? String(targetNum) : '',
			direction: isManual ? data.direction : '',
			progress: isManual ? String(progressNum) : '',
			parent: data.objective ? buildParentWikilink(data.objective.basename) : '',
			status: 'unprocessed',
		};
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'key-result',
			templatePath: plugin.settings.keyResultTemplate,
			templateValues,
		});
		await applyFrontMatter(plugin, file, properties);
		for (const child of data.linkedProjects) {
			await applyFrontMatter(plugin, child, { parent: buildParentWikilink(file.basename) });
		}
		openNote(plugin, file);
	}).open();
}

function renderTrackingHelp(container: HTMLElement, tracking: string): void {
	const existing = container.querySelectorAll('.lifeui-kr-help');
	Array.from(existing).forEach((el) => el.remove());
	const text = tracking === 'auto'
		? 'Auto tracking calculates progress by rolling up completed tasks from linked projects and notes.'
		: 'Manual tracking lets you set a target value and update progress yourself.';
	container.createEl('p', { cls: 'lifeui-kr-help setting-item-description', text });
}

function renderTrackingDetails(container: HTMLElement, data: KeyResultData, updateData: (patch: Partial<KeyResultData>) => void): void {
	// Remove any previously rendered manual controls to avoid duplicates when toggling
	const existing = container.querySelectorAll('.lifeui-kr-manual-controls');
	Array.from(existing).forEach((el) => el.remove());

	if (data.tracking !== 'manual') return;

	const wrapper = container.createDiv({ cls: 'lifeui-kr-manual-controls' });
	new Setting(wrapper)
		.setName('Direction')
		.addDropdown((dropdown) => {
			dropdown.addOption('up', 'Up');
			dropdown.addOption('down', 'Down');
			dropdown.setValue(data.direction);
			dropdown.onChange((value) => updateData({ direction: value }));
		});
	new Setting(wrapper)
		.setName('Target')
				.addText((text) => text.setValue(data.target).onChange((value) => updateData({ target: value })));
	new Setting(wrapper)
		.setName('Progress')
				.addText((text) => text.setValue(data.progress).onChange((value) => updateData({ progress: value })));
}

function validateKeyResultName(plugin: LifeUIPlugin, name: string): string | null {
	const trimmed = name.trim();
	if (!trimmed) return 'Name is required.';
	const fileName = `${getDatePrefix()}${trimmed}.md`;
	const folderPath = normalizePath(plugin.settings.keyResultsFolder);
	const fullPath = normalizePath(`${folderPath}/${fileName}`);
	if (plugin.app.vault.getAbstractFileByPath(fullPath)) {
		return `A file named "${fileName}" already exists in ${folderPath}.`;
	}
	return null;
}

function validateTracking(data: KeyResultData): string | null {
	if (data.tracking !== 'auto' && data.tracking !== 'manual') {
		return 'Tracking must be Auto or Manual.';
	}
	if (data.tracking === 'manual') {
		if (data.target.trim() && isNaN(Number(data.target))) return 'Target must be a number.';
		if (data.progress.trim() && isNaN(Number(data.progress))) return 'Progress must be a number.';
	}
	return null;
}

function validateDates(data: KeyResultData): string | null {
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
