import { prepareFuzzySearch } from 'obsidian';
import type LifeUIPlugin from '../main';
import { parseTaskLine, searchTaskRefs, type TaskDateFormat, type TaskRef } from './task-utils';

export interface DependencyPickerOptions {
	getRefs: () => TaskRef[];
	onChange: (refs: TaskRef[]) => void;
	plugin: LifeUIPlugin;
	format: TaskDateFormat;
}

const refKey = (ref: TaskRef) => `${ref.file.path}:${ref.lineNumber}`;

function cleanTaskTitle(description: string): string {
	return description.replace(/^]\s*-\s*/, '').replace(/^-\s*/, '').trim();
}

function fuzzyFilterRefs(query: string, refs: TaskRef[], format: TaskDateFormat): TaskRef[] {
	if (!query.trim()) return refs;
	const fuzzy = prepareFuzzySearch(query);
	const scored = refs
		.map((ref) => {
			const parsed = parseTaskLine(ref.currentLine, format);
			const text = cleanTaskTitle(parsed.description || '');
			const match = fuzzy(text);
			return match ? { ref, score: match.score } : null;
		})
		.filter((item): item is { ref: TaskRef; score: number } => item !== null)
		.sort((a, b) => b.score - a.score);
	return scored.map((item) => item.ref);
}

export function renderDependencyPicker(
	container: HTMLElement,
	label: string,
	options: DependencyPickerOptions,
): void {
	const wrapper = container.createDiv({ cls: 'lifeui-dependency-picker' });
	if (label) {
		wrapper.createEl('label', { cls: 'lifeui-wizard-step-label', text: label });
	}

	const input = wrapper.createEl('input');
	input.type = 'text';
	input.placeholder = 'Search tasks…';
	input.className = 'lifeui-dependency-input';

	const resultsEl = wrapper.createDiv({ cls: 'lifeui-dependency-results is-hidden' });
	const chipsEl = wrapper.createDiv({ cls: 'lifeui-dependency-selected' });
	const allRefs: TaskRef[] = [];

	const renderChips = () => {
		const refs = options.getRefs();
		chipsEl.empty();
		if (refs.length === 0) {
			chipsEl.addClass('is-hidden');
			return;
		}
		chipsEl.removeClass('is-hidden');
		for (const ref of refs) {
			const parsed = parseTaskLine(ref.currentLine, options.format);
			const row = chipsEl.createDiv({ cls: 'lifeui-dependency-selected-row' });
			row.createSpan({ cls: 'lifeui-dependency-selected-desc', text: cleanTaskTitle(parsed.description || '') || '(empty)' });
			row.createSpan({ cls: 'lifeui-dependency-selected-file', text: `\u00b7 ${ref.file.basename}` });
			const remove = row.createSpan({ cls: 'lifeui-dependency-selected-remove' });
			remove.textContent = '\u00d7';
			remove.addEventListener('click', () => {
				options.onChange(options.getRefs().filter((r) => r !== ref));
				renderChips();
				if (document.activeElement === input) {
					renderResults(fuzzyFilterRefs(input.value.trim(), allRefs, options.format));
				}
			});
		}
	};

	const renderResults = (refs: TaskRef[]) => {
		resultsEl.empty();
		const selectedKeys = new Set(options.getRefs().map(refKey));
		for (const ref of refs) {
			if (selectedKeys.has(refKey(ref))) continue;
			const parsed = parseTaskLine(ref.currentLine, options.format);
			const row = resultsEl.createDiv({ cls: 'lifeui-dependency-result' });
			row.createSpan({ cls: 'lifeui-dependency-result-desc', text: cleanTaskTitle(parsed.description || '') || '(empty)' });
			row.createSpan({ cls: 'lifeui-dependency-result-file', text: `\u00b7 ${ref.file.basename}` });
			row.addEventListener('mousedown', (e) => {
				e.preventDefault();
			});
			row.addEventListener('click', () => {
				const currentRefs = options.getRefs();
				if (!currentRefs.some((r) => r.file.path === ref.file.path && r.lineNumber === ref.lineNumber)) {
					options.onChange([...currentRefs, ref]);
				}
				input.value = '';
				resultsEl.addClass('is-hidden');
				renderChips();
			});
		}
	};

	input.addEventListener('focus', () => {
		input.value = '';
		resultsEl.removeClass('is-hidden');
		renderResults(fuzzyFilterRefs('', allRefs, options.format));
	});
	input.addEventListener('input', () => {
		resultsEl.removeClass('is-hidden');
		renderResults(fuzzyFilterRefs(input.value.trim(), allRefs, options.format));
	});
	input.addEventListener('blur', () => {
		setTimeout(() => {
			resultsEl.addClass('is-hidden');
			input.value = '';
		}, 150);
	});

	void (async () => {
		const refs = await searchTaskRefs(options.plugin, '');
		allRefs.push(
			...refs.sort((a, b) => {
				const aDesc = parseTaskLine(a.currentLine, options.format).description || '';
				const bDesc = parseTaskLine(b.currentLine, options.format).description || '';
				return aDesc.localeCompare(bDesc);
			}),
		);
		renderChips();
		if (document.activeElement === input) {
			renderResults(fuzzyFilterRefs(input.value.trim(), allRefs, options.format));
		}
	})();
}
