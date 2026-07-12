import { App, Modal, Notice, Setting, TFile } from 'obsidian';
import * as chrono from 'chrono-node';
import type LifeUIPlugin from '../main';
import { renderEffortPicker, renderEstimatePicker, TagChipInput } from './tag-input';
import {
	addDependencyToRef,
	findTaskRefById,
	findTasksBlockingId,
	formatRefToken,
	generateTaskId,
	getAllTaskIds,
	getTaskDateFormat,
	getToday,
	laneToSymbol,
	parseTaskLine,
	readTasksPluginData,
	removeDependencyFromRef,
	searchTaskRefs,
	serializeTaskLine,
	STATUS_LANES,
	symbolToLane,
	type LaneStatus,
	type TaskDateFormat,
	type TaskRef,
	type TaskWizardData,
} from './task-utils';

const PRIORITY_OPTIONS: Array<{ value: TaskWizardData['priority']; label: string }> = [
	{ value: 'lowest', label: 'Lowest ⏬' },
	{ value: 'low', label: 'Low 🔽' },
	{ value: 'none', label: 'None' },
	{ value: 'medium', label: 'Medium 🔼' },
	{ value: 'high', label: 'High ⏫' },
	{ value: 'highest', label: 'Highest 🔺' },
];

function normalizeDateInput(input: string): string {
	return input.trim().replace(/\s+/g, ' ');
}

function parseDateWithChrono(raw: string, forwardOnly: boolean): string | null {
	if (!raw) return null;
	if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
	const parsed = forwardOnly
		? chrono.parseDate(raw, new Date(), { forwardDate: true })
		: chrono.parseDate(raw);
	return parsed ? parsed.toISOString().slice(0, 10) : null;
}

 
function renderNlpDateInput(
	container: HTMLElement,
	label: string,
	icon: string,
	value: string,
	forwardOnly: boolean,
	onChange: (value: string) => void,
): HTMLInputElement {
	const wrapper = container.createDiv({ cls: 'lifeui-nlp-date-field' });
	const row = wrapper.createDiv({ cls: 'lifeui-nlp-date-row' });
	row.createSpan({ cls: 'lifeui-nlp-date-icon', text: icon });
	const input = row.createEl('input');
	input.type = 'text';
	input.placeholder = label;
	input.value = value;
	input.className = 'lifeui-nlp-date-input';

	const calendar = row.createEl('input');
	calendar.type = 'date';
	calendar.className = 'lifeui-nlp-date-calendar';
	if (value) calendar.value = value;

	const helper = wrapper.createDiv({ cls: 'lifeui-nlp-date-helper' });

	const updateHelper = () => {
		const raw = normalizeDateInput(input.value);
		if (!raw) {
			helper.textContent = '';
			return;
		}
		const iso = parseDateWithChrono(raw, forwardOnly);
		if (iso) {
			helper.textContent = iso;
			helper.dataset['iso'] = iso;
		} else {
			helper.textContent = 'Could not parse date';
			delete helper.dataset['iso'];
		}
	};

	input.addEventListener('input', () => {
		updateHelper();
		const iso = helper.dataset['iso'];
		onChange(iso ?? input.value);
	});
	input.addEventListener('blur', () => {
		const iso = helper.dataset['iso'];
		if (iso) {
			input.value = iso;
			onChange(iso);
		}
	});
	calendar.addEventListener('change', () => {
		const iso = calendar.value;
		input.value = iso;
		onChange(iso);
		updateHelper();
	});

	updateHelper();
	return input;
}

function renderPriorityPicker(container: HTMLElement, value: TaskWizardData['priority'], onChange: (value: TaskWizardData['priority']) => void): void {
	const wrapper = container.createDiv({ cls: 'lifeui-priority-picker' });
	for (const opt of PRIORITY_OPTIONS) {
		const btn = wrapper.createEl('button', { text: opt.label, cls: 'lifeui-priority-option' });
		btn.type = 'button';
		if (value === opt.value) btn.addClass('lifeui-priority-selected');
		btn.addEventListener('click', () => {
			for (const b of Array.from(wrapper.querySelectorAll<HTMLButtonElement>('.lifeui-priority-option'))) {
				b.removeClass('lifeui-priority-selected');
			}
			btn.addClass('lifeui-priority-selected');
			onChange(opt.value);
		});
	}
}

function renderStatusPicker(container: HTMLElement, value: LaneStatus, onChange: (value: LaneStatus) => void): void {
	new Setting(container)
		.setClass('lifeui-status-picker')
		.setName('Status')
		.addDropdown((drop) => {
			for (const lane of STATUS_LANES) drop.addOption(lane, lane);
			drop.setValue(value);
			drop.onChange((v) => onChange(v as LaneStatus));
		});
}

interface DependencyPickerOptions {
	refs: TaskRef[];
	onChange: (refs: TaskRef[]) => void;
	plugin: LifeUIPlugin;
	format: TaskDateFormat;
}

function renderDependencyPicker(container: HTMLElement, label: string, options: DependencyPickerOptions): void {
	const wrapper = container.createDiv({ cls: 'lifeui-dependency-picker' });
	wrapper.createEl('label', { cls: 'lifeui-wizard-step-label', text: label });

	const input = wrapper.createEl('input');
	input.type = 'text';
	input.placeholder = 'Filter tasks';
	input.className = 'lifeui-dependency-input';

	const resultsEl = wrapper.createDiv({ cls: 'lifeui-dependency-results is-hidden' });
	const allRefs: TaskRef[] = [];
	const refKey = (ref: TaskRef) => `${ref.file.path}:${ref.lineNumber}`;

	const cleanTaskTitle = (description: string): string => {
		return description.replace(/^]\s*-\s*/, '').replace(/^-\s*/, '').trim();
	};

	const filterRefs = (query: string): TaskRef[] => {
		if (!query) return allRefs;
		return allRefs.filter((ref) => {
			const parsed = parseTaskLine(ref.currentLine, options.format);
			const text = cleanTaskTitle(parsed.description || '').toLowerCase();
			return text.includes(query);
		});
	};

	const renderSelected = () => {
		for (const existing of Array.from(wrapper.querySelectorAll('.lifeui-dependency-selected'))) existing.remove();
		if (options.refs.length === 0) return;
		const selectedEl = wrapper.createDiv({ cls: 'lifeui-dependency-selected' });
		for (const ref of options.refs) {
			const parsed = parseTaskLine(ref.currentLine, options.format);
			const row = selectedEl.createDiv({ cls: 'lifeui-dependency-selected-row' });
			row.createSpan({ cls: 'lifeui-dependency-selected-desc', text: cleanTaskTitle(parsed.description || '') || '(empty)' });
			row.createSpan({ cls: 'lifeui-dependency-selected-file', text: `\u00b7 ${ref.file.basename}` });
			const remove = row.createSpan({ cls: 'lifeui-dependency-selected-remove' });
			remove.textContent = '\u00d7';
			remove.addEventListener('click', () => {
				options.onChange(options.refs.filter((r) => r !== ref));
				renderSelected();
				renderResults(allRefs);
			});
		}
	};

	const renderResults = (refs: TaskRef[]) => {
		resultsEl.empty();
		const selectedKeys = new Set(options.refs.map(refKey));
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
				if (!options.refs.some((r) => r.file.path === ref.file.path && r.lineNumber === ref.lineNumber)) {
					options.onChange([...options.refs, ref]);
				}
				input.value = '';
				renderSelected();
				renderResults(allRefs);
				input.blur();
			});
		}
	};

	input.addEventListener('focus', () => {
		resultsEl.removeClass('is-hidden');
		renderResults(filterRefs(input.value.trim().toLowerCase()));
	});
	input.addEventListener('input', () => {
		resultsEl.removeClass('is-hidden');
		renderResults(filterRefs(input.value.trim().toLowerCase()));
	});
	input.addEventListener('blur', () => {
		setTimeout(() => {
			resultsEl.addClass('is-hidden');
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
		if (document.activeElement === input) {
			renderResults(filterRefs(input.value.trim().toLowerCase()));
		}
	})();

	renderSelected();
}

export async function openTaskEditModal(plugin: LifeUIPlugin, hostFile: TFile, lineNumber: number): Promise<void> {
	const tasksData = await readTasksPluginData(plugin);
	const format = getTaskDateFormat(plugin, tasksData);
	const body = await plugin.app.vault.read(hostFile);
	const lines = body.split('\n');
	const originalLine = lines[lineNumber];
	if (!originalLine) {
		new Notice('Task line not found.');
		return;
	}
	const parsed = parseTaskLine(originalLine, format);
	const originalSymbol = originalLine.match(/^\s*-\s*\[([^\]]*)\]/)?.[1] ?? ' ';
	const originalId = parsed.id ?? undefined;

	const blockedBy: TaskRef[] = [];
	for (const depId of parsed.dependsOn) {
		const ref = await findTaskRefById(plugin, depId, format);
		if (ref) blockedBy.push(ref);
	}
	const blocking = originalId ? await findTasksBlockingId(plugin, originalId, format) : [];

	const data: TaskWizardData = {
		targetFile: hostFile,
		description: parsed.description,
		laneSymbol: originalSymbol,
		id: originalId,
		priority: (PRIORITY_OPTIONS.find((p) => p.label.startsWith(parsed.priority ?? ''))?.value ?? 'none'),
		dueDate: parsed.dueDate ?? '',
		scheduledDate: parsed.scheduledDate ?? '',
		startDate: parsed.startDate ?? '',
		createdDate: parsed.createdDate ?? getToday(),
		doneDate: parsed.doneDate ?? '',
		cancelledDate: parsed.cancelledDate ?? '',
		forwardOnly: true,
		blockedBy,
		blocking,
		effortTag: parsed.tags.find((t) => /^#1_When\/Effort\/\d$/.test(t))?.split('/').pop() as '' | '1' | '2' | '3' ?? '',
		estimateTag: parsed.tags.find((t) => /^#1_When\/Estimate\/\d+$/.test(t))?.split('/').pop() ?? '',
		contextTags: parsed.tags.filter((t) => /^#[234]_/.test(t)),
	};

	new TaskEditModal(plugin.app, plugin, data, originalLine, lineNumber, format, tasksData, blocking).open();
}

class TaskEditModal extends Modal {
	private readonly plugin: LifeUIPlugin;
	private data: TaskWizardData;
	private readonly originalLine: string;
	private readonly lineNumber: number;
	private readonly format: TaskDateFormat;
	private readonly tasksData: import('./task-utils').TasksPluginData | null;
	private readonly originalBlocking: TaskRef[];

	constructor(
		app: App,
		plugin: LifeUIPlugin,
		data: TaskWizardData,
		originalLine: string,
		lineNumber: number,
		format: TaskDateFormat,
		tasksData: import('./task-utils').TasksPluginData | null,
		originalBlocking: TaskRef[] = [],
	) {
		super(app);
		this.plugin = plugin;
		this.data = data;
		this.originalLine = originalLine;
		this.lineNumber = lineNumber;
		this.format = format;
		this.tasksData = tasksData;
		this.originalBlocking = originalBlocking;
		this.titleEl.textContent = `Edit Task: ${data.description.slice(0, 30) || 'Untitled'}`;
	}

	private async getLeafSuggestions(cat: string, sub: string): Promise<string[]> {
		const refs = await searchTaskRefs(this.plugin, '');
		const leaves = new Set<string>();
		const prefix = `${cat}/${sub}/`;
		for (const ref of refs) {
			const parsed = parseTaskLine(ref.currentLine, 'emoji');
			for (const tag of parsed.tags ?? []) {
				if (!tag.startsWith(prefix)) continue;
				const leaf = tag.slice(prefix.length);
				if (leaf && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(leaf)) leaves.add(leaf);
			}
		}
		return Array.from(leaves).sort();
	}

	override onOpen(): void {
		this.modalEl.addClass('lifeui-task-edit-modal');
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('lifeui-task-edit-modal');

		new Setting(contentEl)
			.setName('Description')
			.addText((text) => {
				text.setValue(this.data.description).onChange((value) => this.updateData({ description: value }));
				text.inputEl.focus();
			});

		contentEl.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'When' });
		renderEffortPicker(contentEl, this.data.effortTag, (value) => this.updateData({ effortTag: value }));
		renderEstimatePicker(contentEl, this.data.estimateTag, (value) => this.updateData({ estimateTag: value }));

		contentEl.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Context' });
		const tagContainer = contentEl.createDiv();
		new TagChipInput(tagContainer, {
			tags: this.data.contextTags,
			onChange: (tags) => this.updateData({ contextTags: tags }),
			getLeafSuggestions: (cat, sub) => this.getLeafSuggestions(cat, sub),
		});

		contentEl.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Priority' });
		renderPriorityPicker(contentEl, this.data.priority, (value) => this.updateData({ priority: value }));

		contentEl.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Dates' });
		const forwardToggle = new Setting(contentEl)
			.setName('Only future dates')
			.addToggle((toggle) => toggle.setValue(this.data.forwardOnly).onChange((value) => this.updateData({ forwardOnly: value })));
		void forwardToggle;
		renderNlpDateInput(contentEl, 'Due date', '📅', this.data.dueDate, this.data.forwardOnly, (value) => this.updateData({ dueDate: value }));
		renderNlpDateInput(contentEl, 'Scheduled', '⏳', this.data.scheduledDate, this.data.forwardOnly, (value) => this.updateData({ scheduledDate: value }));
		renderNlpDateInput(contentEl, 'Start', '🛫', this.data.startDate, this.data.forwardOnly, (value) => this.updateData({ startDate: value }));

		renderDependencyPicker(contentEl, 'Before this', {
			refs: this.data.blockedBy,
			onChange: (refs) => this.updateData({ blockedBy: refs }),
			plugin: this.plugin,
			format: this.format,
		});
		renderDependencyPicker(contentEl, 'After this', {
			refs: this.data.blocking,
			onChange: (refs) => this.updateData({ blocking: refs }),
			plugin: this.plugin,
			format: this.format,
		});

		renderStatusPicker(contentEl, symbolToLane(this.data.laneSymbol, this.plugin, this.tasksData), (value) => this.updateData({ laneSymbol: laneToSymbol(value, this.plugin, this.tasksData) }));
		renderNlpDateInput(contentEl, 'Created', '➕', this.data.createdDate, false, (value) => this.updateData({ createdDate: value }));
		renderNlpDateInput(contentEl, 'Done', '✅', this.data.doneDate, false, (value) => this.updateData({ doneDate: value }));
		renderNlpDateInput(contentEl, 'Cancelled', '❌', this.data.cancelledDate, false, (value) => this.updateData({ cancelledDate: value }));

		const footer = contentEl.createDiv({ cls: 'lifeui-task-edit-footer' });
		const saveBtn = footer.createEl('button', { text: 'Save', cls: 'mod-cta' });
		const cancelBtn = footer.createEl('button', { text: 'Cancel' });
		saveBtn.type = 'button';
		cancelBtn.type = 'button';

		const validate = (): boolean => {
			if (!this.data.description.trim()) {
				new Notice('Description is required.');
				return false;
			}
			return true;
		};

		saveBtn.addEventListener('click', () => {
			if (!validate()) return;
			void this.save();
		});
		cancelBtn.addEventListener('click', () => this.close());
	}

	private updateData(patch: Partial<TaskWizardData>): void {
		this.data = { ...this.data, ...patch };
	}

	private async save(): Promise<void> {
		const body = await this.plugin.app.vault.read(this.data.targetFile);
		const lines = body.split('\n');
		if (lines[this.lineNumber] !== this.originalLine) {
			new Notice('Task was modified — please try again.');
			return;
		}

		const originalLane = symbolToLane(this.originalLine.match(/^\s*-\s*\[([^\]]*)\]/)?.[1] ?? ' ', this.plugin, this.tasksData);
		const newLane = symbolToLane(this.data.laneSymbol, this.plugin, this.tasksData);
		if (newLane !== originalLane) {
			if (newLane === 'activated' && !this.data.startDate) this.data.startDate = getToday();
			if (newLane === 'completed') this.data.doneDate = getToday();
			if (newLane === 'discarded') this.data.cancelledDate = getToday();
			if (newLane !== 'activated') this.data.startDate = '';
			if (newLane !== 'completed') this.data.doneDate = '';
			if (newLane !== 'discarded') this.data.cancelledDate = '';
		}

		const existingIds = await getAllTaskIds(this.plugin, this.format);
		if (this.data.id) existingIds.add(this.data.id);

		if (this.data.blocking.length > 0 && !this.data.id) {
			this.data.id = generateTaskId(existingIds);
			existingIds.add(this.data.id);
		}

		for (const ref of this.data.blockedBy) {
			await this.ensureTaskId(ref, existingIds);
		}

		const refKey = (ref: TaskRef) => `${ref.file.path}:${ref.lineNumber}`;
		const currentKeys = new Set(this.data.blocking.map(refKey));
		const originalKeys = new Set(this.originalBlocking.map(refKey));
		const addedBlocking = this.data.blocking.filter((ref) => !originalKeys.has(refKey(ref)));
		const removedBlocking = this.originalBlocking.filter((ref) => !currentKeys.has(refKey(ref)));

		for (const ref of this.data.blocking) {
			await this.ensureTaskId(ref, existingIds);
		}

		if (this.data.id) {
			for (const ref of addedBlocking) {
				await addDependencyToRef(this.plugin, ref, this.data.id, this.format);
			}
			for (const ref of removedBlocking) {
				await removeDependencyFromRef(this.plugin, ref, this.data.id, this.format);
			}
		}

		const newLine = serializeTaskLine(this.data, this.format);
		lines[this.lineNumber] = newLine;
		await this.plugin.app.vault.modify(this.data.targetFile, lines.join('\n'));
		new Notice('Task updated.');
		this.close();
	}

	private async ensureTaskId(ref: TaskRef, existingIds: Set<string>): Promise<string> {
		const parsed = parseTaskLine(ref.currentLine, this.format);
		if (parsed.id) return parsed.id;

		const id = generateTaskId(existingIds);
		existingIds.add(id);

		const body = await this.plugin.app.vault.read(ref.file);
		const lines = body.split('\n');
		if (ref.lineNumber >= lines.length) throw new Error('Referenced task line no longer exists');
		const line = lines[ref.lineNumber]!;
		if (!/^\s*-\s*\[[^\]]*\]/.test(line)) throw new Error('Referenced task line has changed');

		lines[ref.lineNumber] = `${line} ${formatRefToken('id', id, this.format)}`;
		await this.plugin.app.vault.modify(ref.file, lines.join('\n'));
		return id;
	}
}
