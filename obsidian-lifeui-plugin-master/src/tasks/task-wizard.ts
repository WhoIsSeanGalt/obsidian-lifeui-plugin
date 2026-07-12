import { Notice, Setting, TFile } from 'obsidian';
import * as chrono from 'chrono-node';
import type LifeUIPlugin from '../main';
import { WizardModal, type WizardStep } from '../commands/wizard-modal';
import { TagChipInput, renderEffortPicker, renderEstimatePicker } from './tag-input';
import {
	addDependencyToRef,
	formatRefToken,
	generateTaskId,
	getAllTaskIds,
	getTaskDateFormat,
	getToday,
	laneToSymbol,
	parseTaskLine,
	readTasksPluginData,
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
	if (value) {
		calendar.value = value;
	}

	const helper = wrapper.createDiv({ cls: 'lifeui-nlp-date-helper' });

	const updateHelper = () => {
		const raw = normalizeDateInput(input.value);
		if (!raw) {
			helper.textContent = '';
			return;
		}
		const parsed = forwardOnly
			? chrono.parseDate(raw, new Date(), { forwardDate: true })
			: chrono.parseDate(raw);
		if (parsed) {
			const iso = parsed.toISOString().slice(0, 10);
			const dayName = parsed.toLocaleDateString(undefined, { weekday: 'long' });
			helper.textContent = `${iso} (${dayName})`;
			helper.dataset['iso'] = iso;
		} else if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
			helper.textContent = raw;
			helper.dataset['iso'] = raw;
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
			for (const lane of STATUS_LANES) {
				drop.addOption(lane, lane);
			}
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

function createInitialData(targetFile: TFile, laneSymbol: string): TaskWizardData {
	return {
		targetFile,
		description: '',
		laneSymbol,
		priority: 'none',
		dueDate: '',
		scheduledDate: '',
		startDate: '',
		createdDate: getToday(),
		doneDate: '',
		cancelledDate: '',
		forwardOnly: true,
		blockedBy: [],
		blocking: [],
		effortTag: '',
		estimateTag: '',
		contextTags: [],
	};
}

function findProjectCandidates(plugin: LifeUIPlugin): TFile[] {
	const files = plugin.app.vault.getMarkdownFiles();
	const candidates: TFile[] = [];
	for (const file of files) {
		const cache = plugin.app.metadataCache.getFileCache(file);
		if (cache?.frontmatter?.object === 'project') candidates.push(file);
	}
	return candidates.sort((a, b) => a.basename.localeCompare(b.basename));
}

async function ensureTaskId(plugin: LifeUIPlugin, ref: TaskRef, format: TaskDateFormat, existingIds: Set<string>): Promise<string> {
	const parsed = parseTaskLine(ref.currentLine, format);
	if (parsed.id) return parsed.id;

	const id = generateTaskId(existingIds);
	existingIds.add(id);

	const body = await plugin.app.vault.read(ref.file);
	const lines = body.split('\n');
	if (ref.lineNumber >= lines.length) throw new Error('Referenced task line no longer exists');
	const line = lines[ref.lineNumber]!;
	if (!/^\s*-\s*\[[^\]]*\]/.test(line)) throw new Error('Referenced task line has changed');

	lines[ref.lineNumber] = `${line} ${formatRefToken('id', id, format)}`;
	await plugin.app.vault.modify(ref.file, lines.join('\n'));
	return id;
}

export async function getOrCreateInboxFile(plugin: LifeUIPlugin): Promise<TFile> {
	const path = plugin.resolvePath('inboxFile');
	const existing = plugin.app.vault.getAbstractFileByPath(path);
	if (existing instanceof TFile) return existing;
	return await plugin.app.vault.create(path, '# Inbox\n');
}

export async function openNewTaskWizard(plugin: LifeUIPlugin, hostFile: TFile, commandPalette = false): Promise<void> {
	const tasksData = await readTasksPluginData(plugin);
	const format = getTaskDateFormat(plugin, tasksData);
	const laneSymbol = laneToSymbol('unprocessed', plugin, tasksData);
	const fallbackFile = commandPalette ? await getOrCreateInboxFile(plugin) : hostFile;

	const getLeafSuggestions = async (cat: string, sub: string): Promise<string[]> => {
		const refs = await searchTaskRefs(plugin, '');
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
	};

	let parentProjectStep: WizardStep<TaskWizardData> | null = null;
	if (commandPalette) {
		parentProjectStep = {
			id: 'parent-project',
			required: false,
			hasInput: () => false,
			render: (container, data, updateData, wizard) => {
				container.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Parent project' });
				const input = container.createEl('input');
				input.type = 'text';
				input.placeholder = 'Search projects';
				input.className = 'lifeui-project-search-input';
				const resultsEl = container.createDiv({ cls: 'lifeui-project-search-results' });
				const selectedEl = container.createDiv({ cls: 'lifeui-project-selected' });

				const renderSelected = () => {
					selectedEl.empty();
					if (!data.targetFile || data.targetFile.path === hostFile.path) return;
					selectedEl.createSpan({ text: `Selected: ${data.targetFile.basename}` });
				};

				let debounceTimer: ReturnType<typeof setTimeout> | null = null;
				input.addEventListener('input', () => {
					if (debounceTimer) clearTimeout(debounceTimer);
					const query = input.value.trim().toLowerCase();
					resultsEl.empty();
					if (query.length < 2) return;
					debounceTimer = setTimeout(() => {
						const candidates = findProjectCandidates(plugin).filter((f) => f.basename.toLowerCase().includes(query));
						for (const file of candidates.slice(0, 10)) {
							const row = resultsEl.createDiv({ cls: 'lifeui-project-result' });
							row.createSpan({ text: file.basename });
							row.addEventListener('click', () => {
								updateData({ targetFile: file });
								input.value = '';
								resultsEl.empty();
								renderSelected();
							});
						}
					}, 150);
				});

				const skipBtn = container.createEl('button', { text: 'Skip / inbox', cls: 'mod-cta' });
				skipBtn.type = 'button';
				skipBtn.addEventListener('click', () => {
					updateData({ targetFile: fallbackFile });
					renderSelected();
					wizard.focusCreate();
				});

				renderSelected();
			},
		};
	}

	let contextTagInput: TagChipInput | undefined;

	const steps: WizardStep<TaskWizardData>[] = [
		{
			id: 'description',
			required: true,
			hasInput: (data) => data.description.trim().length > 0,
			render: (container, data, updateData) => {
				new Setting(container)
					.setName('Description*')
					.setDesc('What needs to be done')
					.addText((text) => {
						text.setValue(data.description).onChange((value) => updateData({ description: value }));
						text.inputEl.focus();
					});
			},
			validate: (data) => (data.description.trim() ? null : 'Description is required.'),
		},
		{
			id: 'when',
			required: false,
			hasInput: (data) => !!(data.effortTag || data.estimateTag),
			render: (container, data, updateData) => {
				container.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Effort' });
				renderEffortPicker(container, data.effortTag, (value) => updateData({ effortTag: value }));
				container.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Estimate' });
				renderEstimatePicker(container, data.estimateTag, (value) => updateData({ estimateTag: value }));
				if (!(data.effortTag && data.estimateTag)) {
					container.createDiv({ cls: 'lifeui-wizard-hint', text: 'Both Effort and Estimate are needed for the task to be considered processed.' });
				}
			},
		},
		{
			id: 'context',
			required: false,
			hasInput: (data) => data.contextTags.length > 0,
			render: (container, data, updateData) => {
				container.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Context' });
				const tagContainer = container.createDiv();
				contextTagInput = new TagChipInput(tagContainer, {
					tags: data.contextTags,
					onChange: (tags) => updateData({ contextTags: tags }),
					getLeafSuggestions,
				});
			},
			validate: () => {
				if (contextTagInput?.hasInvalidPendingLeaf()) {
					return 'Please fix the leaf tag to kebab-case before continuing.';
				}
				return null;
			},
		},
		{
			id: 'priority',
			required: false,
			hasInput: (data) => data.priority !== 'none',
			render: (container, data, updateData) => {
				container.createEl('label', { cls: 'lifeui-wizard-step-label', text: 'Priority' });
				renderPriorityPicker(container, data.priority, (value) => updateData({ priority: value }));
			},
		},
		{
			id: 'dates',
			required: false,
			hasInput: (data) => !!(data.dueDate || data.scheduledDate || data.startDate),
			render: (container, data, updateData) => {
				renderNlpDateInput(container, 'Due date', '📅', data.dueDate, data.forwardOnly, (value) => updateData({ dueDate: value }));
				renderNlpDateInput(container, 'Scheduled', '⏳', data.scheduledDate, data.forwardOnly, (value) => updateData({ scheduledDate: value }));
				renderNlpDateInput(container, 'Start', '🛫', data.startDate, data.forwardOnly, (value) => updateData({ startDate: value }));
				new Setting(container)
					.setClass('lifeui-forward-only-toggle')
					.setName('Future dates only')
					.addToggle((toggle) => toggle
						.setValue(data.forwardOnly)
						.onChange((value) => updateData({ forwardOnly: value })));
			},
		},
		{
			id: 'dependencies',
			required: false,
			hasInput: (data) => data.blockedBy.length > 0 || data.blocking.length > 0,
			render: (container, data, updateData) => {
				renderDependencyPicker(container, 'Before this', {
					refs: data.blockedBy,
					onChange: (refs) => updateData({ blockedBy: refs }),
					plugin,
					format,
				});
				renderDependencyPicker(container, 'After this', {
					refs: data.blocking,
					onChange: (refs) => updateData({ blocking: refs }),
					plugin,
					format,
				});
			},
		},
		{
			id: 'status-terminal',
			required: false,
			hasInput: (data) => data.laneSymbol !== laneSymbol || data.createdDate !== getToday() || !!data.doneDate || !!data.cancelledDate,
			render: (container, data, updateData) => {
				renderStatusPicker(container, symbolToLane(data.laneSymbol, plugin, tasksData), (value) => updateData({ laneSymbol: laneToSymbol(value, plugin, tasksData) }));
				renderNlpDateInput(container, 'Created', '➕', data.createdDate, false, (value) => updateData({ createdDate: value }));
				renderNlpDateInput(container, 'Done', '✅', data.doneDate, false, (value) => updateData({ doneDate: value }));
				renderNlpDateInput(container, 'Cancelled', '❌', data.cancelledDate, false, (value) => updateData({ cancelledDate: value }));
			},
		},
	];

	if (parentProjectStep) steps.push(parentProjectStep);

	new WizardModal(plugin.app, plugin, commandPalette ? 'New Task' : 'New Task', steps, createInitialData(fallbackFile, laneSymbol), async (data) => {
		const target = data.targetFile;
		const existingIds = await getAllTaskIds(plugin, format);

		for (const ref of data.blockedBy) {
			await ensureTaskId(plugin, ref, format, existingIds);
		}

		if (data.blocking.length > 0) {
			const newTaskId = generateTaskId(existingIds);
			existingIds.add(newTaskId);
			data.id = newTaskId;
			for (const ref of data.blocking) {
				await ensureTaskId(plugin, ref, format, existingIds);
				await addDependencyToRef(plugin, ref, newTaskId, format);
			}
		}

		const line = serializeTaskLine(data, format);
		let body: string;
		try {
			body = await plugin.app.vault.read(target);
		} catch {
			body = '';
		}
		const newBody = body.length > 0 ? `${body}\n${line}` : line;
		await plugin.app.vault.modify(target, newBody);
		new Notice(`Task added to ${target.basename}.`);
	}, 'lifeui-task-wizard-modal').open();
}
