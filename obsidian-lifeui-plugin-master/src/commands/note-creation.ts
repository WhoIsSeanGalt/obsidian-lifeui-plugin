import { normalizePath, Notice, Plugin, TFile, TFolder } from 'obsidian';
import type LifeUIPlugin from '../main';
import { fmStr } from '../utils/fm-str';
import { extractWikilinkTarget } from '../utils/parent-resolver';

export function getToday(): string {
	return window.moment().format('YYYY-MM-DD');
}

export function getDatePrefix(): string {
	return getToday() + ' ';
}

export function getDisplayName(plugin: Plugin, file: TFile): string {
	const cache = plugin.app.metadataCache.getFileCache(file);
	const rawAliases = cache?.frontmatter?.aliases as unknown;
	if (Array.isArray(rawAliases) && rawAliases.length > 0 && typeof rawAliases[0] === 'string' && rawAliases[0].trim()) {
		return rawAliases[0].trim();
	}
	return file.basename;
}

export function buildBodyCodeblocks(type: 'goals' | 'area' | 'objective' | 'key-result' | 'project', name = ''): string {
	const parts: string[] = [];

	if (name) parts.push(`# ${name}`);

	switch (type) {
		case 'goals':
			parts.push('```lifeui-kanban\n```');
			break;
		case 'area':
			parts.push('```lifeui-kanban\n```');
			break;
		case 'objective':
			parts.push('```lifeui-progress\n```');
			parts.push('```lifeui-kanban\n```');
			break;
		case 'key-result':
			parts.push('```lifeui-progress\n```');
			parts.push('```lifeui-kanban\n```');
			break;
		case 'project':
			parts.push('```lifeui-progress\n```');
			parts.push('## Purpose');
			parts.push('## Outcome Visioning');
			parts.push('```lifeui-kanban\n```');
			parts.push('## Brainstorming');
			parts.push('## Organizing');
			parts.push('## Next Actions');
			break;
	}

	return parts.join('\n\n');
}

export function buildParentWikilink(basename: string): string {
	return `[[${basename}]]`;
}

export async function ensureFolder(plugin: Plugin, folderPath: string): Promise<void> {
	const normalized = normalizePath(folderPath);
	if (!normalized || normalized === '/') return;
	const existing = plugin.app.vault.getAbstractFileByPath(normalized);
	if (existing instanceof TFolder) return;
	if (existing) throw new Error(`A file exists at the destination folder path: ${normalized}`);
	const parentIndex = normalized.lastIndexOf('/');
	if (parentIndex > 0) {
		await ensureFolder(plugin, normalized.substring(0, parentIndex));
	}
	await plugin.app.vault.createFolder(normalized);
}

export async function createNoteFile(plugin: Plugin, folderPath: string, fileName: string, body: string): Promise<TFile> {
	const normalized = normalizePath(`${folderPath}/${fileName}`);
	const existing = plugin.app.vault.getAbstractFileByPath(normalized);
	if (existing) throw new Error(`A file named "${fileName}" already exists.`);
	return plugin.app.vault.create(normalized, body);
}

export function getObjectType(plugin: Plugin, file: TFile): string | null {
	const cache = plugin.app.metadataCache.getFileCache(file);
	const rawObject = cache?.frontmatter?.object as unknown;
	return rawObject ? fmStr(rawObject).toLowerCase() : null;
}

export function isFileInFolder(file: TFile, folderPath: string): boolean {
	const normalized = normalizePath(folderPath);
	const parentPath = file.parent?.path ?? '';
	return parentPath === normalized || parentPath.startsWith(normalized + '/');
}

export function resolveParentFile(plugin: Plugin, childFile: TFile, parentType: string, expectedFolder: string): TFile | null {
	const cache = plugin.app.metadataCache.getFileCache(childFile);
	const parentProp = fmStr(cache?.frontmatter?.parent);
	const target = extractWikilinkTarget(parentProp);
	if (!target) return null;

	const candidates = plugin.app.vault.getMarkdownFiles().filter((f) => {
		if (f.basename !== target) return false;
		const type = getObjectType(plugin, f);
		if (type !== parentType) return false;
		if (!isFileInFolder(f, expectedFolder)) return false;
		return true;
	});

	if (candidates.length !== 1) return null;
	return candidates[0] ?? null;
}

export function findChildCandidates(plugin: Plugin, childType: string, parentType: string, expectedFolder: string): TFile[] {
	const results: TFile[] = [];
	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const type = getObjectType(plugin, f);
		if (type !== childType) continue;
		const parent = resolveParentFile(plugin, f, parentType, expectedFolder);
		if (parent) continue;
		results.push(f);
	}
	return results.sort((a, b) => getDisplayName(plugin, a).localeCompare(getDisplayName(plugin, b)));
}

export function findParentCandidates(plugin: Plugin, parentType: string, expectedFolder: string): TFile[] {
	const results: TFile[] = [];
	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const type = getObjectType(plugin, f);
		if (type !== parentType) continue;
		if (!isFileInFolder(f, expectedFolder)) continue;
		results.push(f);
	}
	return results.sort((a, b) => getDisplayName(plugin, a).localeCompare(getDisplayName(plugin, b)));
}

export interface TemplateValues {
	name?: string;
	aliases?: string;
	object?: string;
	reason?: string;
	subtitle?: string;
	timespan?: string;
	due?: string;
	scheduled?: string;
	start?: string;
	done?: string;
	cancelled?: string;
	created?: string;
	status?: string;
	parent?: string;
	tracking?: string;
	target?: string;
	direction?: string;
	progress?: string;
}

export function substituteTemplate(template: string, values: TemplateValues): string {
	let result = template;
	const entries = Object.entries(values) as Array<[keyof TemplateValues, string]>;
	for (const [key, value] of entries) {
		result = result.replace(new RegExp(`{{${key}}}`, 'g'), () => value ?? '');
	}
	return result;
}

export async function loadTemplate(plugin: Plugin, templatePath: string): Promise<string | null> {
	const normalized = normalizePath(templatePath);
	if (!normalized) return null;
	const file = plugin.app.vault.getAbstractFileByPath(normalized);
	if (!(file instanceof TFile)) return null;
	return plugin.app.vault.cachedRead(file);
}

export async function createNoteFromTemplateOrInline(
	plugin: LifeUIPlugin,
	options: {
		folderPath: string;
		fileName: string;
		noteType: 'goals' | 'area' | 'objective' | 'key-result' | 'project';
		templatePath: string;
		templateValues?: TemplateValues;
	}
): Promise<TFile> {
	const template = options.templatePath ? await loadTemplate(plugin, options.templatePath) : null;
	const body = template !== null
		? substituteTemplate(template, options.templateValues ?? {})
		: buildBodyCodeblocks(options.noteType, options.templateValues?.name ?? '');
	await ensureFolder(plugin, options.folderPath);
	return createNoteFile(plugin, options.folderPath, options.fileName, body);
}

export async function applyFrontMatter(plugin: Plugin, file: TFile, properties: Record<string, unknown>): Promise<void> {
	await plugin.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		for (const [key, value] of Object.entries(properties)) {
			frontmatter[key] = value;
		}
	});
}

export function openNote(plugin: Plugin, file: TFile): void {
	void plugin.app.workspace.openLinkText(file.basename, '', false);
}

export function showNotice(message: string): void {
	new Notice(message);
}
