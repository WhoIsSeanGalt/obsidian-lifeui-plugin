import { ViewPlugin, EditorView } from '@codemirror/view';
import type LifeUIPlugin from '../main';
import type { LaneStatus } from './task-utils';

const STYLE_ID = 'lifeui-lp-checkbox-styles';

/**
 * Inject a <style> tag for live-preview checkbox overrides.
 * Appended after app.css so it wins every !important battle.
 * Returns the element so the caller can remove it on unload.
 */
export function injectLivePreviewStyles(): HTMLStyleElement {
	const existing = document.getElementById(STYLE_ID);
	if (existing) existing.remove();

	const masks = [
		['unprocessed', 'var(--lifeui-task-mask-unprocessed)'],
		['prepared',    'var(--lifeui-task-mask-prepared)'],
		['blocked',     'var(--lifeui-task-mask-blocked)'],
		['activated',   'var(--lifeui-task-mask-activated)'],
		['completed',   'var(--lifeui-task-mask-completed)'],
		['discarded',   'var(--lifeui-task-mask-discarded)'],
	] as const;

	const baseSelectors = masks
		.flatMap(([lane]) => [
			`input.task-list-item-checkbox.lifeui-lp-${lane}`,
			`input.task-list-item-checkbox.lifeui-lp-${lane}:checked`,
		])
		.join(',\n');

	const maskRules = masks
		.map(([lane, mask]) =>
			`input.task-list-item-checkbox.lifeui-lp-${lane},` +
			`input.task-list-item-checkbox.lifeui-lp-${lane}:checked` +
			`{ -webkit-mask-image:${mask}!important; mask-image:${mask}!important; }`
		)
		.join('\n');

	const afterSelectors = masks
		.flatMap(([lane]) => [
			`input.task-list-item-checkbox.lifeui-lp-${lane}::after`,
			`input.task-list-item-checkbox.lifeui-lp-${lane}:checked::after`,
		])
		.join(',\n');

	const css = `${baseSelectors} {
  appearance:none!important; -webkit-appearance:none!important;
  border:none!important; border-radius:0!important;
  box-shadow:none!important; outline:none!important;
  width:1em!important; height:1em!important; cursor:pointer!important;
  background-image:none!important;
  background-color:var(--text-normal)!important;
  -webkit-mask-size:contain!important; mask-size:contain!important;
  -webkit-mask-repeat:no-repeat!important; mask-repeat:no-repeat!important;
  -webkit-mask-position:center!important; mask-position:center!important;
}
${afterSelectors} { display:none!important; }
${maskRules}`;

	const style = document.createElement('style');
	style.id = STYLE_ID;
	style.textContent = css;
	document.head.appendChild(style);
	return style;
}

const LANE_CLASSES = [
	'lifeui-lp-unprocessed',
	'lifeui-lp-prepared',
	'lifeui-lp-blocked',
	'lifeui-lp-activated',
	'lifeui-lp-completed',
	'lifeui-lp-discarded',
] as const;

/** Regex that matches a task list item line and captures the symbol inside the brackets. */
const CHECKBOX_RE = /^[\s>]*[-*+]\s*\[([^\]]*)\]/;

/** Map a raw checkbox symbol to the LifeUI lane name. */
function symbolToLane(symbol: string, symbolMap: Record<LaneStatus, string>): LaneStatus | null {
	for (const [lane, s] of Object.entries(symbolMap) as [LaneStatus, string][]) {
		if (s === symbol) return lane;
	}
	if (symbol === ' ' || symbol === '') return 'prepared';
	return null;
}

/**
 * Stamp `lifeui-lp-{lane}` directly onto every `input.task-list-item-checkbox`
 * found inside the editor DOM. Called after each CM6 update and from a
 * MutationObserver so we catch widgets rendered asynchronously by Obsidian.
 */
function stampCheckboxes(editorEl: HTMLElement, symbolMap: Record<LaneStatus, string>): void {
	const lines = Array.from(editorEl.querySelectorAll<HTMLElement>('.cm-line'));
	for (const lineEl of lines) {
		const checkbox = lineEl.querySelector<HTMLElement>('.task-list-item-checkbox');
		if (!checkbox) continue;

		// Derive the symbol from the line's text content via the data-task attribute
		// on the checkbox itself (set by Obsidian's CM6 widget) or by parsing the line text.
		let symbol: string | null = checkbox.dataset['task'] ?? null;
		if (symbol === null) {
			// Fall back to parsing the raw text of the cm-line
			const lineText = lineEl.textContent ?? '';
			const match = CHECKBOX_RE.exec(lineText);
			symbol = match ? (match[1] ?? '') : null;
		}

		if (symbol === null) continue;
		const lane = symbolToLane(symbol, symbolMap);

		// Remove any previously stamped lane classes
		checkbox.classList.remove(...LANE_CLASSES);

		if (lane !== null) {
			checkbox.classList.add(`lifeui-lp-${lane}`);
		}
	}
}

/**
 * Create a CM6 ViewPlugin that stamps LifeUI lane classes directly onto
 * Obsidian's rendered `input.task-list-item-checkbox` elements in live preview.
 * A MutationObserver handles async widget renders; the ViewPlugin update hook
 * handles doc/viewport changes.
 */
export function createTaskCheckboxExtension(plugin: LifeUIPlugin) {
	return ViewPlugin.fromClass(
		class {
			private observer: MutationObserver;

			constructor(view: EditorView) {
				const editorEl = view.dom;
				const stamp = () => stampCheckboxes(editorEl, this.getSymbolMap());

				this.observer = new MutationObserver(stamp);
				this.observer.observe(editorEl, { childList: true, subtree: true });

				stamp();
			}

			update(update: import('@codemirror/view').ViewUpdate) {
				if (update.docChanged || update.viewportChanged) {
					stampCheckboxes(update.view.dom, this.getSymbolMap());
				}
			}

			destroy() {
				this.observer.disconnect();
			}

			private getSymbolMap(): Record<LaneStatus, string> {
				const s = plugin.settings;
				return {
					unprocessed: s.taskSymbolUnprocessed || '_',
					prepared:    s.taskSymbolPrepared    || ' ',
					blocked:     s.taskSymbolBlocked     || '8',
					activated:   s.taskSymbolActivated   || '/',
					completed:   s.taskSymbolCompleted   || 'x',
					discarded:   s.taskSymbolDiscarded   || '-',
				};
			}
		},
	);
}
