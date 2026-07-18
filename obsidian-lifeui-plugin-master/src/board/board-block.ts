import { App, FuzzySuggestModal, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, Notice, Plugin, TFile } from 'obsidian';

interface AppWithInternalPlugins extends App {
	plugins: { enabledPlugins: Set<string> };
}
import Sortable from 'sortablejs';
import { NoteListenerRegistry } from '../utils/note-listener';
import { resolveChildNotes, ChildNoteRef, extractWikilinkTarget } from '../utils/parent-resolver';
import { renderError, adjustProgress } from '../progress/progress-block';
import { fmStr } from '../utils/fm-str';
import type LifeUIPlugin from '../main';
import { buildParentWikilink, findParentCandidates, getDisplayName as getNoteDisplayName } from '../commands/note-creation';
import { createAreaCommand } from '../commands/create-area';
import { createObjectiveCommand } from '../commands/create-objective';
import { createKeyResultCommand } from '../commands/create-key-result';
import { createProjectCommand } from '../commands/create-project';
import { createOrOpenGoals } from '../commands/create-goals';
import {
	STATUS_LANES,
	type LaneStatus,
	laneToSymbol,
	symbolToLane,
	nextLane,
	readTasksPluginData,
	getTaskDateFormat,
	parseTaskLine,
	isProcessed,
	formatDateToken,
	DATE_TOKEN_REGEX,
	type TasksPluginData,
	type ParsedTask,
} from '../tasks/task-utils';
import { openNewTaskWizard } from '../tasks/task-wizard';
import { openTaskEditModal } from '../tasks/task-edit-modal';
import { formatEstimateLabel } from '../tasks/tag-input';

/** filePath → 0-indexed line number of the task just appended by the wizard. Consumed on the next render. */
const pendingNewTaskLine = new Map<string, number>();

/** Called by the task wizard immediately before vault.modify so the next board render can flash the new card. */
export function markPendingNewTask(filePath: string, lineNumber: number): void {
	pendingNewTaskLine.set(filePath, lineNumber);
	setTimeout(() => pendingNewTaskLine.delete(filePath), 10_000);
}

// PRD §2 Status lanes — all 6 always shown when board has cards

export function createBoardProcessor(plugin: LifeUIPlugin, registry: NoteListenerRegistry) {
	return (_source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const filePath = ctx.sourcePath;

		const render = () => renderBoard(plugin, el, filePath, registry);
		render();

		// Debounced layout-change handler — avoids spurious re-renders when modals open/close.
		let layoutTimer: ReturnType<typeof setTimeout> | null = null;
		const onLayout = () => {
			if (layoutTimer !== null) clearTimeout(layoutTimer);
			layoutTimer = setTimeout(render, 50);
		};

		const child = new LifeUIBoardChild(plugin, el, filePath, registry.register(filePath, render), onLayout);
		ctx.addChild(child);
	};
}

class LifeUIBoardChild extends MarkdownRenderChild {
	private readonly cleanup: () => void;
	private readonly plugin: LifeUIPlugin;
	private readonly layoutRef: ReturnType<import('obsidian').App['workspace']['on']>;
	constructor(plugin: Plugin, el: HTMLElement, _filePath: string, cleanup: () => void, onLayout: () => void) {
		super(el);
		this.plugin = plugin as LifeUIPlugin;
		this.cleanup = cleanup;
		this.layoutRef = this.plugin.app.workspace.on('layout-change', onLayout);
	}
	onunload(): void {
		this.cleanup();
		this.plugin.app.workspace.offref(this.layoutRef);
	}
}

// ─── Main dispatch ────────────────────────────────────────────────────────────

function isEditMode(plugin: LifeUIPlugin, filePath: string): boolean {
	let result = false;
	plugin.app.workspace.iterateAllLeaves((leaf) => {
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		if (view.file?.path !== filePath) return;
		if (view.getMode() === 'source') result = true;
	});
	return result;
}

function renderBoard(plugin: LifeUIPlugin, el: HTMLElement, filePath: string, registry: NoteListenerRegistry): void {
	const scrollToLane = el.dataset['scrollToLane'];
	delete el.dataset['scrollToLane'];

	el.empty();

	const file = plugin.app.vault.getAbstractFileByPath(filePath);
	if (!file || !(file instanceof TFile)) {
		renderError(el, 'Could not find the host note.');
		return;
	}

	const cache = plugin.app.metadataCache.getFileCache(file);
	if (!cache?.frontmatter) {
		renderError(el, 'lifeui-board: Add `object: goals|area|objective|key-result|project` to this note\'s properties to render a board.');
		return;
	}

	const objectType = fmStr(cache.frontmatter['object'] as unknown).toLowerCase();
	let depPaths: string[] = [];
	const isEdit = isEditMode(plugin, filePath);

	switch (objectType) {
		case 'goals':
			depPaths = renderGoalsBoard(plugin, el, file, isEdit, scrollToLane);
			break;
		case 'area':
			depPaths = renderStatusBoard(plugin, el, file, 'objective', 'Objectives', scrollToLane, isEdit);
			break;
		case 'objective':
			depPaths = renderStatusBoard(plugin, el, file, 'key-result', 'Key Results', scrollToLane, isEdit);
			break;
		case 'key-result':
			depPaths = renderStatusBoard(plugin, el, file, 'project', 'Projects', scrollToLane, isEdit);
			break;
		case 'project':
			depPaths = renderProjectTaskBoard(plugin, el, file, scrollToLane, isEdit);
			break;
		default:
			renderError(el, 'lifeui-board: Add `object: goals|area|objective|key-result|project` to this note\'s properties to render a board.');
	}

	registry.setDependencies(filePath, depPaths);
}

// ─── Goals board ─────────────────────────────────────────────────────────────

function renderEditModeNotice(el: HTMLElement, boardName: string): void {
	const notice = el.createDiv({ cls: 'lifeui-board-loading' });
	notice.textContent = `Switch note to preview mode to render the ${boardName} board.`;
}

function renderGoalsBoard(plugin: LifeUIPlugin, el: HTMLElement, hostFile: TFile, isEditMode: boolean, scrollToArea?: string): string[] {
	if (isEditMode) {
		renderEditModeNotice(el, 'Goals');
		return [];
	}

	const areaNotes = getAreaNotes(plugin);
	const allObjectives = getObjectiveNotes(plugin);

	if (areaNotes.length === 0) {
		renderGoalsEmptyBoard(plugin, el);
		return [];
	}

	const board = el.createDiv({ cls: 'lifeui-board lifeui-board-goals' });
	if (isEditMode) board.addClass('lifeui-read-only');
	board.setAttribute('role', 'region');
	board.setAttribute('aria-label', 'Goals board');

	// Detect duplicate area display names and track paths needing disambiguation
	const displayNameCounts = new Map<string, number>();
	for (const area of areaNotes) {
		const name = getDisplayName(area);
		displayNameCounts.set(name, (displayNameCounts.get(name) ?? 0) + 1);
	}

	const warnings: string[] = [];
	const duplicateNames = [...displayNameCounts.entries()].filter(([, c]) => c > 1).map(([n]) => n);
	if (duplicateNames.length > 0) {
		warnings.push(`lifeui-board: duplicate Area column headers found (${duplicateNames.join(', ')}). Disambiguating with folder path.`);
	}

	// Map objectives by parent wikilink → area file path
	const objectivesByArea = new Map<string, ChildNoteRef[]>();
	const orphanedObjectives: ChildNoteRef[] = [];

	for (const obj of allObjectives) {
		const parentProp = fmStr(obj.frontmatter['parent']);
		const linkTarget = extractWikilinkTarget(parentProp);
		let matched = false;

		if (linkTarget) {
			const resolved = plugin.app.metadataCache.getFirstLinkpathDest(linkTarget, obj.file.path);
			if (resolved) {
				const areaExists = areaNotes.some(a => a.file.path === resolved.path);
				if (areaExists) {
					const key = resolved.path;
					if (!objectivesByArea.has(key)) objectivesByArea.set(key, []);
					objectivesByArea.get(key)!.push(obj);
					matched = true;
				}
			}
		}

		if (!matched) orphanedObjectives.push(obj);
	}

	// Count ambiguous (unresolved) objectives for warning
	if (orphanedObjectives.length > 0) {
		warnings.push(`lifeui-board: ${orphanedObjectives.length} Objective(s) have ambiguous parent links that could not be resolved in the expected folder.`);
	}

	// Render warnings
	for (const w of warnings) {
		const warnEl = el.createDiv({ cls: 'lifeui-board-warning' });
		warnEl.createSpan({ cls: 'lifeui-warning-icon', text: '⚠' });
		warnEl.createSpan({ cls: 'lifeui-warning-text', text: w });
		el.insertBefore(warnEl, board);
	}

	// Uncategorized column — rendered first when orphans exist
	if (orphanedObjectives.length > 0) {
		const col = createGoalsColumn(plugin, board, 'Uncategorized', orphanedObjectives, hostFile, null);
		if (!isEditMode) setupGoalsDrop(plugin, col, hostFile);
	}

	// Sort areas A-Z by display name
	const sortedAreas = [...areaNotes].sort((a, b) => {
		const na = getDisplayName(a).toLowerCase();
		const nb = getDisplayName(b).toLowerCase();
		return na < nb ? -1 : na > nb ? 1 : 0;
	});

	for (const area of sortedAreas) {
		const displayName = getDisplayName(area);
		const isDuplicate = (displayNameCounts.get(displayName) ?? 0) > 1;
		const colLabel = isDuplicate ? `${displayName} (${area.file.parent?.path ?? ''})` : displayName;
		const objectives = sortCardsByCreated(objectivesByArea.get(area.file.path) ?? []);
		const col = createGoalsColumn(plugin, board, colLabel, objectives, hostFile, area.file);
		if (!isEditMode) setupGoalsDrop(plugin, col, hostFile);
	}

	// Add New Area button to Goals board
	const boardHeader = board.createDiv({ cls: 'lifeui-board-header' });
	// eslint-disable-next-line obsidianmd/ui/sentence-case
	const newAreaBtn = boardHeader.createEl('button', { text: 'New Area', cls: 'lifeui-board-new-btn' });
	newAreaBtn.addEventListener('click', () => {
		createAreaCommand(plugin);
	});

	// If board has area columns but zero objectives total, show notice below
	if (allObjectives.length === 0) {
		const notice = el.createDiv({ cls: 'lifeui-board-empty-notice' });
		// eslint-disable-next-line obsidianmd/ui/sentence-case -- "Objectives" and "New Objective" are proper UI labels matching command names
		notice.textContent = 'No Objectives found. Use LifeUI: New Objective to add one.';
	}

	if (scrollToArea) {
		requestAnimationFrame(() => {
			const target = board.querySelector<HTMLElement>(`[data-area-path="${scrollToArea}"]`);
			target?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
		});
	}

	return [
		...areaNotes.map(a => a.file.path),
		...allObjectives.map(o => o.file.path),
	];
}

function createGoalsColumn(
	plugin: LifeUIPlugin,
	board: HTMLElement,
	label: string,
	objectives: ChildNoteRef[],
	hostFile: TFile,
	areaFile: TFile | null,
): HTMLElement {
	const col = board.createDiv({ cls: 'lifeui-board-column' });
	col.setAttribute('role', 'list');
	col.dataset['areaPath'] = areaFile?.path ?? '';

	const header = col.createDiv({ cls: 'lifeui-board-lane-header' });
	header.createSpan({ cls: 'lifeui-lane-label', text: label });
	const badge = header.createSpan({ cls: 'lifeui-lane-badge', text: `${objectives.length}` });
	badge.setAttribute('aria-label', `${objectives.length} Objectives`);

	const cardList = col.createDiv({ cls: 'lifeui-board-card-list' });
	cardList.dataset['areaPath'] = areaFile?.path ?? '';

	if (objectives.length === 0) {
		const placeholder = cardList.createDiv({ cls: 'lifeui-board-empty-lane' });
		// eslint-disable-next-line obsidianmd/ui/sentence-case
		const btn = placeholder.createEl('button', { text: 'New Objective', cls: 'lifeui-empty-lane-btn' });
		btn.addEventListener('click', () => createObjectiveCommand(plugin, areaFile ?? undefined));
	} else {
		for (const obj of objectives) {
			const card = buildObjectiveCard(plugin, obj, hostFile);
			cardList.appendChild(card);
		}
	}

	return col;
}

function setupGoalsDrop(plugin: Plugin, col: HTMLElement, _hostFile: TFile): void {
	const cardList = col.querySelector('.lifeui-board-card-list') as HTMLElement;
	if (!cardList) return;

	const scrollContainer = col.closest<HTMLElement>('.lifeui-board-goals') ?? undefined;
	const isMobile = document.body.classList.contains('is-mobile');

	let edgeScrollRaf = 0;

	function startEdgeScroll(clientX: number): void {
		if (!scrollContainer) return;
		const rect = scrollContainer.getBoundingClientRect();
		const zone = 60;
		const speed = 10;
		let delta = 0;
		if (clientX < rect.left + zone) {
			delta = -speed * (1 - (clientX - rect.left) / zone);
		} else if (clientX > rect.right - zone) {
			delta = speed * (1 - (rect.right - clientX) / zone);
		}
		if (delta !== 0) scrollContainer.scrollLeft += delta;
		edgeScrollRaf = requestAnimationFrame(() => startEdgeScroll(clientX));
	}

	function stopEdgeScroll(): void {
		cancelAnimationFrame(edgeScrollRaf);
		edgeScrollRaf = 0;
	}

	let lastClientX = 0;
	const onPointerMove = (e: PointerEvent) => {
		lastClientX = e.clientX;
		stopEdgeScroll();
		startEdgeScroll(lastClientX);
	};

	Sortable.create(cardList, {
		group: 'goals-board',
		animation: 200,
		handle: '.lifeui-drag-handle',
		ghostClass: 'lifeui-sortable-ghost',
		dragClass: 'lifeui-sortable-drag',
		forceFallback: isMobile,
		onStart: () => {
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': 'none' });
			document.addEventListener('pointermove', onPointerMove);
		},
		onEnd: async (evt) => {
			stopEdgeScroll();
			document.removeEventListener('pointermove', onPointerMove);
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': '' });
			// onEnd fires on the SOURCE list — skip if dropped back in the same column
			if (evt.from === evt.to) return;

			const cardEl: HTMLElement = evt.item;
			const notePath = cardEl.dataset['notePath'] ?? '';
			if (!notePath) return;

			// Read the destination area path from the target card-list's dataset
			const destAreaPath = evt.to.dataset['areaPath'] ?? '';

			// Store destination area so re-render can scroll it into view
			let boardRoot = col.closest<HTMLElement>('.lifeui-board-goals');
			if (boardRoot?.parentElement) boardRoot.parentElement.dataset['scrollToLane'] = destAreaPath;
			let newParent = '';
			if (destAreaPath) {
				const destAreaFile = plugin.app.vault.getAbstractFileByPath(destAreaPath);
				if (destAreaFile instanceof TFile) {
					newParent = `[[${destAreaFile.basename}]]`;
				}
			}

			const noteFile = plugin.app.vault.getAbstractFileByPath(notePath);
			if (!noteFile || !(noteFile instanceof TFile)) return;

			try {
				await plugin.app.fileManager.processFrontMatter(noteFile, (fm: Record<string, unknown>) => {
					fm['parent'] = newParent;
				});
			} catch (e) {
				renderError(col, `lifeui-board: could not save change — ${String(e)}. Card has been returned to its original position.`);
				evt.from.insertBefore(cardEl, evt.from.children[evt.oldIndex ?? 0] ?? null);
			}
		},
	});
}

// ─── Parent breadcrumb ───────────────────────────────────────────────────────

function renderParentBreadcrumb(plugin: LifeUIPlugin, el: HTMLElement, hostFile: TFile): void {
	// Walk up the ancestor chain collecting [displayName, TFile] pairs
	const ancestors: Array<{ name: string; file: TFile }> = [];
	let current: TFile = hostFile;
	const visited = new Set<string>();

	while (true) {
		if (visited.has(current.path)) break; // cycle guard
		visited.add(current.path);
		const cache = plugin.app.metadataCache.getFileCache(current);
		const parentProp = fmStr(cache?.frontmatter?.['parent']).trim();
		if (!parentProp) break;
		const linkTarget = extractWikilinkTarget(parentProp);
		if (!linkTarget) break;
		const parentFile = plugin.app.metadataCache.getFirstLinkpathDest(linkTarget, current.path);
		if (!parentFile) break;
		const parentCache = plugin.app.metadataCache.getFileCache(parentFile);
		const rawAliases = parentCache?.frontmatter?.['aliases'] as unknown;
		const displayName = (Array.isArray(rawAliases) && typeof rawAliases[0] === 'string' && rawAliases[0].trim())
			? rawAliases[0].trim()
			: parentFile.basename;
		ancestors.push({ name: displayName, file: parentFile });
		current = parentFile;
	}

	const bar = el.createDiv({ cls: 'lifeui-breadcrumb' });
	bar.createSpan({ cls: 'lifeui-breadcrumb-label', text: 'Navigation: ' });

	const hostCache = plugin.app.metadataCache.getFileCache(hostFile);
	if (fmStr(hostCache?.frontmatter?.['object']).toLowerCase() === 'area') {
		const link = bar.createSpan({ cls: 'lifeui-breadcrumb-link', text: 'Goals' });
		link.addEventListener('click', () => {
			void createOrOpenGoals(plugin);
		});
		return;
	}

	if (ancestors.length > 0) {
		// Render outermost → innermost (closest parent last)
		ancestors.reverse();
		for (let i = 0; i < ancestors.length; i++) {
			const ancestor = ancestors[i]!;
			if (i > 0) bar.createSpan({ cls: 'lifeui-breadcrumb-sep', text: ' › ' });
			const link = bar.createSpan({ cls: 'lifeui-breadcrumb-link', text: ancestor.name });
			link.addEventListener('click', () => {
				void plugin.app.workspace.openLinkText(ancestor.file.basename, '', false);
			});
		}
		return;
	}

	// No parent link: offer a picker to connect a parent of the expected type
	const expected = getExpectedParentType(hostFile, plugin);
	if (!expected) return;

	const candidates = findParentCandidates(plugin, expected.type, expected.folder);
	const prompt = bar.createSpan({ cls: 'lifeui-breadcrumb-link lifeui-breadcrumb-missing', text: `Add related ${expected.label}` });
	prompt.addEventListener('click', () => {
		new ParentSuggestModal(plugin.app, plugin, candidates, hostFile, expected.label, (selected) => {
			void plugin.app.fileManager.processFrontMatter(hostFile, (fm: Record<string, unknown>) => {
				fm['parent'] = buildParentWikilink(selected.basename);
			});
		}, () => {
			switch (expected.type) {
				case 'area':
					createAreaCommand(plugin);
					break;
				case 'objective':
					createObjectiveCommand(plugin);
					break;
				case 'key-result':
					createKeyResultCommand(plugin);
					break;
			}
		}).open();
	});
}

function getExpectedParentType(hostFile: TFile, plugin: LifeUIPlugin): { type: string; folder: string; label: string } | null {
	const cache = plugin.app.metadataCache.getFileCache(hostFile);
	const objectType = fmStr(cache?.frontmatter?.['object']).toLowerCase();
	switch (objectType) {
		case 'objective':
			return { type: 'area', folder: plugin.settings.areasFolder, label: 'Area' };
		case 'key-result':
			return { type: 'objective', folder: plugin.settings.objectivesFolder, label: 'Objective' };
		case 'project':
			return { type: 'key-result', folder: plugin.settings.keyResultsFolder, label: 'Key Result' };
		default:
			return null;
	}
}

type NewCandidateItem = { kind: 'new'; label: string };
type ParentCandidate = TFile | NewCandidateItem;

class ParentSuggestModal extends FuzzySuggestModal<ParentCandidate> {
	constructor(
		app: App,
		private readonly plugin: Plugin,
		private readonly candidates: TFile[],
		private readonly hostFile: TFile,
		private readonly label: string,
		private readonly onSelect: (file: TFile) => void,
		private readonly onCreateNew: () => void,
	) {
		super(app);
		this.setTitle(`Select related ${label}`);
		this.setPlaceholder(`Type to filter ${label} notes...`);
	}

	getItems(): ParentCandidate[] {
		return [{ kind: 'new', label: this.label }, ...this.candidates];
	}

	getItemText(item: ParentCandidate): string {
		if (item instanceof TFile) {
			return getNoteDisplayName(this.plugin, item);
		}
		return `New ${item.label}`;
	}

	onChooseItem(item: ParentCandidate): void {
		if (item instanceof TFile) {
			this.onSelect(item);
			return;
		}
		this.onCreateNew();
	}
}

// ─── Status board (Area/Objective/KR) ────────────────────────────────────────

function renderStatusBoard(plugin: LifeUIPlugin, el: HTMLElement, hostFile: TFile, childType: string, childTypePlural: string, scrollToLane?: string, isEditMode = false): string[] {
	if (isEditMode) {
		renderEditModeNotice(el, childTypePlural);
		return [];
	}

	renderParentBreadcrumb(plugin, el, hostFile);

	const children = resolveChildNotes(plugin, hostFile, childType);

	if (children.length === 0) {
		renderStatusEmptyBoard(plugin, el, hostFile, childType);
		return [];
	}

	const view = el.createDiv({ cls: 'lifeui-status-view' });
	if (isEditMode) view.addClass('lifeui-read-only');
	view.setAttribute('role', 'region');
	view.setAttribute('aria-label', `${childTypePlural} board`);

	const byLane = new Map<LaneStatus, ChildNoteRef[]>();
	for (const lane of STATUS_LANES) byLane.set(lane, []);

	for (const child of children) {
		const rawStatus = fmStr(child.frontmatter['status']).toLowerCase() as LaneStatus;
		const lane: LaneStatus = STATUS_LANES.includes(rawStatus) ? rawStatus : 'unprocessed';
		byLane.get(lane)!.push(child);
	}

	// Section 1 — Unprocessed shelf (full-width single lane, 2-column card grid)
	const unprocessedShelf = view.createDiv({ cls: 'lifeui-shelf lifeui-shelf-unprocessed' });
	const unprocessedCards = sortCardsByCreated(byLane.get('unprocessed') ?? []);
	const unprocessedEl = createStatusLane(plugin, unprocessedShelf, 'unprocessed', unprocessedCards, childType, hostFile);
	unprocessedEl.addClass('lifeui-lane-multi-col');
	if (!isEditMode) setupStatusDrop(plugin, unprocessedEl, 'unprocessed', hostFile);

	// Section 2 — Pipeline board: three columns Prepared / Blocked / Activated
	const pipeline = view.createDiv({ cls: 'lifeui-board lifeui-board-pipeline' });
	pipeline.setAttribute('role', 'group');
	pipeline.setAttribute('aria-label', 'Pipeline');
	for (const lane of ['prepared', 'blocked', 'activated'] as LaneStatus[]) {
		const cards = sortCardsByCreated(byLane.get(lane) ?? []);
		const laneEl = createStatusLane(plugin, pipeline, lane, cards, childType, hostFile);
		if (!isEditMode) setupStatusDrop(plugin, laneEl, lane, hostFile);
	}

	// Section 3 — two-column group: Completed / Discarded
	const outcomeGroup = view.createDiv({ cls: 'lifeui-board lifeui-board-outcomes' });
	for (const lane of ['completed', 'discarded'] as LaneStatus[]) {
		const cards = sortCardsByCreated(byLane.get(lane) ?? []);
		const laneEl = createStatusLane(plugin, outcomeGroup, lane, cards, childType, hostFile);
		if (!isEditMode) setupStatusDrop(plugin, laneEl, lane, hostFile);
	}

	if (scrollToLane) {
		requestAnimationFrame(() => {
			const target = view.querySelector<HTMLElement>(`[data-lane="${scrollToLane}"]`);
			target?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
		});
	}

	return children.map(c => c.file.path);
}

// ─── Project task board ────────────────────────────────────────────────────

interface TaskCard {
	lineNumber: number;
	line: string;
	symbol: string;
	lane: LaneStatus;
	parsed: ParsedTask;
	subtasks: TaskCard[];
}

type DateField = 'dueDate' | 'scheduledDate' | 'startDate' | 'createdDate' | 'doneDate' | 'cancelledDate';

const TASK_DATE_LABELS: Record<DateField, string> = {
	dueDate: 'Due',
	scheduledDate: 'Scheduled',
	startDate: 'Start',
	createdDate: 'Created',
	doneDate: 'Completion',
	cancelledDate: 'Cancelled',
};

const TASK_DATE_EMOJIS: Record<DateField, string> = {
	dueDate: '📅',
	scheduledDate: '⏳',
	startDate: '🛫',
	createdDate: '➕',
	doneDate: '✅',
	cancelledDate: '❌',
};

const TASK_REF_LABELS = {
	id: 'ID',
	dependsOn: 'Depends On',
};

const TASK_REF_EMOJIS = {
	id: '🆔',
	dependsOn: '⛔',
};


const DIFFICULTY_LABELS: Record<string, string> = {
	'1': 'Easy',
	'2': 'Moderate',
	'3': 'Hard',
};

function getDifficultyLevel(tags: string[]): string | null {
	const tag = tags.find((t) => /^#1_When\/Effort\/\d$/.test(t));
	const match = tag?.match(/^#1_When\/Effort\/(\d)$/);
	return match?.[1] ?? null;
}

function getEstimateMinutes(tags: string[]): string | null {
	const tag = tags.find((t) => /^#1_When\/Estimate\/\d+$/.test(t));
	const match = tag?.match(/^#1_When\/Estimate\/(\d+)$/);
	return match?.[1] ?? null;
}

function getContextTags(tags: string[]): string[] {
	return tags.filter((t) => /^#[234]_/.test(t));
}

function renderProjectTaskBoard(
	plugin: LifeUIPlugin,
	el: HTMLElement,
	hostFile: TFile,
	scrollToLane?: string,
	isEditMode = false,
): string[] {
	if (isEditMode) {
		renderEditModeNotice(el, 'task');
		return [hostFile.path];
	}

	renderParentBreadcrumb(plugin, el, hostFile);

	const view = el.createDiv({ cls: 'lifeui-status-view' });
	view.setAttribute('role', 'region');
	view.setAttribute('aria-label', 'Project task board');

	void renderWithTasksData(plugin, view, hostFile, scrollToLane);

	return [hostFile.path];
}

async function renderWithTasksData(
	plugin: LifeUIPlugin,
	view: HTMLElement,
	hostFile: TFile,
	scrollToLane: string | undefined,
): Promise<void> {
	const loading = view.createDiv({ cls: 'lifeui-board-loading' });
	try {
		const [tasksData, body] = await Promise.all([
			readTasksPluginData(plugin),
			plugin.app.vault.read(hostFile),
		]);

		loading.remove();

		// If the board was re-rendered while we were awaiting, this view is detached — abort.
		if (!view.isConnected) return;
		const format = getTaskDateFormat(plugin, tasksData);
		const lines = body.split('\n');

		// Parse tasks directly from the file body so stale metadataCache never causes
		// missing or wrong-line renders after an edit.
		const topTasks = buildTaskCardsFromBody(lines, format);

		if (topTasks.length === 0) {
			renderTaskEmptyBoard(plugin, view, hostFile);
			return;
		}

		const byLane = new Map<LaneStatus, TaskCard[]>();
		for (const lane of STATUS_LANES) byLane.set(lane, []);

		for (const task of topTasks) {
			task.lane = symbolToLane(task.symbol, plugin, tasksData);
			for (const sub of task.subtasks) {
				sub.lane = symbolToLane(sub.symbol, plugin, tasksData);
			}
			byLane.get(task.lane)!.push(task);
		}

		// Section 1 — Unprocessed shelf (full-width single lane, 2-column card grid)
		const unprocessedShelf = view.createDiv({ cls: 'lifeui-shelf lifeui-shelf-unprocessed' });
		// Build a set of all known task IDs for broken-dependency detection.
		const knownIds = new Set<string>();
		for (const task of topTasks) {
			if (task.parsed.id) knownIds.add(task.parsed.id);
			for (const sub of task.subtasks) {
				if (sub.parsed.id) knownIds.add(sub.parsed.id);
			}
		}

		const unprocessedCards = sortTaskCards(byLane.get('unprocessed') ?? []);
		const unprocessedEl = createTaskLane(plugin, unprocessedShelf, 'unprocessed', unprocessedCards, hostFile, tasksData, format, knownIds);
		unprocessedEl.addClass('lifeui-lane-multi-col');
		setupTaskDrop(plugin, unprocessedEl, 'unprocessed', hostFile, tasksData);

		// Section 2 — Pipeline board: three columns Prepared / Blocked / Activated
		const pipeline = view.createDiv({ cls: 'lifeui-board lifeui-board-pipeline' });
		pipeline.setAttribute('role', 'group');
		pipeline.setAttribute('aria-label', 'Pipeline');
		for (const lane of ['prepared', 'blocked', 'activated'] as LaneStatus[]) {
			const cards = sortTaskCards(byLane.get(lane) ?? []);
			const laneEl = createTaskLane(plugin, pipeline, lane, cards, hostFile, tasksData, format, knownIds);
			setupTaskDrop(plugin, laneEl, lane, hostFile, tasksData);
		}

		// Section 3 — two-column group: Completed / Discarded
		const outcomeGroup = view.createDiv({ cls: 'lifeui-board lifeui-board-outcomes' });
		for (const lane of ['completed', 'discarded'] as LaneStatus[]) {
			const cards = sortTaskCards(byLane.get(lane) ?? []);
			const laneEl = createTaskLane(plugin, outcomeGroup, lane, cards, hostFile, tasksData, format, knownIds);
			setupTaskDrop(plugin, laneEl, lane, hostFile, tasksData);
		}

		const pendingLine = pendingNewTaskLine.get(hostFile.path);
		if (pendingLine !== undefined) {
			// Use a short delay so the DOM is fully painted before we search and flash.
			setTimeout(() => {
				if (!view.isConnected) return;
				const cardEl = view.querySelector<HTMLElement>(`[data-line-number="${pendingLine}"]`);
				if (cardEl) {
					// Card is present — consume the entry, scroll it into view, then flash it.
					pendingNewTaskLine.delete(hostFile.path);
					cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
					cardEl.addClass('lifeui-task-new');
					setTimeout(() => cardEl.removeClass('lifeui-task-new'), 2400);
				}
				// If not present, leave the entry so the next re-render picks it up.
			}, 100);
		}

		if (scrollToLane) {
			requestAnimationFrame(() => {
				const target = view.querySelector<HTMLElement>(`[data-lane="${scrollToLane}"]`);
				target?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
			});
		}
	} catch (e) {
		loading.remove();
		if (!view.isConnected) return;
		const errorEl = view.createDiv({ cls: 'lifeui-board-error' });
		errorEl.textContent = `Could not render task board: ${String(e)}`;
	}
}

const TASK_LINE_RE = /^(\s*)- \[([^\]]*)\](.*)$/;

/**
 * Parse TaskCards purely from raw body lines — no metadataCache dependency.
 * This is used by renderWithTasksData so stale cache state never causes missed renders.
 */
function buildTaskCardsFromBody(
	lines: string[],
	format: import('../tasks/task-utils').TaskDateFormat,
): TaskCard[] {
	type RawItem = { lineNumber: number; indent: number; symbol: string };
	const items: RawItem[] = [];
	for (let i = 0; i < lines.length; i++) {
		const m = TASK_LINE_RE.exec(lines[i]!);
		if (!m) continue;
		items.push({ lineNumber: i, indent: m[1]!.length, symbol: m[2]! });
	}

	const topLevel: TaskCard[] = [];
	for (let i = 0; i < items.length; i++) {
		const item = items[i]!;
		// Find parent: nearest preceding item with strictly less indent
		let parentIndent = -1;
		for (let j = i - 1; j >= 0; j--) {
			if (items[j]!.indent < item.indent) { parentIndent = items[j]!.indent; break; }
		}
		if (parentIndent >= 0) continue; // is a subtask — skip, collected below

		const line = lines[item.lineNumber]!;
		const subtasks: TaskCard[] = [];
		for (let j = i + 1; j < items.length; j++) {
			const sub = items[j]!;
			if (sub.indent <= item.indent) break; // back to same/higher level
			if (sub.indent > item.indent) {
				const subLine = lines[sub.lineNumber]!;
				subtasks.push({
					lineNumber: sub.lineNumber,
					line: subLine,
					symbol: sub.symbol,
					lane: 'unprocessed',
					parsed: parseTaskLine(subLine, format),
					subtasks: [],
				});
			}
		}

		topLevel.push({
			lineNumber: item.lineNumber,
			line,
			symbol: item.symbol,
			lane: 'unprocessed',
			parsed: parseTaskLine(line, format),
			subtasks,
		});
	}
	return topLevel;
}

function sortTaskCards(cards: TaskCard[]): TaskCard[] {
	return [...cards].sort((a, b) => {
		const da = a.parsed.createdDate ? Date.parse(a.parsed.createdDate) : NaN;
		const db = b.parsed.createdDate ? Date.parse(b.parsed.createdDate) : NaN;
		const aHasDate = !isNaN(da);
		const bHasDate = !isNaN(db);
		if (!aHasDate && bHasDate) return -1;
		if (aHasDate && !bHasDate) return 1;
		if (aHasDate && bHasDate && da !== db) return da - db;
		return a.lineNumber - b.lineNumber;
	});
}

function createTaskLane(
	plugin: LifeUIPlugin,
	board: HTMLElement,
	lane: LaneStatus,
	cards: TaskCard[],
	hostFile: TFile,
	tasksData: TasksPluginData | null,
	format: import('../tasks/task-utils').TaskDateFormat,
	knownIds?: Set<string>,
): HTMLElement {
	const laneEl = board.createDiv({ cls: `lifeui-board-lane lifeui-lane-${lane}` });
	laneEl.setAttribute('role', 'list');
	laneEl.dataset['lane'] = lane;

	const header = laneEl.createDiv({ cls: 'lifeui-board-lane-header' });
	header.createSpan({ cls: 'lifeui-lane-label', text: lane });

	if (lane === 'unprocessed') {
		// eslint-disable-next-line obsidianmd/ui/sentence-case -- "New Task" matches the command palette label
		const btn = header.createEl('button', { text: 'New Task', cls: 'lifeui-lane-new-btn' });
		btn.addEventListener('click', () => void openNewTaskWizard(plugin, hostFile));
	}

	const badge = header.createSpan({ cls: 'lifeui-lane-badge', text: `${cards.length}` });
	badge.setAttribute('aria-label', `${cards.length} tasks in ${lane}`);

	const cardList = laneEl.createDiv({ cls: 'lifeui-board-card-list' });

	if (cards.length === 0) {
		const placeholder = cardList.createDiv({ cls: 'lifeui-board-empty-lane' });
		placeholder.textContent = 'Drag cards here';
	} else {
		for (const card of cards) {
			const cardEl = buildTaskCard(plugin, card, hostFile, tasksData, format, knownIds);
			cardList.appendChild(cardEl);
		}
	}

	return laneEl;
}

function buildTaskCard(
	plugin: LifeUIPlugin,
	card: TaskCard,
	hostFile: TFile,
	tasksData: TasksPluginData | null,
	format: import('../tasks/task-utils').TaskDateFormat,
	knownIds?: Set<string>,
): HTMLElement {
	const cardEl = document.createElement('div');
	cardEl.className = 'lifeui-board-card lifeui-task-card';
	cardEl.setAttribute('role', 'listitem');
	cardEl.dataset['lineNumber'] = `${card.lineNumber}`;

	const header = cardEl.createDiv({ cls: 'lifeui-task-card-header' });

	const handle = header.createDiv({ cls: 'lifeui-drag-handle' });
	handle.setAttribute('aria-label', 'Drag to move');
	handle.textContent = '⠿';

	const checkbox = header.createSpan({ cls: `lifeui-task-checkbox lifeui-task-symbol-${card.lane}` });
	checkbox.setAttribute('role', 'checkbox');
	checkbox.setAttribute('tabindex', '0');
	checkbox.setAttribute('aria-label', `${card.lane} task`);
	checkbox.dataset['taskSymbol'] = card.symbol;
	checkbox.dataset['taskStatusType'] = laneToStatusType(card.lane);
	checkbox.dataset['taskStatusName'] = card.lane;
	if (tasksData) checkbox.addClass('task-list-item-checkbox');
	if (tasksData && (card.lane === 'completed' || card.lane === 'discarded')) checkbox.addClass('is-checked');

	header.createDiv({
		cls: `lifeui-task-card-description${card.lane === 'discarded' ? ' lifeui-task-discarded' : ''}`,
		text: card.parsed.description || '(empty task)',
	});

	const issues = getTaskIssues(card, format, knownIds);
	if (issues.length > 0) {
		const warning = header.createDiv({ cls: 'lifeui-task-card-warning' });
		warning.title = issues.join(' · ');
	}

	const editBtn = header.createDiv({ cls: 'lifeui-task-card-edit' });
	editBtn.setAttribute('aria-label', 'Edit task');
	editBtn.title = 'Edit task';
	editBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		void openTaskEditModal(plugin, hostFile, card.lineNumber);
	});

	header.addEventListener('click', (e) => {
		const target = e.target as HTMLElement;
		if (target.classList.contains('lifeui-task-checkbox') || target.closest('.lifeui-task-checkbox')) return;
		if (target.classList.contains('lifeui-task-card-edit') || target.closest('.lifeui-task-card-edit')) return;
		cardEl.classList.toggle('lifeui-task-card-expanded');
	});

	checkbox.addEventListener('click', (e) => {
		e.stopPropagation();
		void cycleTaskLane(plugin, hostFile, card.lineNumber, card.symbol, tasksData);
	});
	checkbox.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			void cycleTaskLane(plugin, hostFile, card.lineNumber, card.symbol, tasksData);
		}
	});

	const contextTags = getContextTags(card.parsed.tags);
	const estimateMinutes = getEstimateMinutes(card.parsed.tags);
	const difficultyLevel = getDifficultyLevel(card.parsed.tags);

	// Visible metadata: Context, Estimated time, Priority, Difficulty, Due date.
	const hasVisibleMeta = contextTags.length > 0 || estimateMinutes || card.parsed.priority || difficultyLevel || card.parsed.dueDate;
	if (hasVisibleMeta) {
		const visibleMeta = cardEl.createDiv({ cls: 'lifeui-task-card-visible-meta' });

		if (contextTags.length > 0) {
			const tagsRow = visibleMeta.createDiv({ cls: 'lifeui-task-card-tags' });
			for (const tag of contextTags) {
				tagsRow.createSpan({ cls: 'lifeui-task-card-tag', text: tag });
			}
		}

		if (estimateMinutes) {
			const row = visibleMeta.createDiv({ cls: 'lifeui-task-card-estimate' });
			row.createSpan({ cls: 'lifeui-task-card-estimate-label', text: 'Estimated time' });
			const valueEl = row.createSpan({ cls: 'lifeui-task-card-estimate-value' });
			valueEl.appendText(formatEstimateLabel(estimateMinutes));
		}

		if (card.parsed.priority) {
			const row = visibleMeta.createDiv({ cls: 'lifeui-task-card-priority' });
			row.createSpan({ cls: 'lifeui-task-card-priority-label', text: 'Priority' });
			const valueEl = row.createSpan({ cls: 'lifeui-task-card-priority-value' });
			valueEl.appendText(card.parsed.priority);
		}

		if (difficultyLevel) {
			const row = visibleMeta.createDiv({ cls: 'lifeui-task-card-difficulty' });
			row.createSpan({ cls: 'lifeui-task-card-difficulty-label', text: 'Difficulty' });
			const valueEl = row.createSpan({ cls: 'lifeui-task-card-difficulty-value' });
			const count = parseInt(difficultyLevel, 10);
			if (!isNaN(count)) {
				for (let i = 0; i < count; i++) {
					valueEl.createSpan({ cls: 'lifeui-difficulty-icon' });
				}
			} else {
				valueEl.appendText(DIFFICULTY_LABELS[difficultyLevel]!);
			}
		}

		if (card.parsed.dueDate) {
			const row = visibleMeta.createDiv({ cls: 'lifeui-task-card-date' });
			row.createSpan({ cls: 'lifeui-task-card-date-label', text: TASK_DATE_LABELS.dueDate });
			const valueEl = row.createSpan({ cls: 'lifeui-task-card-date-value' });
			if (format === 'emoji') {
				valueEl.createSpan({ cls: 'lifeui-task-card-date-icon', text: TASK_DATE_EMOJIS.dueDate });
			}
			valueEl.appendText(card.parsed.dueDate);
		}
	}

	// Expanded metadata container: dates, id, dependsOn, subtasks.
	const meta = cardEl.createDiv({ cls: 'lifeui-task-card-meta' });

	const dateFields: DateField[] = ['scheduledDate', 'startDate', 'createdDate', 'doneDate', 'cancelledDate'];
	for (const key of dateFields) {
		const value = card.parsed[key];
		if (typeof value !== 'string') continue;
		const row = meta.createDiv({ cls: 'lifeui-task-card-date' });
		row.createSpan({ cls: 'lifeui-task-card-date-label', text: TASK_DATE_LABELS[key] });
		const valueEl = row.createSpan({ cls: 'lifeui-task-card-date-value' });
		if (format === 'emoji') {
			valueEl.createSpan({ cls: 'lifeui-task-card-date-icon', text: TASK_DATE_EMOJIS[key] });
		}
		valueEl.appendText(value);
	}

	if (card.parsed.id) {
		const row = meta.createDiv({ cls: 'lifeui-task-card-id' });
		row.createSpan({ cls: 'lifeui-task-card-id-label', text: TASK_REF_LABELS.id });
		const valueEl = row.createSpan({ cls: 'lifeui-task-card-id-value' });
		if (format === 'emoji') {
			valueEl.createSpan({ cls: 'lifeui-task-card-id-icon', text: TASK_REF_EMOJIS.id });
		}
		valueEl.appendText(card.parsed.id);
	}

	if (card.parsed.dependsOn.length > 0) {
		const row = meta.createDiv({ cls: 'lifeui-task-card-depends' });
		row.createSpan({ cls: 'lifeui-task-card-depends-label', text: TASK_REF_LABELS.dependsOn });
		const valueEl = row.createSpan({ cls: 'lifeui-task-card-depends-value' });
		if (format === 'emoji') {
			valueEl.createSpan({ cls: 'lifeui-task-card-depends-icon', text: TASK_REF_EMOJIS.dependsOn });
		}
		valueEl.appendText(card.parsed.dependsOn.join(', '));
	}

	if (card.subtasks.length > 0) {
		const subList = meta.createDiv({ cls: 'lifeui-task-card-subtasks' });
		for (const sub of card.subtasks) {
			const subRow = subList.createDiv({ cls: 'lifeui-task-card-subtask' });
			const subBox = subRow.createSpan({ cls: `lifeui-task-checkbox lifeui-task-symbol-${sub.lane} lifeui-task-subtask-checkbox` });
			subBox.setAttribute('role', 'checkbox');
			subBox.setAttribute('tabindex', '0');
			subBox.dataset['taskSymbol'] = sub.symbol;
			subBox.dataset['taskStatusType'] = laneToStatusType(sub.lane);
			subBox.dataset['taskStatusName'] = sub.lane;
			if (tasksData) subBox.addClass('task-list-item-checkbox');
			if (tasksData && (sub.lane === 'completed' || sub.lane === 'discarded')) subBox.addClass('is-checked');
			subRow.createSpan({ cls: 'lifeui-task-card-subtask-label', text: sub.parsed.description || '(empty)' });
			subRow.createSpan({ cls: 'lifeui-task-card-subtask-status', text: sub.lane });

			subBox.addEventListener('click', (e) => {
				e.stopPropagation();
				void cycleTaskLane(plugin, hostFile, sub.lineNumber, sub.symbol, tasksData);
			});
			subBox.addEventListener('keydown', (e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					void cycleTaskLane(plugin, hostFile, sub.lineNumber, sub.symbol, tasksData);
				}
			});
		}
	}

	return cardEl;
}

function laneToStatusType(lane: LaneStatus): string {
	switch (lane) {
		case 'prepared': return 'TODO';
		case 'activated': return 'IN_PROGRESS';
		case 'completed': return 'DONE';
		case 'discarded': return 'CANCELLED';
		default: return 'ON_HOLD';
	}
}

function getTaskIssues(card: TaskCard, format: import('../tasks/task-utils').TaskDateFormat, knownIds?: Set<string>): string[] {
	const issues: string[] = [];
	if (!isProcessed(card.line, format)) {
		const missing: string[] = [];
		if (!DATE_TOKEN_REGEX[format].due.test(card.line)) missing.push('due date');
		if (!/#1_When\/Effort\/\d/.test(card.line)) missing.push('effort');
		if (!/#1_When\/Estimate\/\d+/.test(card.line)) missing.push('estimate');
		if (!/#[234]_/.test(card.line)) missing.push('context');
		if (missing.length > 0) issues.push(`Missing: ${missing.join(', ')}`);
	}
	if (knownIds && card.parsed.dependsOn.length > 0) {
		const broken = card.parsed.dependsOn.filter((id) => !knownIds.has(id));
		if (broken.length > 0) issues.push('Broken dependency');
	}
	return issues;
}

async function cycleTaskLane(
	plugin: LifeUIPlugin,
	hostFile: TFile,
	lineNumber: number,
	expectedSymbol: string,
	tasksData: TasksPluginData | null,
): Promise<void> {
	const currentLane = symbolToLane(expectedSymbol, plugin, tasksData);
	const newLane = nextLane(currentLane);
	const newSymbol = laneToSymbol(newLane, plugin, tasksData);
	await writeTaskLane(plugin, hostFile, lineNumber, expectedSymbol, newSymbol, newLane, tasksData);
}

async function writeTaskLane(
	plugin: LifeUIPlugin,
	hostFile: TFile,
	lineNumber: number,
	expectedSymbol: string,
	newSymbol: string,
	newLane: LaneStatus,
	tasksData: TasksPluginData | null,
): Promise<void> {
	const format = getTaskDateFormat(plugin, tasksData);
	try {
		const body = await plugin.app.vault.read(hostFile);
		const lines = body.split('\n');
		if (lines[lineNumber] === undefined) {
			new Notice('Task was modified — please try again.');
			return;
		}

		const staleLine = lines[lineNumber];
		const checkboxMatch = staleLine.match(/^\s*- \[([^\]]*)\]/);
		const currentSymbol = checkboxMatch?.[1] ?? '';
		if (currentSymbol !== expectedSymbol) {
			new Notice('Task was modified — please try again.');
			return;
		}

		let newLine = staleLine.replace(/^((?:\s*)- \[)[^\]]*(\])/, `$1${newSymbol}$2`);
		newLine = applyDateWriteRules(newLine, newLane, format);
		lines[lineNumber] = newLine;

		await plugin.app.vault.modify(hostFile, lines.join('\n'));
	} catch (e) {
		new Notice(`Could not update task: ${String(e)}`);
	}
}

function applyDateWriteRules(
	line: string,
	newLane: LaneStatus,
	format: import('../tasks/task-utils').TaskDateFormat,
): string {
	const today = window.moment().format('YYYY-MM-DD');
	let updated = line;

	if (newLane === 'activated') {
		if (!DATE_TOKEN_REGEX[format].start.test(updated)) {
			updated = `${updated} ${formatDateToken('start', today, format)}`;
		}
	}
	if (newLane === 'completed') {
		updated = removeDateToken(updated, 'cancelled', format);
		if (!DATE_TOKEN_REGEX[format].done.test(updated)) {
			updated = `${updated} ${formatDateToken('done', today, format)}`;
		}
	}
	if (newLane === 'discarded') {
		updated = removeDateToken(updated, 'done', format);
		if (!DATE_TOKEN_REGEX[format].cancelled.test(updated)) {
			updated = `${updated} ${formatDateToken('cancelled', today, format)}`;
		}
	}
	if (newLane !== 'activated' && newLane !== 'completed' && newLane !== 'discarded') {
		updated = removeDateToken(updated, 'done', format);
		updated = removeDateToken(updated, 'cancelled', format);
	}

	// Normalise internal whitespace but preserve the leading indent so indented
	// subtasks are not promoted to top-level tasks when written back.
	const leadingWhitespace = updated.match(/^(\s*)/)?.[1] ?? '';
	return leadingWhitespace + updated.trimStart().replace(/\s+/g, ' ').trimEnd();
}

function removeDateToken(line: string, field: 'done' | 'cancelled' | 'start', format: import('../tasks/task-utils').TaskDateFormat): string {
	const indent = line.match(/^(\s*)/)?.[1] ?? '';
	return indent + line.replace(DATE_TOKEN_REGEX[format][field], '').trimStart().trimEnd();
}

function renderTaskEmptyBoard(plugin: LifeUIPlugin, el: HTMLElement, hostFile: TFile): void {
	const empty = el.createDiv({ cls: 'lifeui-board-empty-board' });
	empty.createDiv({ cls: 'lifeui-empty-icon', text: '✅' });
	empty.createDiv({ cls: 'lifeui-empty-label', text: 'No tasks found.' });
	empty.createDiv({ cls: 'lifeui-empty-hint', text: 'Add a task like "- [ ] My task" to get started.' });
	// eslint-disable-next-line obsidianmd/ui/sentence-case -- "New Task" matches the command palette label
	const button = empty.createEl('button', { text: 'New Task', cls: 'mod-cta' });
	button.addEventListener('click', () => void openNewTaskWizard(plugin, hostFile));
}

function createStatusLane(
	plugin: LifeUIPlugin,
	board: HTMLElement,
	lane: LaneStatus,
	cards: ChildNoteRef[],
	childType: string,
	hostFile: TFile,
): HTMLElement {
	const laneEl = board.createDiv({ cls: `lifeui-board-lane lifeui-lane-${lane}` });
	laneEl.setAttribute('role', 'list');
	laneEl.dataset['lane'] = lane;

	const header = laneEl.createDiv({ cls: 'lifeui-board-lane-header' });
	header.createSpan({ cls: 'lifeui-lane-label', text: lane });

	if (lane === 'unprocessed') {
		const label = childType === 'objective' ? 'New Objective'
			: childType === 'key-result' ? 'New Key Result'
			: 'New Project';
		const btn = header.createEl('button', { text: label, cls: 'lifeui-lane-new-btn' });
		btn.addEventListener('click', () => {
			if (childType === 'objective') createObjectiveCommand(plugin, hostFile);
			else if (childType === 'key-result') createKeyResultCommand(plugin, hostFile);
			else createProjectCommand(plugin, hostFile);
		});
	}

	const badge = header.createSpan({ cls: 'lifeui-lane-badge', text: `${cards.length}` });
	badge.setAttribute('aria-label', `${cards.length} ${childType} notes in ${lane}`);

	const cardList = laneEl.createDiv({ cls: 'lifeui-board-card-list' });

	if (cards.length === 0) {
		const placeholder = cardList.createDiv({ cls: 'lifeui-board-empty-lane' });
		placeholder.textContent = 'Drag cards here';
	} else {
		for (const card of cards) {
			const cardEl = buildCard(plugin, card, childType, hostFile);
			cardList.appendChild(cardEl);
		}
	}

	return laneEl;
}

function setupStatusDrop(plugin: Plugin, laneEl: HTMLElement, _lane: LaneStatus, _hostFile: TFile): void {
	const cardList = laneEl.querySelector('.lifeui-board-card-list') as HTMLElement;
	if (!cardList) return;

	const scrollContainer = laneEl.closest<HTMLElement>('.lifeui-board-pipeline, .lifeui-board-outcomes') ?? undefined;
	const isMobile = document.body.classList.contains('is-mobile');

	let edgeScrollRaf = 0;

	function startEdgeScroll(clientX: number): void {
		if (!scrollContainer) return;
		const rect = scrollContainer.getBoundingClientRect();
		const zone = 60;
		const speed = 10;
		let delta = 0;
		if (clientX < rect.left + zone) {
			delta = -speed * (1 - (clientX - rect.left) / zone);
		} else if (clientX > rect.right - zone) {
			delta = speed * (1 - (rect.right - clientX) / zone);
		}
		if (delta !== 0) scrollContainer.scrollLeft += delta;
		edgeScrollRaf = requestAnimationFrame(() => startEdgeScroll(clientX));
	}

	function stopEdgeScroll(): void {
		cancelAnimationFrame(edgeScrollRaf);
		edgeScrollRaf = 0;
	}

	let lastClientX = 0;
	const onPointerMove = (e: PointerEvent) => {
		lastClientX = e.clientX;
		stopEdgeScroll();
		startEdgeScroll(lastClientX);
	};

	Sortable.create(cardList, {
		group: 'status-board',
		animation: 200,
		handle: '.lifeui-drag-handle',
		ghostClass: 'lifeui-sortable-ghost',
		dragClass: 'lifeui-sortable-drag',
		forceFallback: isMobile,
		onStart: () => {
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': 'none' });
			document.addEventListener('pointermove', onPointerMove);
		},
		onEnd: async (evt) => {
			stopEdgeScroll();
			document.removeEventListener('pointermove', onPointerMove);
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': '' });
			// onEnd fires on the SOURCE list — skip if dropped back in the same lane
			if (evt.from === evt.to) return;

			const cardEl: HTMLElement = evt.item;
			const notePath = cardEl.dataset['notePath'] ?? '';
			if (!notePath) return;

			// Read the destination lane from the target list's parent element
			const destLane = evt.to.closest<HTMLElement>('[data-lane]')?.dataset['lane'] ?? '';
			if (!STATUS_LANES.includes(destLane as LaneStatus)) return;
			const targetLane = destLane as LaneStatus;

			const noteFile = plugin.app.vault.getAbstractFileByPath(notePath);
			if (!noteFile || !(noteFile instanceof TFile)) return;

			// Store target lane so re-render can scroll it into view
			let boardRoot = laneEl.parentElement;
			while (boardRoot && !boardRoot.classList.contains('lifeui-status-view')) {
				boardRoot = boardRoot.parentElement;
			}
			if (boardRoot?.parentElement) boardRoot.parentElement.dataset['scrollToLane'] = targetLane;

			try {
				await plugin.app.fileManager.processFrontMatter(noteFile, (fm: Record<string, unknown>) => {
					fm['status'] = targetLane;

					if (targetLane === 'completed') {
						fm['done'] = window.moment().format('YYYY-MM-DD');
						fm['cancelled'] = '';
					} else if (targetLane === 'discarded') {
						fm['cancelled'] = window.moment().format('YYYY-MM-DD');
						fm['done'] = '';
					} else {
						fm['done'] = '';
						fm['cancelled'] = '';
					}
				});
			} catch (e) {
				renderError(laneEl, `lifeui-board: could not save change — ${String(e)}. Card has been returned to its original position.`);
				evt.from.insertBefore(cardEl, evt.from.children[evt.oldIndex ?? 0] ?? null);
			}
		},
	});
}

function setupTaskDrop(plugin: LifeUIPlugin, laneEl: HTMLElement, _lane: LaneStatus, hostFile: TFile, tasksData: TasksPluginData | null): void {
	const cardList = laneEl.querySelector('.lifeui-board-card-list') as HTMLElement;
	if (!cardList) return;

	const scrollContainer = laneEl.closest<HTMLElement>('.lifeui-board-pipeline, .lifeui-board-outcomes') ?? undefined;
	const isMobile = document.body.classList.contains('is-mobile');

	let edgeScrollRaf = 0;

	function startEdgeScroll(clientX: number): void {
		if (!scrollContainer) return;
		const rect = scrollContainer.getBoundingClientRect();
		const zone = 60;
		const speed = 10;
		let delta = 0;
		if (clientX < rect.left + zone) {
			delta = -speed * (1 - (clientX - rect.left) / zone);
		} else if (clientX > rect.right - zone) {
			delta = speed * (1 - (rect.right - clientX) / zone);
		}
		if (delta !== 0) scrollContainer.scrollLeft += delta;
		edgeScrollRaf = requestAnimationFrame(() => startEdgeScroll(clientX));
	}

	function stopEdgeScroll(): void {
		cancelAnimationFrame(edgeScrollRaf);
		edgeScrollRaf = 0;
	}

	let lastClientX = 0;
	const onPointerMove = (e: PointerEvent) => {
		lastClientX = e.clientX;
		stopEdgeScroll();
		startEdgeScroll(lastClientX);
	};

	Sortable.create(cardList, {
		group: 'task-board',
		animation: 200,
		handle: '.lifeui-drag-handle',
		ghostClass: 'lifeui-sortable-ghost',
		dragClass: 'lifeui-sortable-drag',
		forceFallback: isMobile,
		onStart: () => {
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': 'none' });
			document.addEventListener('pointermove', onPointerMove);
		},
		onEnd: async (evt) => {
			stopEdgeScroll();
			document.removeEventListener('pointermove', onPointerMove);
			if (scrollContainer) scrollContainer.setCssProps({ 'scroll-snap-type': '' });
			if (evt.from === evt.to) return;

			const cardEl: HTMLElement = evt.item;
			const lineNumberStr = cardEl.dataset['lineNumber'] ?? '';
			const lineNumber = parseInt(lineNumberStr, 10);
			if (isNaN(lineNumber)) return;

			const destLaneStr = evt.to.closest<HTMLElement>('[data-lane]')?.dataset['lane'] ?? '';
			if (!STATUS_LANES.includes(destLaneStr as LaneStatus)) return;
			const destLane = destLaneStr as LaneStatus;

			// Store the current symbol from the card's checkbox element for the stale-line guard.
			const checkboxEl = cardEl.querySelector<HTMLElement>('.lifeui-task-checkbox');
			const currentSymbol = checkboxEl?.dataset['taskSymbol'] ?? '';

			// Store target lane so re-render scrolls to it.
			let boardRoot = laneEl.parentElement;
			while (boardRoot && !boardRoot.classList.contains('lifeui-status-view')) {
				boardRoot = boardRoot.parentElement;
			}
			if (boardRoot?.parentElement) boardRoot.parentElement.dataset['scrollToLane'] = destLane;

			try {
				const newSymbol = laneToSymbol(destLane, plugin, tasksData);
				await writeTaskLane(plugin, hostFile, lineNumber, currentSymbol, newSymbol, destLane, tasksData);
			} catch (e) {
				new Notice(`Could not move task: ${String(e)}`);
				evt.from.insertBefore(cardEl, evt.from.children[evt.oldIndex ?? 0] ?? null);
			}
		},
	});
}

// ─── Card builders ────────────────────────────────────────────────────────────

function buildObjectiveCard(plugin: Plugin, obj: ChildNoteRef, hostFile: TFile): HTMLElement {
	const fm = obj.frontmatter;
	const card = createCardShell(obj);

	appendField(card, getDisplayName(obj), 'lifeui-card-title');

	// Status pill on its own row directly below the title
	const status = fmStr(fm['status']).trim().toLowerCase();
	if (status) {
		card.createDiv({ cls: `lifeui-card-status-row` })
			.createSpan({ cls: `lifeui-card-status-pill lifeui-status-${status}`, text: status });
	}

	const reason = fmStr(fm['reason']).trim();
	if (reason) appendField(card, reason, 'lifeui-card-field lifeui-card-reason');

	appendTimespanFields(card, fm);

	// Mini KR progress bar (always shown on Goals board Objective cards, even 0/0)
	appendMiniKrBar(plugin, card, obj.file);

	// KR children list
	appendKrChildrenList(plugin, card, obj.file);

	setupCardClick(plugin, card, obj.file, hostFile);
	return card;
}

function buildCard(plugin: Plugin, ref: ChildNoteRef, childType: string, hostFile: TFile): HTMLElement {
	const fm = ref.frontmatter;
	const card = createCardShell(ref);

	appendField(card, getDisplayName(ref), 'lifeui-card-title');

	switch (childType) {
		case 'objective': {
			const reason = fmStr(fm['reason']).trim();
			if (reason) appendField(card, reason, 'lifeui-card-field lifeui-card-reason');
			appendTimespanFields(card, fm);
			appendMiniKrBar(plugin, card, ref.file);
			appendKrChildrenList(plugin, card, ref.file);
			break;
		}
		case 'key-result': {
			appendTimespanFields(card, fm);
			appendMiniKrProgressBar(plugin, card, ref.file, fm);
			appendProjectChildrenList(plugin, card, ref.file);
			break;
		}
		case 'project': {
			const subtitle = fmStr(fm['subtitle']).trim();
			if (subtitle) appendField(card, subtitle, 'lifeui-card-field lifeui-card-subtitle');
			appendTimespanFields(card, fm);
			appendMiniTaskBar(plugin, card, ref.file);
			break;
		}
	}

	setupCardClick(plugin, card, ref.file, hostFile);
	return card;
}

// ─── Card helpers ─────────────────────────────────────────────────────────────

function createCardShell(ref: ChildNoteRef): HTMLElement {
	const card = document.createElement('div');
	card.className = 'lifeui-board-card';
	card.setAttribute('role', 'listitem');
	card.dataset['notePath'] = ref.file.path;

	const header = card.createDiv({ cls: 'lifeui-card-header' });
	const handle = header.createDiv({ cls: 'lifeui-drag-handle' });
	handle.setAttribute('aria-label', 'Drag to move');
	handle.textContent = '⠿';
	header.createDiv({ cls: 'lifeui-card-title lifeui-card-title-slot' });

	return card;
}

function appendField(parent: HTMLElement, text: string, cls: string): void {
	if (cls.includes('lifeui-card-title')) {
		const slot = parent.querySelector<HTMLElement>('.lifeui-card-title-slot');
		if (slot) { slot.textContent = text; return; }
	}
	const el = parent.createDiv({ cls });
	el.textContent = text;
}

function appendTimespanFields(card: HTMLElement, fm: Record<string, unknown>): void {
	const fields: Array<[string, string]> = [
		['timespan', 'Timespan'],
		['due', 'Due'],
		['scheduled', 'Sched'],
		['start', 'Start'],
	];
	for (const [key, label] of fields) {
		const val = fmStr(fm[key]).trim();
		if (!val) continue;
		const row = card.createDiv({ cls: 'lifeui-card-field lifeui-card-date-field' });
		row.createSpan({ cls: 'lifeui-card-field-label', text: label });
		row.createSpan({ cls: 'lifeui-card-field-value', text: val });
	}
}

function appendMiniKrBar(plugin: Plugin, card: HTMLElement, objFile: TFile): void {
	const krs = resolveChildNotes(plugin, objFile, 'key-result');
	const total = krs.length;
	const completed = krs.filter(k => fmStr(k.frontmatter['status']).toLowerCase() === 'completed').length;
	const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

	const bar = card.createEl('progress', { cls: 'lifeui-card-mini-bar' });
	bar.value = pct;
	bar.max = 100;
	bar.setAttribute('aria-label', `KR progress: ${pct}%`);

	const barRow = card.createDiv({ cls: 'lifeui-card-mini-bar-row' });
	barRow.createSpan({ cls: 'lifeui-mini-pct', text: `${pct}%` });
	barRow.createSpan({ cls: 'lifeui-mini-fraction', text: `${completed} / ${total}` });
}

function appendKrChildrenList(plugin: Plugin, card: HTMLElement, objFile: TFile): void {
	const krs = resolveChildNotes(plugin, objFile, 'key-result');
	if (krs.length === 0) return;

	const list = card.createDiv({ cls: 'lifeui-card-children-list' });
	list.createDiv({ cls: 'lifeui-card-children-heading', text: 'Key Results' });
	for (const kr of krs) {
		appendChildLink(plugin, list, kr);
	}
}

function appendMiniKrProgressBar(plugin: Plugin, card: HTMLElement, krFile: TFile, fm: Record<string, unknown>): void {
	const tracking = fmStr(fm['tracking']).toLowerCase();
	let pct = 0;
	let centerLabel = '';
	let fraction = '';

	if (tracking === 'manual') {
		const target = Number(fm['target'] ?? 0);
		const progress = Number(fm['progress'] ?? 0);
		const dir = fmStr(fm['direction'] || 'up').toLowerCase();
		if (target > 0) {
			if (dir === 'down') {
				pct = Math.round(Math.max(0, Math.min(100, ((target - progress) / target) * 100)));
				centerLabel = 'Down';
			} else {
				pct = Math.round(Math.max(0, Math.min(100, (progress / target) * 100)));
				centerLabel = 'Up';
			}
			fraction = `${progress} / ${target}`;
		}
	} else if (tracking === 'auto') {
		let done = 0;
		let total = 0;
		const cache = plugin.app.metadataCache.getFileCache(krFile);
		const listItems = cache?.listItems ?? [];
		for (const item of listItems) {
			if (item.task !== undefined) {
				total++;
				if (item.task === 'x' || item.task === 'X') done++;
			}
		}
		// Also count linked projects
		const projects = resolveChildNotes(plugin, krFile, 'project');
		for (const p of projects) {
			const pc = plugin.app.metadataCache.getFileCache(p.file);
			for (const item of pc?.listItems ?? []) {
				if (item.task !== undefined) {
					total++;
					if (item.task === 'x' || item.task === 'X') done++;
				}
			}
		}
		pct = total > 0 ? Math.round((done / total) * 100) : 0;
		centerLabel = 'Tasks';
		fraction = `${done} / ${total}`;
	} else {
		return; // no mini-bar for missing/invalid tracking
	}

	if (!fraction) return;

	const bar = card.createEl('progress', { cls: 'lifeui-card-mini-bar' });
	bar.value = pct;
	bar.max = 100;
	bar.setAttribute('aria-label', `Progress: ${pct}%`);

	const barRow = card.createDiv({ cls: 'lifeui-card-mini-bar-row' });
	barRow.createSpan({ cls: 'lifeui-mini-pct', text: `${pct}%` });

	if (tracking === 'manual' && (centerLabel === 'Up' || centerLabel === 'Down')) {
		const centerGroup = barRow.createDiv({ cls: 'lifeui-progress-center-group lifeui-mini-center-group' });
		const minusBtn = centerGroup.createEl('button', { cls: 'lifeui-progress-btn lifeui-mini-progress-btn', text: '−' });
		minusBtn.setAttribute('aria-label', 'Decrease progress');
		const plusBtn = centerGroup.createEl('button', { cls: 'lifeui-progress-btn lifeui-mini-progress-btn', text: '+' });
		plusBtn.setAttribute('aria-label', 'Increase progress');
		centerGroup.createSpan({ cls: 'lifeui-mini-center', text: centerLabel });

		plusBtn.addEventListener('click', (e: MouseEvent) => {
			e.stopPropagation();
			void adjustProgress(plugin, krFile, 1);
		});
		minusBtn.addEventListener('click', (e: MouseEvent) => {
			e.stopPropagation();
			void adjustProgress(plugin, krFile, -1);
		});
	} else {
		barRow.createSpan({ cls: 'lifeui-mini-center', text: centerLabel });
	}

	barRow.createSpan({ cls: 'lifeui-mini-fraction', text: fraction });
}

function appendProjectChildrenList(plugin: Plugin, card: HTMLElement, krFile: TFile): void {
	const projects = resolveChildNotes(plugin, krFile, 'project');
	if (projects.length === 0) return;

	const list = card.createDiv({ cls: 'lifeui-card-children-list' });
	list.createDiv({ cls: 'lifeui-card-children-heading', text: 'Projects' });
	for (const p of projects) {
		appendChildLink(plugin, list, p);
	}
}

function appendChildLink(plugin: Plugin, list: HTMLElement, ref: ChildNoteRef): void {
	const item = list.createDiv({ cls: 'lifeui-card-child-item' });
	item.createSpan({ cls: 'lifeui-card-child-bullet', text: '• ' });
	const link = item.createSpan({ cls: 'lifeui-card-child-link', text: getDisplayName(ref) });
	link.addEventListener('click', (e: MouseEvent) => {
		e.stopPropagation();
		const isCtrlCmd = e.ctrlKey || e.metaKey;
		void plugin.app.workspace.openLinkText(ref.file.basename, '', isCtrlCmd ? 'tab' : false);
	});
	const status = fmStr(ref.frontmatter['status']).trim().toLowerCase();
	if (status) {
		item.createSpan({ cls: `lifeui-card-status-pill lifeui-child-status-pill lifeui-status-${status}`, text: status });
	}
}

function appendMiniTaskBar(plugin: Plugin, card: HTMLElement, projectFile: TFile): void {
	const lifePlugin = plugin as LifeUIPlugin;
	const tasksInstalled = !!(plugin.app as AppWithInternalPlugins).plugins?.enabledPlugins?.has('obsidian-tasks-plugin');
	const completedSymbol = tasksInstalled
		? (lifePlugin.settings.taskCompletedTasksSymbol || lifePlugin.settings.taskSymbolCompleted || 'x')
		: (lifePlugin.settings.taskSymbolCompleted || 'x');

	const cache = plugin.app.metadataCache.getFileCache(projectFile);
	let done = 0;
	let total = 0;

	const listItems = cache?.listItems ?? [];
	for (const item of listItems) {
		if (item.task !== undefined) {
			total++;
			if (item.task === completedSymbol) done++;
		}
	}

	const pct = total > 0 ? Math.round((done / total) * 100) : 0;

	const bar = card.createEl('progress', { cls: 'lifeui-card-mini-bar' });
	bar.value = pct;
	bar.max = 100;
	bar.setAttribute('aria-label', `Task progress: ${pct}%`);

	const barRow = card.createDiv({ cls: 'lifeui-card-mini-bar-row' });
	barRow.createSpan({ cls: 'lifeui-mini-pct', text: `${pct}%` });
	barRow.createSpan({ cls: 'lifeui-mini-fraction', text: `${done} / ${total}` });
}

// ─── Click navigation ─────────────────────────────────────────────────────────

function setupCardClick(plugin: Plugin, card: HTMLElement, noteFile: TFile, _hostFile: TFile): void {
	card.addEventListener('click', (e: MouseEvent) => {
		const target = e.target as HTMLElement;
		if (target.classList.contains('lifeui-drag-handle')) return;

		const isCtrlCmd = e.ctrlKey || e.metaKey;
		void plugin.app.workspace.openLinkText(noteFile.basename, '', isCtrlCmd ? 'tab' : false);
	});
}

// ─── Empty / utility ──────────────────────────────────────────────────────────

function renderGoalsEmptyBoard(plugin: LifeUIPlugin, el: HTMLElement): void {
	const empty = el.createDiv({ cls: 'lifeui-board-empty-board' });
	empty.createDiv({ cls: 'lifeui-empty-icon', text: '📋' });
	empty.createDiv({ cls: 'lifeui-empty-label', text: "No Area notes found. Use the \"LifeUI: New Area\" command to create a new \"Area of Responsibility or Focus\" note." });
	// eslint-disable-next-line obsidianmd/ui/sentence-case
	const button = empty.createEl('button', { text: 'New Area', cls: 'mod-cta' });
	button.addEventListener('click', () => {
		createAreaCommand(plugin);
	});
}

function renderStatusEmptyBoard(plugin: LifeUIPlugin, el: HTMLElement, hostFile: TFile, childType: string): void {
	const empty = el.createDiv({ cls: 'lifeui-board-empty-board' });
	const childTypeLabel = childType === 'objective' ? 'Objectives'
		: childType === 'key-result' ? 'Key Results'
		: 'Projects';
	const commandLabel = childType === 'objective' ? 'Objective'
		: childType === 'key-result' ? 'Key Result'
		: 'Project';
	const parentTypeLabel = childType === 'objective' ? 'Area'
		: childType === 'key-result' ? 'Objective'
		: 'Key Result';
	empty.createDiv({ cls: 'lifeui-empty-icon', text: '📋' });
	empty.createDiv({ cls: 'lifeui-empty-label', text: `No ${childTypeLabel} notes related to this ${parentTypeLabel} found. Use the "LifeUI: New ${commandLabel}" command to create a new ${commandLabel} note and relate it to this ${parentTypeLabel}.` });

	const buttonLabel = childType === 'objective' ? 'Objective' : childType === 'key-result' ? 'Key Result' : 'Project';
	const button = empty.createEl('button', { text: `New ${buttonLabel}`, cls: 'mod-cta' });
	button.addEventListener('click', () => {
		if (childType === 'objective') {
			createObjectiveCommand(plugin, hostFile);
		} else if (childType === 'key-result') {
			createKeyResultCommand(plugin, hostFile);
		} else {
			createProjectCommand(plugin, hostFile);
		}
	});
}

function getAreaNotes(plugin: Plugin): ChildNoteRef[] {
	const results: ChildNoteRef[] = [];
	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const cache = plugin.app.metadataCache.getFileCache(f);
		const fm: Record<string, unknown> | undefined = cache?.frontmatter;
		if (!fm) continue;
		if (fmStr(fm['object']).toLowerCase() === 'area') {
			results.push({ file: f, frontmatter: fm });
		}
	}
	return results;
}

function getObjectiveNotes(plugin: Plugin): ChildNoteRef[] {
	const results: ChildNoteRef[] = [];
	for (const f of plugin.app.vault.getMarkdownFiles()) {
		const cache = plugin.app.metadataCache.getFileCache(f);
		const fm: Record<string, unknown> | undefined = cache?.frontmatter;
		if (!fm) continue;
		if (fmStr(fm['object']).toLowerCase() === 'objective') {
			results.push({ file: f, frontmatter: fm });
		}
	}
	return results;
}

function getDisplayName(ref: ChildNoteRef): string {
	const aliases = ref.frontmatter['aliases'];
	if (Array.isArray(aliases) && aliases.length > 0 && typeof aliases[0] === 'string' && aliases[0].trim()) {
		return aliases[0].trim();
	}
	return ref.file.basename;
}

function sortCardsByCreated(cards: ChildNoteRef[]): ChildNoteRef[] {
	return [...cards].sort((a, b) => {
		const da = parseCreated(a);
		const db = parseCreated(b);
		if (db !== da) return db - da; // newest first
		return a.file.basename.localeCompare(b.file.basename);
	});
}

function parseCreated(ref: ChildNoteRef): number {
	const created = fmStr(ref.frontmatter['created']).trim();
	if (created) {
		const ts = Date.parse(created);
		if (!isNaN(ts)) return ts;
	}
	return ref.file.stat.ctime;
}

