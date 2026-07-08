import { MarkdownPostProcessorContext, MarkdownRenderChild, Notice, Plugin, TFile } from 'obsidian';
import { NoteListenerRegistry } from '../utils/note-listener';
import { resolveChildNotes, extractWikilinkTarget } from '../utils/parent-resolver';
import { fmStr } from '../utils/fm-str';

// Progress bar types based on PRD §3 Feature 2
type ProgressType = 'manual-kr' | 'auto-kr' | 'objective' | 'project' | 'error';

// Center label text per board/tracking type
type CenterLabel = 'Up' | 'Down' | 'Tasks' | 'Key Results' | '';

interface ProgressData {
	type: ProgressType;
	percentage: number;
	fraction: string;
	centerLabel: CenterLabel;
	error?: string;
}

export function createProgressProcessor(plugin: Plugin, registry: NoteListenerRegistry) {
	return (_source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const filePath = ctx.sourcePath;
		const render = () => {
			const file = plugin.app.vault.getAbstractFileByPath(filePath);
			if (!file || !(file instanceof TFile)) {
				renderError(el, 'Could not find the host note');
				return;
			}
			const cache = plugin.app.metadataCache.getFileCache(file);
			if (!cache?.frontmatter) {
				renderError(el, 'Add YAML frontmatter (--- properties ---) to this note to use progress bars.');
				return;
			}
			const { data, depPaths } = computeProgressData(plugin, cache.frontmatter, file);
			renderProgressBar(plugin, el, data, file);
			registry.setDependencies(filePath, depPaths);
		};

		render();

		const child = new LifeUIChild(el, registry.register(filePath, render));
		ctx.addChild(child);
	};
}

class LifeUIChild extends MarkdownRenderChild {
	private readonly cleanup: () => void;
	constructor(el: HTMLElement, cleanup: () => void) {
		super(el);
		this.cleanup = cleanup;
	}
	onunload(): void {
		this.cleanup();
	}
}

interface ComputeResult {
	data: ProgressData;
	depPaths: string[];
}

function computeProgressData(plugin: Plugin, fm: Record<string, unknown>, file: TFile): ComputeResult {
	const objectType = fmStr(fm['object']).toLowerCase();

	switch (objectType) {
		case 'key-result':
			return computeKrProgress(plugin, fm, file);
		case 'objective':
			return computeObjectiveProgress(plugin, file);
		case 'area':
			return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: no progress bar available for object: area.' }, depPaths: [] };
		case 'goals':
			return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: no progress bar available for object: goals.' }, depPaths: [] };
		default:
			return { data: computeProjectOrGenericProgress(plugin, file), depPaths: [] };
	}
}

function computeKrProgress(plugin: Plugin, fm: Record<string, unknown>, file: TFile): ComputeResult {
	const tracking = fmStr(fm['tracking']).toLowerCase();

	if (!tracking) {
		return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: set tracking: auto or manual in this note\'s properties.' }, depPaths: [] };
	}

	if (tracking === 'manual') {
		const rawTarget = fm['target'];
		const target = Number(rawTarget);
		if (rawTarget == null || rawTarget === '' || isNaN(target) || target <= 0) {
			return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: target must be a positive non-zero numeric value.' }, depPaths: [] };
		}

		const rawProgress = fm['progress'];
		if (rawProgress === undefined || rawProgress === null || rawProgress === '' || isNaN(Number(rawProgress))) {
			return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: progress must be a numeric value.' }, depPaths: [] };
		}
		const progress = Number(rawProgress);

		const rawDir = fmStr(fm['direction']).toLowerCase();
		if (rawDir !== '' && rawDir !== 'up' && rawDir !== 'down') {
			return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: direction must be up or down.' }, depPaths: [] };
		}
		const direction: 'up' | 'down' = rawDir === 'down' ? 'down' : 'up';

		if (direction === 'down') {
			return { data: {
				type: 'manual-kr',
				percentage: Math.max(0, Math.min(100, ((target - progress) / target) * 100)),
				fraction: `${progress} / ${target}`,
				centerLabel: 'Down',
			}, depPaths: [] };
		}
		return { data: {
			type: 'manual-kr',
			percentage: Math.max(0, Math.min(100, (progress / target) * 100)),
			fraction: `${progress} / ${target}`,
			centerLabel: 'Up',
		}, depPaths: [] };
	}

	if (tracking === 'auto') {
		const { done, total, depPaths } = getAutoKrTaskCount(plugin, file);
		const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
		return { data: { type: 'auto-kr', percentage: pct, fraction: `${done} / ${total}`, centerLabel: 'Tasks' }, depPaths };
	}

	return { data: { type: 'error', percentage: 0, fraction: '', centerLabel: '', error: 'lifeui-progress: set tracking: auto or manual in this note\'s properties.' }, depPaths: [] };
}

function getAutoKrTaskCount(plugin: Plugin, krFile: TFile): { done: number; total: number; depPaths: string[] } {
	let done = 0;
	let total = 0;
	const depPaths: string[] = [];

	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const cache = plugin.app.metadataCache.getFileCache(f);
		if (!cache) continue;

		const fm: Record<string, unknown> | undefined = cache.frontmatter;
		const isKrNote = f.path === krFile.path;
		const isLinkedProject = fm != null
			&& fmStr(fm['object']).toLowerCase() === 'project'
			&& resolveParentMatchesFile(fmStr(fm['parent']), krFile, plugin);

		if (!isKrNote && !isLinkedProject) continue;

		if (isLinkedProject) depPaths.push(f.path);

		for (const item of cache.listItems ?? []) {
			if (item.task !== undefined) {
				total++;
				if (item.task === 'x' || item.task === 'X') done++;
			}
		}
	}

	return { done, total, depPaths };
}

function computeObjectiveProgress(plugin: Plugin, file: TFile): ComputeResult {
	const krNotes = resolveChildNotes(plugin, file, 'key-result');
	const completed = krNotes.filter((n: { frontmatter: Record<string, unknown> }) => fmStr(n.frontmatter['status']).toLowerCase() === 'completed').length;
	const total = krNotes.length;
	const pct = total > 0 ? Math.max(0, Math.min(100, (completed / total) * 100)) : 0;
	return {
		data: { type: 'objective', percentage: pct, fraction: `${completed} / ${total}`, centerLabel: 'Key Results' },
		depPaths: krNotes.map(n => n.file.path)
	};
}

function computeProjectOrGenericProgress(plugin: Plugin, file: TFile): ProgressData {
	const cache = plugin.app.metadataCache.getFileCache(file);
	let done = 0;
	let total = 0;

	for (const item of cache?.listItems ?? []) {
		if (item.task !== undefined) {
			total++;
			if (item.task === 'x' || item.task === 'X') done++;
		}
	}

	const pct = total > 0 ? Math.max(0, Math.min(100, (done / total) * 100)) : 0;
	return { type: 'project', percentage: pct, fraction: `${done} / ${total}`, centerLabel: 'Tasks' };
}

function resolveParentMatchesFile(parentProp: string, file: TFile, plugin: Plugin): boolean {
	const target = extractWikilinkTarget(parentProp);
	if (!target) return false;
	const resolved = plugin.app.metadataCache.getFirstLinkpathDest(target, file.path);
	return resolved != null && resolved.path === file.path;
}

function renderProgressBar(plugin: Plugin, el: HTMLElement, data: ProgressData, file: TFile): void {
	el.empty();

	if (data.type === 'error') {
		renderError(el, data.error ?? 'Unknown error');
		return;
	}

	const container = el.createDiv({ cls: 'lifeui-progress-container' });

	// Native <progress> element styled via styles.css
	const bar = container.createEl('progress', { cls: `lifeui-progress-bar lifeui-progress-${data.type}` });
	bar.value = data.percentage;
	bar.max = 100;
	bar.setAttribute('aria-valuenow', Math.round(data.percentage).toString());
	bar.setAttribute('aria-valuemin', '0');
	bar.setAttribute('aria-valuemax', '100');
	bar.setAttribute('aria-label', `Progress: ${Math.round(data.percentage)}%`);

	// Label row: "60%  Up  3 / 5" — left / center / right per PRD §8
	const labelRow = container.createDiv({ cls: 'lifeui-progress-label-row' });
	labelRow.createSpan({ cls: 'lifeui-progress-pct', text: `${Math.round(data.percentage)}%` });

	if (data.type === 'manual-kr' && (data.centerLabel === 'Up' || data.centerLabel === 'Down')) {
		const centerGroup = labelRow.createDiv({ cls: 'lifeui-progress-center-group' });
		const minusBtn = centerGroup.createEl('button', { cls: 'lifeui-progress-btn lifeui-progress-btn-minus', text: '−' });
		minusBtn.setAttribute('aria-label', 'Decrease progress');
		const plusBtn = centerGroup.createEl('button', { cls: 'lifeui-progress-btn lifeui-progress-btn-plus', text: '+' });
		plusBtn.setAttribute('aria-label', 'Increase progress');
		centerGroup.createSpan({ cls: 'lifeui-progress-center-label', text: data.centerLabel });

		plusBtn.addEventListener('click', (e: MouseEvent) => {
			e.stopPropagation();
			void adjustProgress(plugin, file, 1);
		});
		minusBtn.addEventListener('click', (e: MouseEvent) => {
			e.stopPropagation();
			void adjustProgress(plugin, file, -1);
		});
	} else {
		labelRow.createSpan({ cls: 'lifeui-progress-center-label', text: data.centerLabel });
	}

	labelRow.createSpan({ cls: 'lifeui-progress-fraction', text: data.fraction });
}

export async function adjustProgress(plugin: Plugin, file: TFile, delta: number): Promise<void> {
	try {
		await plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
			const current = Number(fm['progress'] ?? 0);
			fm['progress'] = Math.max(0, current + delta);
		});
	} catch (e) {
		new Notice(`lifeui-progress: could not update progress — ${String(e)}`);
	}
}

export function renderError(el: HTMLElement, message: string): void {
	el.empty();
	const errorEl = el.createDiv({ cls: 'lifeui-error-notice' });
	errorEl.setAttribute('aria-live', 'polite');
	errorEl.createSpan({ cls: 'lifeui-error-icon', text: '⚠' });
	errorEl.createSpan({ cls: 'lifeui-error-text', text: message });
}
