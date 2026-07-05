import { Plugin, TFile } from 'obsidian';
import { fmStr } from './fm-str';

export interface ChildNoteRef {
	file: TFile;
	frontmatter: Record<string, unknown>;
}

/**
 * Find all vault notes of `childType` whose `parent` wikilink resolves to `parentFile`.
 *
 * Resolution uses metadataCache.getFirstLinkpathDest() — Obsidian resolves the wikilink
 * regardless of folder, matching the PRD §2 parent-resolution rule.
 * Folder-aware disambiguation (PRD §2 ambiguous-link rule) is not applied here for simplicity;
 * the basic resolver is sufficient for progress-bar and kanban child queries.
 */
export function resolveChildNotes(plugin: Plugin, parentFile: TFile, childType: string): ChildNoteRef[] {
	const results: ChildNoteRef[] = [];

	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const cache = plugin.app.metadataCache.getFileCache(f);
		const fm: Record<string, unknown> | undefined = cache?.frontmatter;
		if (!fm) continue;
		if (fmStr(fm['object']).toLowerCase() !== childType) continue;

		const parentProp = fmStr(fm['parent']);
		if (!parentProp) continue;

		const match = parentProp.match(/\[\[([^\]|]+)(?:\|[^\]]+)?]]/);
		if (!match) continue;

		const linkText = match[1]!.trim();
		const resolved = plugin.app.metadataCache.getFirstLinkpathDest(linkText, f.path);
		if (resolved != null && resolved.path === parentFile.path) {
			results.push({ file: f, frontmatter: fm });
		}
	}

	return results;
}

/**
 * Extract the wikilink target basename from a `parent` property value like `[[2026-07-01 Foo]]`.
 */
export function extractWikilinkTarget(parentProp: string): string | null {
	const match = parentProp.match(/\[\[([^\]|]+)(?:\|[^\]]+)?]]/);
	return match ? match[1]!.trim() : null;
}

/**
 * Build a canonical `parent` property wikilink for the given TFile basename.
 * Result format: `[[<basename>]]`
 */
export function buildParentWikilink(basename: string): string {
	return `[[${basename}]]`;
}
