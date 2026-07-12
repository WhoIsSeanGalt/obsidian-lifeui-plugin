import type { App, TFile } from 'obsidian';
import type LifeUIPlugin from '../main';

interface AppWithInternalPlugins extends App {
	plugins: { enabledPlugins: Set<string> };
}

/** All OKR lanes in click-cycle order. */
export const STATUS_LANES = ['unprocessed', 'prepared', 'blocked', 'activated', 'completed', 'discarded'] as const;
export type LaneStatus = typeof STATUS_LANES[number];

export const PRIORITY_EMOJIS = ['⏬', '🔽', '🔼', '⏫', '🔺'] as const;

export type TaskDateFormat = 'emoji' | 'dataview';

export interface TasksStatus {
	symbol: string;
	name: string;
	type: string;
}

export interface TasksPluginData {
	format: TaskDateFormat;
	symbols: Record<LaneStatus, string>;
	setCreatedDate: boolean;
	setDoneDate: boolean;
	setCancelledDate: boolean;
}

/** Native LifeUI symbols when Obsidian Tasks is not installed. */
export function getNativeSymbols(plugin: LifeUIPlugin): Record<LaneStatus, string> {
	return {
		unprocessed: plugin.settings.taskSymbolUnprocessed || '_',
		prepared: plugin.settings.taskSymbolPrepared || ' ',
		blocked: plugin.settings.taskSymbolBlocked || '\\',
		activated: plugin.settings.taskSymbolActivated || '/',
		completed: plugin.settings.taskSymbolCompleted || 'x',
		discarded: plugin.settings.taskSymbolDiscarded || '-',
	};
}

/** Resolve the symbol to write for a lane, preferring cached Tasks data when available. */
export function laneToSymbol(lane: LaneStatus, plugin: LifeUIPlugin, tasksData?: TasksPluginData | null): string {
	if (tasksData) return tasksData.symbols[lane] ?? getNativeSymbols(plugin)[lane] ?? '_';
	return getNativeSymbols(plugin)[lane] ?? '_';
}

/** Resolve which lane a checkbox symbol belongs to, preferring cached Tasks data when available. Unknown symbols fall to `unprocessed`. */
export function symbolToLane(symbol: string, plugin: LifeUIPlugin, tasksData?: TasksPluginData | null): LaneStatus {
	const symbols = tasksData ? tasksData.symbols : getNativeSymbols(plugin);
	for (const lane of STATUS_LANES) {
		if (symbols[lane] === symbol) return lane;
	}
	return 'unprocessed';
}

/** Advance a lane through the unprocessed → prepared → blocked → activated → completed → discarded → unprocessed cycle. */
export function nextLane(current: LaneStatus): LaneStatus {
	const idx = STATUS_LANES.indexOf(current);
	return STATUS_LANES[(idx + 1) % STATUS_LANES.length] ?? 'unprocessed';
}

/** Resolve the active date format. When Tasks is installed the format is read from Tasks; otherwise from LifeUI settings. */
export function getTaskDateFormat(plugin: LifeUIPlugin, tasksData?: TasksPluginData | null): TaskDateFormat {
	if (tasksData) return tasksData.format;
	return plugin.settings.taskDateFormat ?? 'emoji';
}

/** Today's date as YYYY-MM-DD in local time. */
export function getToday(): string {
	const now = new Date();
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Read Obsidian Tasks plugin data.json and build the LifeUI symbol map. Returns null if Tasks is not installed or unreadable. */
export async function readTasksPluginData(plugin: LifeUIPlugin): Promise<TasksPluginData | null> {
	const tasksEnabled = !!(plugin.app as AppWithInternalPlugins).plugins?.enabledPlugins?.has('obsidian-tasks-plugin');
	if (!tasksEnabled) return null;

	try {
		const raw = await plugin.app.vault.adapter.read(`${plugin.app.vault.configDir}/plugins/obsidian-tasks-plugin/data.json`);
		const data = JSON.parse(raw) as Record<string, unknown>;
		const ss = data['statusSettings'] as Record<string, unknown> | undefined;
		const allStatuses = [
			...((ss?.['coreStatuses'] ?? []) as TasksStatus[]),
			...((ss?.['customStatuses'] ?? []) as TasksStatus[]),
		];
		const onHold = allStatuses.filter((s) => s.type === 'ON_HOLD');

		const todo = allStatuses.find((s) => s.type === 'TODO');
		const inProgress = allStatuses.find((s) => s.type === 'IN_PROGRESS');
		const done = allStatuses.find((s) => s.type === 'DONE');
		const cancelled = allStatuses.find((s) => s.type === 'CANCELLED');
		const firstOnHold = onHold[0];
		const secondOnHold = onHold[1];

		const onHoldSymbols = new Set(onHold.map((s) => s.symbol));
		const blockedSymbol = plugin.settings.taskBlockedTasksStatusName;
		const unprocessedSymbol = plugin.settings.taskUnprocessedTasksStatusName;
		const blockedStatus = blockedSymbol && onHoldSymbols.has(blockedSymbol)
			? onHold.find((s) => s.symbol === blockedSymbol)
			: firstOnHold;
		const unprocessedStatus = unprocessedSymbol && onHoldSymbols.has(unprocessedSymbol)
			? onHold.find((s) => s.symbol === unprocessedSymbol)
			: secondOnHold;

		const symbols: Record<LaneStatus, string> = {
			prepared: plugin.settings.taskPreparedTasksSymbol || todo?.symbol || ' ',
			activated: plugin.settings.taskActivatedTasksSymbol || inProgress?.symbol || '/',
			completed: plugin.settings.taskCompletedTasksSymbol || done?.symbol || 'x',
			discarded: plugin.settings.taskDiscardedTasksSymbol || cancelled?.symbol || '-',
			blocked: blockedStatus?.symbol || firstOnHold?.symbol || '\\',
			unprocessed: unprocessedStatus?.symbol || secondOnHold?.symbol || firstOnHold?.symbol || '_',
		};

		const fmt = data['taskFormat'] as string | undefined;
		return {
			format: fmt === 'dataview' ? 'dataview' : 'emoji',
			symbols,
			setCreatedDate: (data['setCreatedDate'] as boolean) ?? false,
			setDoneDate: (data['setDoneDate'] as boolean) ?? true,
			setCancelledDate: (data['setCancelledDate'] as boolean) ?? true,
		};
	} catch {
		return null;
	}
}

/** Regex collection for parsing/writing task line tokens. Each regex captures the value after the token. */
export const DATE_TOKEN_REGEX: Record<TaskDateFormat, {
	due: RegExp;
	scheduled: RegExp;
	start: RegExp;
	created: RegExp;
	done: RegExp;
	cancelled: RegExp;
	id: RegExp;
	dependsOn: RegExp;
}> = {
	emoji: {
		due: /📅\s*(\d{4}-\d{2}-\d{2})/,
		scheduled: /⏳\s*(\d{4}-\d{2}-\d{2})/,
		start: /🛫\s*(\d{4}-\d{2}-\d{2})/,
		created: /➕\s*(\d{4}-\d{2}-\d{2})/,
		done: /✅\s*(\d{4}-\d{2}-\d{2})/,
		cancelled: /❌\s*(\d{4}-\d{2}-\d{2})/,
		id: /🆔\s*(\S+)/,
		dependsOn: /⛔\s*(\S+)/,
	},
	dataview: {
		due: /\[due::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		scheduled: /\[scheduled::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		start: /\[start::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		created: /\[created::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		done: /\[completion::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		cancelled: /\[cancelled::\s*(\d{4}-\d{2}-\d{2})\s*\]/,
		id: /\[id::\s*(\S+)\s*\]/,
		dependsOn: /\[dependsOn::\s*(\S+)\s*\]/,
	},
};

/** Format a date token for the active task date format. */
export function formatDateToken(field: 'due' | 'scheduled' | 'start' | 'created' | 'done' | 'cancelled', date: string, format: TaskDateFormat): string {
	if (!date) return '';
	if (format === 'dataview') {
		const key = field === 'done' ? 'completion' : field;
		return `[${key}:: ${date}]`;
	}
	const emojiMap = {
		due: '📅',
		scheduled: '⏳',
		start: '🛫',
		created: '➕',
		done: '✅',
		cancelled: '❌',
	};
	return `${emojiMap[field]} ${date}`;
}

/** Format an ID or dependency token for the active task date format. */
export function formatRefToken(field: 'id' | 'dependsOn', value: string, format: TaskDateFormat): string {
	if (!value) return '';
	if (format === 'dataview') return `[${field}:: ${value}]`;
	return field === 'id' ? `🆔 ${value}` : `⛔ ${value}`;
}

/** Reference to a task in another file for dependency management. */
export interface TaskRef {
	file: TFile;
	lineNumber: number;
	currentLine: string;
}

/** Structured representation of a parsed task line. */
export interface ParsedTask {
	description: string;
	tags: string[];
	priority: string | null;
	dueDate: string | null;
	scheduledDate: string | null;
	startDate: string | null;
	createdDate: string | null;
	doneDate: string | null;
	cancelledDate: string | null;
	id: string | null;
	dependsOn: string[];
}

/** Extract the created date from a task line. */
export function parseTaskCreatedDate(line: string, format: TaskDateFormat): string | null {
	const match = DATE_TOKEN_REGEX[format].created.exec(line);
	return match?.[1] ?? null;
}

/** Parse a task line into its structured fields. Unknown/free text is preserved in `description`. */
export function parseTaskLine(line: string, format: TaskDateFormat): ParsedTask {
	const regex = DATE_TOKEN_REGEX[format];

	const extract = (field: 'due' | 'scheduled' | 'start' | 'created' | 'done' | 'cancelled' | 'id' | 'dependsOn'): string | null => {
		const match = regex[field].exec(line);
		return match?.[1] ?? null;
	};

	const dependsOnRegex = new RegExp(regex.dependsOn.source, regex.dependsOn.flags.includes('g') ? regex.dependsOn.flags : `${regex.dependsOn.flags}g`);
	const dependsOn = [...line.matchAll(dependsOnRegex)].map((m) => m[1]!).filter(Boolean);
	const tags = [...line.matchAll(/(^|\s)(#[\w/]+)/g)].map((m) => m[2]!).filter(Boolean);
	const priority = PRIORITY_EMOJIS.find((p) => line.includes(p)) ?? null;

	let description = line.replace(/^\s*-\s*\[[^\]]*\]\s*/, '');
	if (tags.length > 0) {
		description = description.replace(new RegExp(tags.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), '');
	}
	if (PRIORITY_EMOJIS.length > 0) {
		description = description.replace(new RegExp(PRIORITY_EMOJIS.map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g'), '');
	}
	for (const field of ['due', 'scheduled', 'start', 'created', 'done', 'cancelled', 'id', 'dependsOn'] as const) {
		const fieldRegex = new RegExp(regex[field].source, regex[field].flags.includes('g') ? regex[field].flags : `${regex[field].flags}g`);
		description = description.replace(fieldRegex, '');
	}
	// Strip any remaining Dataview-style inline fields so custom metadata does not appear in the title.
	description = description.replace(/\[[^[\]\n]+?::[^[\]\n]*?\]/g, '');
	description = description.replace(/\s+/g, ' ').trim();

	return {
		description,
		tags,
		priority,
		dueDate: extract('due'),
		scheduledDate: extract('scheduled'),
		startDate: extract('start'),
		createdDate: extract('created'),
		doneDate: extract('done'),
		cancelledDate: extract('cancelled'),
		id: extract('id'),
		dependsOn,
	};
}

/** Determine whether a task is considered processed for the warning badge.
 *
 * A task is processed when it has a due date, an effort tag, an estimate tag,
 * and at least one context tag (#2_Where, #3_Who, or #4_What).
 */
export function isProcessed(line: string, format: TaskDateFormat): boolean {
	const hasDue = DATE_TOKEN_REGEX[format].due.test(line);
	const hasEffort = /#1_When\/Effort\/\d/.test(line);
	const hasEstimate = /#1_When\/Estimate\/\d+/.test(line);
	const hasContext = /#[234]_/.test(line);
	return hasDue && hasEffort && hasEstimate && hasContext;
}

/** Generate a unique short alphanumeric task ID that does not collide with existing IDs. */
export function generateTaskId(existingIds: Set<string>): string {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	for (let attempts = 0; attempts < 100; attempts++) {
		let id = '';
		const length = 6 + Math.floor(Math.random() * 3); // 6-8 characters
		for (let i = 0; i < length; i++) {
			id += chars.charAt(Math.floor(Math.random() * chars.length));
		}
		if (!existingIds.has(id)) return id;
	}
	throw new Error('Unable to generate a unique task ID');
}

/** Collect every existing task ID (🆔 / [id::]) across the vault. */
export async function getAllTaskIds(plugin: LifeUIPlugin, format: TaskDateFormat): Promise<Set<string>> {
	const ids = new Set<string>();
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		try {
			const body = await plugin.app.vault.read(file);
			const lines = body.split('\n');
			for (const line of lines) {
				const match = DATE_TOKEN_REGEX[format].id.exec(line);
				if (match?.[1]) ids.add(match[1]);
			}
		} catch {
			// Ignore unreadable files.
		}
	}
	return ids;
}

/** Search all vault tasks for dependency typeahead matches. */
export async function searchTaskRefs(plugin: LifeUIPlugin, query: string): Promise<TaskRef[]> {
	const lower = query.toLowerCase();
	const refs: TaskRef[] = [];
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		try {
			const body = await plugin.app.vault.read(file);
			const lines = body.split('\n');
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i]!;
				if (!/^\s*-\s*\[[^\]]*\]/.test(line)) continue;
				if (line.toLowerCase().includes(lower)) {
					refs.push({ file, lineNumber: i, currentLine: line });
				}
			}
		} catch {
			// Ignore unreadable files.
		}
	}
	return refs;
}

/** Find the vault task that carries a given ID. */
export async function findTaskRefById(plugin: LifeUIPlugin, id: string, format: TaskDateFormat): Promise<TaskRef | null> {
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		try {
			const body = await plugin.app.vault.read(file);
			const lines = body.split('\n');
			const idRegex = DATE_TOKEN_REGEX[format].id;
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i]!;
				if (!/^\s*-\s*\[[^\]]*\]/.test(line)) continue;
				const match = idRegex.exec(line);
				if (match?.[1] === id) return { file, lineNumber: i, currentLine: line };
			}
		} catch {
			// Ignore unreadable files.
		}
	}
	return null;
}

/** Find every vault task that depends on the given ID. */
export async function findTasksBlockingId(plugin: LifeUIPlugin, id: string, format: TaskDateFormat): Promise<TaskRef[]> {
	const refs: TaskRef[] = [];
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		try {
			const body = await plugin.app.vault.read(file);
			const lines = body.split('\n');
			const regex = DATE_TOKEN_REGEX[format].dependsOn;
			const globalRegex = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i]!;
				if (!/^\s*-\s*\[[^\]]*\]/.test(line)) continue;
				const ids = [...line.matchAll(globalRegex)].map((m) => m[1]).filter(Boolean);
				if (ids.includes(id)) refs.push({ file, lineNumber: i, currentLine: line });
			}
		} catch {
			// Ignore unreadable files.
		}
	}
	return refs;
}

/** Build a map of task ID -> IDs it depends on, using the current vault state. */
async function buildDependencyGraph(plugin: LifeUIPlugin, format: TaskDateFormat): Promise<Map<string, string[]>> {
	const graph = new Map<string, string[]>();
	const idRegex = DATE_TOKEN_REGEX[format].id;
	const dependsOnRegex = new RegExp(DATE_TOKEN_REGEX[format].dependsOn.source, `${DATE_TOKEN_REGEX[format].dependsOn.flags.replace('g', '')}g`);
	for (const file of plugin.app.vault.getMarkdownFiles()) {
		try {
			const body = await plugin.app.vault.read(file);
			const lines = body.split('\n');
			for (const line of lines) {
				if (!/^\s*-\s*\[[^\]]*\]/.test(line)) continue;
				const idMatch = idRegex.exec(line);
				const id = idMatch?.[1];
				if (!id) continue;
				const deps = [...line.matchAll(dependsOnRegex)].map((m) => m[1]).filter((dep): dep is string => !!dep);
				graph.set(id, deps);
			}
		} catch {
			// Ignore unreadable files.
		}
	}
	return graph;
}

function isReachable(graph: Map<string, string[]>, fromIds: string[], toIds: string[]): boolean {
	if (fromIds.length === 0 || toIds.length === 0) return false;
	const targets = new Set(toIds);
	for (const id of fromIds) {
		if (targets.has(id)) return true;
	}
	const visited = new Set<string>();
	const stack = [...fromIds];
	while (stack.length > 0) {
		const id = stack.pop()!;
		if (targets.has(id)) return true;
		if (visited.has(id)) continue;
		visited.add(id);
		const deps = graph.get(id);
		if (deps) {
			for (const dep of deps) {
				if (targets.has(dep)) return true;
				if (!visited.has(dep)) stack.push(dep);
			}
		}
	}
	return false;
}

/**
 * Check whether adding blockedByRefs and blockingRefs to the current task would create a cycle.
 *
 * - A cycle exists if the current task's ID is reachable from any task it would depend on (blockedBy).
 * - A cycle exists if any task that would depend on the current task (blocking) is already reachable
 *   from the current task.
 * - For a new task with no ID, a cycle exists if any blockedBy task can reach any blocking task.
 */
export async function wouldCreateDependencyCycle(
	plugin: LifeUIPlugin,
	currentTaskId: string | undefined,
	blockedByRefs: TaskRef[],
	blockingRefs: TaskRef[],
	format: TaskDateFormat,
): Promise<boolean> {
	if (blockedByRefs.length === 0 && blockingRefs.length === 0) return false;

	const graph = await buildDependencyGraph(plugin, format);
	const blockedByIds = blockedByRefs
		.map((ref) => parseTaskLine(ref.currentLine, format).id)
		.filter((id): id is string => !!id);
	const blockingIds = blockingRefs
		.map((ref) => parseTaskLine(ref.currentLine, format).id)
		.filter((id): id is string => !!id);

	if (currentTaskId) {
		if (isReachable(graph, blockedByIds, [currentTaskId])) return true;
		if (isReachable(graph, [currentTaskId], blockingIds)) return true;
	} else if (blockedByIds.length > 0 && blockingIds.length > 0) {
		if (isReachable(graph, blockedByIds, blockingIds)) return true;
	}
	return false;
}

/** Add an ID to the dependsOn token of a task line. */
export function addDependencyToTaskLine(line: string, id: string, format: TaskDateFormat): string {
	const regex = DATE_TOKEN_REGEX[format].dependsOn;
	const match = regex.exec(line);
	if (!match) {
		return `${line} ${formatRefToken('dependsOn', id, format)}`;
	}
	const ids = match[1]!.split(',').map((s) => s.trim()).filter(Boolean);
	if (ids.includes(id)) return line;
	ids.push(id);
	return line.replace(regex, formatRefToken('dependsOn', ids.join(', '), format));
}

/** Remove an ID from the dependsOn token of a task line, dropping the token if empty. */
export function removeDependencyFromTaskLine(line: string, id: string, format: TaskDateFormat): string {
	const regex = DATE_TOKEN_REGEX[format].dependsOn;
	const match = regex.exec(line);
	if (!match) return line;
	const ids = match[1]!.split(',').map((s) => s.trim()).filter(Boolean).filter((x) => x !== id);
	if (ids.length === 0) {
		return line.replace(regex, '').replace(/\s+/g, ' ').trim();
	}
	return line.replace(regex, formatRefToken('dependsOn', ids.join(', '), format));
}

/** Add a dependsOn ID to a specific referenced task in the vault. */
export async function addDependencyToRef(plugin: LifeUIPlugin, ref: TaskRef, dependsOnId: string, format: TaskDateFormat): Promise<void> {
	const body = await plugin.app.vault.read(ref.file);
	const lines = body.split('\n');
	if (ref.lineNumber >= lines.length) throw new Error('Referenced task line no longer exists');
	const line = lines[ref.lineNumber]!;
	if (!/^\s*-\s*\[[^\]]*\]/.test(line)) throw new Error('Referenced task line has changed');
	const updated = addDependencyToTaskLine(line, dependsOnId, format);
	if (updated === line) return;
	lines[ref.lineNumber] = updated;
	ref.currentLine = updated;
	await plugin.app.vault.modify(ref.file, lines.join('\n'));
}

/** Remove a dependsOn ID from a specific referenced task in the vault. */
export async function removeDependencyFromRef(plugin: LifeUIPlugin, ref: TaskRef, dependsOnId: string, format: TaskDateFormat): Promise<void> {
	const body = await plugin.app.vault.read(ref.file);
	const lines = body.split('\n');
	if (ref.lineNumber >= lines.length) throw new Error('Referenced task line no longer exists');
	const line = lines[ref.lineNumber]!;
	if (!/^\s*-\s*\[[^\]]*\]/.test(line)) throw new Error('Referenced task line has changed');
	const updated = removeDependencyFromTaskLine(line, dependsOnId, format);
	if (updated === line) return;
	lines[ref.lineNumber] = updated;
	ref.currentLine = updated;
	await plugin.app.vault.modify(ref.file, lines.join('\n'));
}

/** Wizard/editing payload for a task. */
export interface TaskWizardData {
	targetFile: TFile;
	description: string;
	laneSymbol: string;
	id?: string;
	priority: 'none' | 'lowest' | 'low' | 'medium' | 'high' | 'highest';
	dueDate: string;
	scheduledDate: string;
	startDate: string;
	createdDate: string;
	doneDate: string;
	cancelledDate: string;
	forwardOnly: boolean;
	blockedBy: TaskRef[];
	blocking: TaskRef[];
	effortTag: '' | '1' | '2' | '3';
	estimateTag: string;
	contextTags: string[];
}

const PRIORITY_LABELS: Record<TaskWizardData['priority'], string> = {
	none: '',
	lowest: '⏬',
	low: '🔽',
	medium: '🔼',
	high: '⏫',
	highest: '🔺',
};

/** Build the canonical task line string from wizard/edit data. */
export function serializeTaskLine(data: Partial<TaskWizardData>, format: TaskDateFormat): string {
	const tags: string[] = [];
	if (data.effortTag) tags.push(`#1_When/Effort/${data.effortTag}`);
	if (data.estimateTag) tags.push(`#1_When/Estimate/${data.estimateTag}`);
	for (const tag of data.contextTags ?? []) {
		if (tag) tags.push(tag);
	}

	const priority = data.priority ? PRIORITY_LABELS[data.priority] : '';

	const parts: string[] = [
		data.description ?? '',
		...tags,
		priority,
	];

	const pushDate = (field: 'due' | 'scheduled' | 'start' | 'created' | 'done' | 'cancelled', value?: string) => {
		if (value) parts.push(formatDateToken(field, value, format));
	};
	pushDate('created', data.createdDate);
	pushDate('scheduled', data.scheduledDate);
	pushDate('start', data.startDate);

	const dependsOn = (data.blockedBy ?? []).map((ref) => {
		const id = parseTaskLine(ref.currentLine, format).id;
		if (!id) throw new Error(`Dependency target ${ref.file.basename}:${ref.lineNumber} has no ID`);
		return id;
	}).filter(Boolean);
	if (dependsOn.length > 0) {
		parts.push(formatRefToken('dependsOn', dependsOn.join(', '), format));
	}
	if (data.id) {
		parts.push(formatRefToken('id', data.id, format));
	}

	pushDate('due', data.dueDate);
	pushDate('done', data.doneDate);
	pushDate('cancelled', data.cancelledDate);

	const line = parts.filter((p) => p).join(' ');
	return `- [${data.laneSymbol ?? ' '}] ${line}`;
}
