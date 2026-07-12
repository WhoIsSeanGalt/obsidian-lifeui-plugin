/**
 * vault.on('rename') handler — PRD §4 / G13 spec.
 *
 * When a LifeUI-managed note (Area, Objective, Key Result, or Project) is
 * renamed, this handler:
 *
 *  1. Skips folder-only moves (basename unchanged).
 *  2. Finds all child notes whose `parent` wikilink resolves (via
 *     metadataCache) to the renamed file and updates them to use the new
 *     basename, preserving any display text (`[[Old|Display]]` → `[[New|Display]]`).
 *  3. For ambiguous cases where two or more notes share the old basename and
 *     the folder-aware rule cannot select a unique candidate, skips those
 *     children and surfaces an Obsidian Notice + console warning.
 *  4. For date-prefixed notes (Objective / Key Result / Project): rewrites
 *     `aliases[0]` in the renamed note only when the plain-name portion
 *     (date-prefix-stripped) actually changed. If only the date prefix changed
 *     the alias is already correct — no write is made (see comment below).
 *  5. For Area notes: rewrites `aliases[0]` to the new basename only when the
 *     current `aliases[0]` matches the old basename, preserving custom aliases.
 */

import { normalizePath, Notice, Plugin, TFile } from 'obsidian';
import { fmStr } from './fm-str';
import { PATH_DEFAULTS } from '../settings';

/** Regex that strips a leading YYYY-MM-DD date prefix from a basename. */
const DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2} /;

/** Extract the plain name from a date-prefixed basename (or return the basename as-is). */
function stripDatePrefix(basename: string): string {
	return basename.replace(DATE_PREFIX_RE, '');
}

/**
 * Object types that LifeUI manages.  Maps to the child-type lookup tables used
 * for the folder-aware disambiguation (mirrors PRD §2 hierarchy).
 */
const MANAGED_TYPES = ['area', 'objective', 'key-result', 'project'] as const;
type ManagedType = (typeof MANAGED_TYPES)[number];

function isManagedType(value: string): value is ManagedType {
	return (MANAGED_TYPES as readonly string[]).includes(value);
}

/**
 * Return true when `file` lives inside `folderPath` or any of its subfolders.
 */
function isFileInFolder(file: TFile, folderPath: string): boolean {
	const normalized = normalizePath(folderPath);
	const parentPath = file.parent?.path ?? '';
	return parentPath === normalized || parentPath.startsWith(normalized + '/');
}

/**
 * Register the rename handler on the plugin.  Call once from `onload()`.
 */
export function registerRenameHandler(plugin: Plugin, getExpectedFolder: GetExpectedFolderFn): void {
	plugin.registerEvent(
		plugin.app.vault.on('rename', (abstractFile, oldPath) => {
			if (!(abstractFile instanceof TFile)) return;
			void handleRename(plugin, abstractFile, oldPath, getExpectedFolder);
		})
	);
}

/** Callback that maps a managed parent type to its expected parent folder path. */
export type GetExpectedFolderFn = (parentType: ManagedType) => string;

/**
 * Core rename logic.  Exported for testability.
 */
export async function handleRename(
	plugin: Plugin,
	renamedFile: TFile,
	oldPath: string,
	getExpectedFolder: GetExpectedFolderFn,
): Promise<void> {
	const oldBasename = oldPath.split('/').pop()?.replace(/\.md$/, '') ?? '';
	const newBasename = renamedFile.basename;

	// 1. Skip folder-only moves (basename unchanged).
	if (oldBasename === newBasename) return;

	// 2. Determine the object type of the renamed note.
	const cache = plugin.app.metadataCache.getFileCache(renamedFile);
	const objectType = fmStr(cache?.frontmatter?.object).toLowerCase();
	if (!isManagedType(objectType)) return;

	// 3. Update parent wikilinks in child notes.
	await updateChildParentLinks(plugin, renamedFile, oldBasename, newBasename, getExpectedFolder);

	// 4. Update aliases[0] in the renamed note itself.
	await updateAliases(plugin, renamedFile, oldBasename, newBasename, objectType);
}

/**
 * Scan all vault notes for `parent` wikilinks pointing at `oldBasename` that
 * resolve (via metadataCache) to `renamedFile`, and rewrite them to `newBasename`.
 *
 * When metadataCache resolves the link to a different file (same-basename clash),
 * folder-aware disambiguation (PRD §2) is applied: if `renamedFile` lives in the
 * expected parent folder for the renamed note's type and the resolver's candidate
 * does not, `renamedFile` is treated as the true parent and the child is updated.
 * If both candidates are in the expected folder, or neither is, the child is added
 * to the ambiguous list and a Notice is shown instead.
 */
async function updateChildParentLinks(
	plugin: Plugin,
	renamedFile: TFile,
	oldBasename: string,
	newBasename: string,
	getExpectedFolder: GetExpectedFolderFn,
): Promise<void> {
	// Collect candidates: notes whose parent raw wikilink target matches oldBasename.
	const allNotes = plugin.app.vault.getMarkdownFiles();
	const ambiguous: string[] = [];
	const toUpdate: TFile[] = [];

	// Determine the expected folder for the renamed note's type.
	const renamedCache = plugin.app.metadataCache.getFileCache(renamedFile);
	const renamedType = fmStr(renamedCache?.frontmatter?.object).toLowerCase() as ManagedType;
	const expectedFolder = isManagedType(renamedType) ? getExpectedFolder(renamedType) : '';

	for (const note of allNotes) {
		if (note.path === renamedFile.path) continue;
		const nc = plugin.app.metadataCache.getFileCache(note);
		const parentProp = fmStr(nc?.frontmatter?.parent);
		if (!parentProp) continue;

		// Extract raw wikilink target (before the | display separator).
		const wikilinkMatch = parentProp.match(/\[\[([^\]|]+)(?:\|[^\]]+)?]]/);
		if (!wikilinkMatch) continue;
		const linkTarget = wikilinkMatch[1]!.trim();
		if (linkTarget !== oldBasename) continue;

		// Resolve via metadataCache to confirm it points at the renamed file.
		const resolved = plugin.app.metadataCache.getFirstLinkpathDest(linkTarget, note.path);
		if (resolved == null) {
			// Link was already unresolved — check if it's the renamed note via old path.
			// After rename, metadataCache may not yet reflect old path; skip to avoid
			// incorrectly updating truly broken links.
			continue;
		}

		if (resolved.path !== renamedFile.path) {
			// Resolves to a different file — apply folder-aware disambiguation (PRD §2).
			const sameNameCandidates = allNotes.filter(
				(f) => f.basename === oldBasename && f.path !== renamedFile.path
			);
			if (sameNameCandidates.length === 0) continue;

			if (expectedFolder) {
				const renamedInFolder = isFileInFolder(renamedFile, expectedFolder);
				const resolvedInFolder = isFileInFolder(resolved, expectedFolder);

				if (renamedInFolder && !resolvedInFolder) {
					// Renamed file is the folder-aware winner — update this child.
					toUpdate.push(note);
					continue;
				}
			}

			// Genuine ambiguity — cannot determine correct parent.
			ambiguous.push(note.basename);
			continue;
		}

		toUpdate.push(note);
	}

	// Surface Notice for ambiguous children.
	if (ambiguous.length > 0) {
		const msg = `LifeUI: could not automatically update parent links in: ${ambiguous.join(', ')} — duplicate basename '${oldBasename}' found. Please update parent properties manually.`;
		new Notice(msg);
	}

	// Rewrite parent wikilinks for confirmed children.
	for (const note of toUpdate) {
		await plugin.app.fileManager.processFrontMatter(note, (fm: Record<string, unknown>) => {
			const current = fmStr(fm['parent']);
			// Preserve display text: [[OldName|Display]] → [[NewName|Display]]
			const displayMatch = current.match(/\[\[[^\]|]+(\|[^\]]+)?]]/);
			const displaySuffix = displayMatch?.[1] ?? '';
			fm['parent'] = `[[${newBasename}${displaySuffix}]]`;
		});
	}
}

/**
 * Rewrite `aliases[0]` in the renamed note per PRD §4 rules:
 *
 * - Date-prefixed notes (Objective/KR/Project): only rewrite when the
 *   plain-name portion actually changed. If only the date prefix changed
 *   (e.g. `2026-07-03 Foo` → `2026-08-01 Foo`), the alias is already the
 *   correct plain name — skip to avoid a spurious write.
 * - Area notes: only rewrite when `aliases[0]` currently equals the old
 *   basename, so custom aliases are preserved.
 */
async function updateAliases(
	plugin: Plugin,
	renamedFile: TFile,
	oldBasename: string,
	newBasename: string,
	objectType: ManagedType,
): Promise<void> {
	if (objectType === 'area') {
		await plugin.app.fileManager.processFrontMatter(renamedFile, (fm: Record<string, unknown>) => {
			const aliases = fm['aliases'];
			if (!Array.isArray(aliases) || aliases.length === 0) return;
			if (aliases[0] !== oldBasename) return; // custom alias — preserve
			aliases[0] = newBasename;
		});
		return;
	}

	// Date-prefixed note types (objective, key-result, project).
	const oldPlainName = stripDatePrefix(oldBasename);
	const newPlainName = stripDatePrefix(newBasename);

	// If only the date prefix changed, the alias is already correct — no write.
	// (e.g. `2026-07-03 Improve Cardio` → `2026-08-01 Improve Cardio`: alias stays `Improve Cardio`)
	if (oldPlainName === newPlainName) return;

	await plugin.app.fileManager.processFrontMatter(renamedFile, (fm: Record<string, unknown>) => {
		const aliases = fm['aliases'];
		if (!Array.isArray(aliases) || aliases.length === 0) {
			fm['aliases'] = [newPlainName];
			return;
		}
		aliases[0] = newPlainName;
	});
}

/** Utility: resolve the expected folder for each parent type from plugin settings. */
export function makeGetExpectedFolder(settings: {
	areasFolder: string;
	objectivesFolder: string;
	keyResultsFolder: string;
	projectsFolder: string;
}): GetExpectedFolderFn {
	return (parentType: ManagedType): string => {
		switch (parentType) {
			case 'area': return normalizePath(settings.areasFolder || PATH_DEFAULTS.areasFolder);
			case 'objective': return normalizePath(settings.objectivesFolder || PATH_DEFAULTS.objectivesFolder);
			case 'key-result': return normalizePath(settings.keyResultsFolder || PATH_DEFAULTS.keyResultsFolder);
			case 'project': return normalizePath(settings.projectsFolder || PATH_DEFAULTS.projectsFolder);
		}
	};
}
