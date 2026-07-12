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
		blocked: plugin.settings.taskSymbolBlocked || '8',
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

		const symbols: Record<LaneStatus, string> = {
			prepared: plugin.settings.taskPreparedTasksSymbol || todo?.symbol || ' ',
			activated: plugin.settings.taskActivatedTasksSymbol || inProgress?.symbol || '/',
			completed: plugin.settings.taskCompletedTasksSymbol || done?.symbol || 'x',
			discarded: plugin.settings.taskDiscardedTasksSymbol || cancelled?.symbol || '-',
			blocked: plugin.settings.taskBlockedTasksStatusName || firstOnHold?.symbol || '8',
			unprocessed: plugin.settings.taskUnprocessedTasksStatusName || secondOnHold?.symbol || firstOnHold?.symbol || '_',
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

	const dependsOn = [...line.matchAll(regex.dependsOn)].map((m) => m[1]!).filter(Boolean);
	const tags = [...line.matchAll(/(^|\s)(#[\w/]+)/g)].map((m) => m[2]!).filter(Boolean);
	const priority = PRIORITY_EMOJIS.find((p) => line.includes(p)) ?? null;

	let description = line.replace(/^-\s*\[[^\]]*\]\s*/, '');
	for (const tag of tags) description = description.replace(tag, '');
	for (const emoji of PRIORITY_EMOJIS) description = description.replace(emoji, '');
	for (const field of ['due', 'scheduled', 'start', 'created', 'done', 'cancelled', 'id', 'dependsOn'] as const) {
		description = description.replace(regex[field], '');
	}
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
