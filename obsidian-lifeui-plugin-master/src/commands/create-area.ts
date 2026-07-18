import { normalizePath, Setting, TFile } from 'obsidian';
import type LifeUIPlugin from '../main';
import { TokenInput } from './token-input';
import { WizardModal, type WizardStep } from './wizard-modal';
import {
	applyFrontMatter,
	buildParentWikilink,
	createNoteFromTemplateOrInline,
	findChildCandidates,
	getDisplayName,
	getToday,
	openNote,
} from './note-creation';

const REQUIRED_DESCRIPTION = '(Required)';

interface AreaData {
	name: string;
	linkedObjectives: TFile[];
}

export function createAreaCommand(plugin: LifeUIPlugin): void {
	const initialData: AreaData = { name: '', linkedObjectives: [] };
	const steps: WizardStep<AreaData>[] = [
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
			validate: (data) => validateAreaName(plugin, data.name),
			hasInput: (data) => data.name.trim().length > 0,
		},
		{
			id: 'link-objectives',
			required: false,
			render: (container, data, updateData, wizard) => {
				// eslint-disable-next-line obsidianmd/ui/sentence-case
				container.createEl('label', { cls: 'lifeui-wizard-step-label lifeui-wizard-no-border', text: 'Related Objectives' });
				const candidates = findChildCandidates(plugin, 'objective', 'area', plugin.resolvePath('areasFolder'));
				new TokenInput(container, {
					candidates,
					displayName: (f) => getDisplayName(plugin, f),
					initialSelection: data.linkedObjectives,
					onChange: (selected) => updateData({ linkedObjectives: selected }),
				});
				wizard.focusCreate();
			},
			hasInput: (data) => data.linkedObjectives.length > 0,
		},
	];

	new WizardModal(plugin.app, plugin, 'New Area', steps, initialData, async (data) => {
		const name = data.name.trim();
		const folderPath = normalizePath(plugin.resolvePath('areasFolder'));
		const fileName = `${name}.md`;
		const file = await createNoteFromTemplateOrInline(plugin, {
			folderPath,
			fileName,
			noteType: 'area',
			templatePath: plugin.resolvePath('areaTemplate'),
			templateValues: {
				name,
				aliases: `["${name}"]`,
				object: 'area',
				created: getToday(),
			},
		});
		await applyFrontMatter(plugin, file, {
			aliases: [name],
			object: 'area',
			created: getToday(),
		});
		for (const child of data.linkedObjectives) {
			await applyFrontMatter(plugin, child, { parent: buildParentWikilink(name) });
		}
		openNote(plugin, file);
	}).open();
}

function validateAreaName(plugin: LifeUIPlugin, name: string): string | null {
	const trimmed = name.trim();
	if (!trimmed) return 'Name is required.';
	const folderPath = normalizePath(plugin.resolvePath('areasFolder'));
	const fullPath = normalizePath(`${folderPath}/${trimmed}.md`);
	const existing = plugin.app.vault.getAbstractFileByPath(fullPath);
	if (existing) return `A file named "${trimmed}.md" already exists in ${folderPath}.`;
	return null;
}
