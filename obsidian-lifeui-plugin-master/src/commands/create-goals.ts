import { Modal, normalizePath, TFile } from 'obsidian';
import type LifeUIPlugin from '../main';
import { fmStr } from '../utils/fm-str';
import {
	applyFrontMatter,
	createNoteFromTemplateOrInline,
	getToday,
	openNote,
} from './note-creation';

export async function createOrOpenGoals(plugin: LifeUIPlugin): Promise<void> {
	const goalsPath = normalizePath(plugin.resolvePath('goalsFile'));
	const file = plugin.app.vault.getAbstractFileByPath(goalsPath);

	if (file instanceof TFile) {
		await handleExistingGoals(plugin, file);
		return;
	}

	const lastSlash = goalsPath.lastIndexOf('/');
	const folderPath = lastSlash > 0 ? goalsPath.substring(0, lastSlash) : '/';
	const fileName = lastSlash >= 0 ? goalsPath.substring(lastSlash + 1) : goalsPath;
	const basename = fileName.replace(/\.md$/i, '');
	const newFile = await createNoteFromTemplateOrInline(plugin, {
		folderPath,
		fileName,
		noteType: 'goals',
		templatePath: plugin.resolvePath('goalsTemplate'),
		templateValues: {
			name: basename,
			aliases: `["${basename}"]`,
			object: 'goals',
			created: getToday(),
		},
	});
	await applyFrontMatter(plugin, newFile, {
		aliases: [basename],
		object: 'goals',
	});
	openNote(plugin, newFile);
}

async function handleExistingGoals(plugin: LifeUIPlugin, file: TFile): Promise<void> {
	const cache = plugin.app.metadataCache.getFileCache(file);
	const rawObject = cache?.frontmatter?.object as unknown;
	const objectType = rawObject ? fmStr(rawObject).toLowerCase() : '';
	const rawAliases = cache?.frontmatter?.aliases as unknown;
	const hasAliases = Array.isArray(rawAliases) && rawAliases.length > 0 && typeof rawAliases[0] === 'string' && rawAliases[0].trim() !== '';
	const content = await plugin.app.vault.read(file);
	const hasCodeblock = content.includes('```lifeui-board');

	if (objectType === 'goals' && hasAliases && hasCodeblock) {
		openNote(plugin, file);
		return;
	}

	const basename = file.basename;
	const missing: string[] = [];
	if (objectType !== 'goals') missing.push('object: goals');
	if (!hasAliases) missing.push('aliases');
	if (!hasCodeblock) missing.push('lifeui-board codeblock');

	new GoalsRepairModal(plugin, missing, async (repair) => {
		if (repair) {
			await applyFrontMatter(plugin, file, {
				aliases: [basename],
				object: 'goals',
			});
			if (!hasCodeblock) {
				const newContent = content.trim() + '\n\n```lifeui-board\n```\n';
				await plugin.app.vault.modify(file, newContent);
			}
		}
		openNote(plugin, file);
	}).open();
}

class GoalsRepairModal extends Modal {
	private readonly onDecision: (repair: boolean) => Promise<void>;
	private readonly missing: string[];

	constructor(
		plugin: LifeUIPlugin,
		missing: string[],
		onDecision: (repair: boolean) => Promise<void>
	) {
		super(plugin.app);
		this.onDecision = onDecision;
		this.missing = missing;
		this.titleEl.textContent = 'Goals file needs repair';
	}

	override onOpen(): void {
		this.contentEl.empty();
		const message = this.contentEl.createEl('p');
		message.textContent = `The goals file exists but is missing: ${this.missing.join(', ')}. Repair it now?`;
		const footer = this.contentEl.createDiv({ cls: 'lifeui-wizard-footer' });
		const repairBtn = footer.createEl('button', { text: 'Repair', cls: 'mod-cta' });
		const openBtn = footer.createEl('button', { text: 'Open as-is' });
		repairBtn.addEventListener('click', () => {
			this.close();
			void this.onDecision(true);
		});
		openBtn.addEventListener('click', () => {
			this.close();
			void this.onDecision(false);
		});
	}
}
