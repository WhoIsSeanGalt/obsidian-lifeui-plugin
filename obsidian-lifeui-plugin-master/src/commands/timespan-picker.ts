/**
 * Timespan cascading dropdown picker.
 *
 * Renders a granularity selector (None / Yearly / Quarterly / Monthly / Weekly)
 * followed by contextual sub-pickers that cascade from the chosen granularity.
 * The resolved ISO-8601 stored value is shown below the dropdowns in accent colour.
 *
 * Stored formats:
 *   Yearly:    YYYY
 *   Quarterly: YYYY-Q#
 *   Monthly:   YYYY-MM
 *   Weekly:    YYYY-W## (ISO week number, Monday-based)
 *
 * Week dropdown option labels render as "W# → YYYY-W##" (month-relative week
 * index → resolved ISO week number) per PRD §7 copy spec.
 */

/** Range of years shown in year dropdowns (relative to current year). */
const YEAR_BACK = 1;
const YEAR_FORWARD = 3;

const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June',
	'July', 'August', 'September', 'October', 'November', 'December',
];

type Granularity = 'none' | 'yearly' | 'quarterly' | 'monthly' | 'weekly';

interface TimespanState {
	granularity: Granularity;
	year: number;
	quarter: number; // 1–4
	month: number;   // 0–11 (JS month index)
	week: number;    // ISO week number
}

/**
 * Returns the ISO week number (1-based, Monday-based) for a given Date.
 * Uses the standard ISO 8601 algorithm.
 */
function isoWeekNumber(date: Date): number {
	const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
	const dayOfWeek = d.getUTCDay() === 0 ? 7 : d.getUTCDay(); // Mon=1 … Sun=7
	d.setUTCDate(d.getUTCDate() + 4 - dayOfWeek);
	const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
	return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * Returns the ISO week year for a given Date (can differ from calendar year in
 * edge weeks that belong to the adjacent year's week count).
 */
function isoWeekYear(date: Date): number {
	const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
	const dayOfWeek = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
	d.setUTCDate(d.getUTCDate() + 4 - dayOfWeek);
	return d.getUTCFullYear();
}

/**
 * Returns the ISO week number for the Nth Monday-anchored week within a
 * calendar month.  monthIndex is 0-based.  weekIndex is 1-based (1 = first
 * week that starts in this month).
 *
 * Returns null when weekIndex exceeds the number of Mondays in that month.
 */
function isoWeekForMonthWeek(year: number, monthIndex: number, weekIndex: number): number | null {
	// Find the first Monday on or after the 1st of the month
	const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
	const dow = firstOfMonth.getUTCDay() === 0 ? 7 : firstOfMonth.getUTCDay(); // Mon=1
	const daysUntilMonday = dow === 1 ? 0 : (8 - dow);
	const firstMonday = new Date(Date.UTC(year, monthIndex, 1 + daysUntilMonday));

	const monday = new Date(firstMonday);
	monday.setUTCDate(firstMonday.getUTCDate() + (weekIndex - 1) * 7);

	// Ensure the Monday still falls in the same calendar month
	if (monday.getUTCMonth() !== monthIndex) return null;

	return isoWeekNumber(monday);
}

/**
 * Returns the ISO week year for the Nth Monday-anchored week within a
 * calendar month (needed because edge-of-year weeks can belong to a different
 * ISO year).
 */
function isoWeekYearForMonthWeek(year: number, monthIndex: number, weekIndex: number): number {
	const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
	const dow = firstOfMonth.getUTCDay() === 0 ? 7 : firstOfMonth.getUTCDay();
	const daysUntilMonday = dow === 1 ? 0 : (8 - dow);
	const firstMonday = new Date(Date.UTC(year, monthIndex, 1 + daysUntilMonday));

	const monday = new Date(firstMonday);
	monday.setUTCDate(firstMonday.getUTCDate() + (weekIndex - 1) * 7);

	return isoWeekYear(monday);
}

/** Formats an ISO week string: YYYY-W## (zero-padded to 2 digits). */
function fmtIsoWeek(weekYear: number, week: number): string {
	return `${weekYear}-W${String(week).padStart(2, '0')}`;
}

function currentWeekSelection(date: Date): { year: number; month: number; week: number } {
	const monday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const dayOfWeek = monday.getUTCDay() === 0 ? 7 : monday.getUTCDay();
	monday.setUTCDate(monday.getUTCDate() - (dayOfWeek - 1));
	const year = monday.getUTCFullYear();
	const month = monday.getUTCMonth();
	const firstOfMonth = new Date(Date.UTC(year, month, 1));
	const firstDayOfWeek = firstOfMonth.getUTCDay() === 0 ? 7 : firstOfMonth.getUTCDay();
	const firstMondayDate = 1 + (firstDayOfWeek === 1 ? 0 : 8 - firstDayOfWeek);
	const week = Math.floor((monday.getUTCDate() - firstMondayDate) / 7) + 1;
	return { year, month, week };
}

/**
 * Derives the stored timespan string from state.  Returns '' when granularity
 * is 'none' or when the state does not yet represent a complete selection.
 */
function deriveTimespanValue(state: TimespanState): string {
	switch (state.granularity) {
		case 'none': return '';
		case 'yearly': return String(state.year);
		case 'quarterly': return `${state.year}-Q${state.quarter}`;
		case 'monthly': {
			const mm = String(state.month + 1).padStart(2, '0');
			return `${state.year}-${mm}`;
		}
		case 'weekly': {
			if (state.week === 0) return '';
			const weekYear = isoWeekYearForMonthWeek(state.year, state.month, state.week);
			const isoWeek = isoWeekForMonthWeek(state.year, state.month, state.week);
			if (isoWeek === null) return '';
			return fmtIsoWeek(weekYear, isoWeek);
		}
	}
}

/**
 * Parses an existing stored timespan value back into TimespanState so that
 * the picker reopens with the correct selections when revisiting the step.
 */
function parseTimespanValue(value: string, now: Date): TimespanState {
	const year = now.getFullYear();
	const month = now.getMonth();
	const quarter = Math.floor(month / 3) + 1;

	if (!value) {
		return { granularity: 'none', year, quarter, month, week: 1 };
	}

	// Yearly: YYYY
	if (/^\d{4}$/.test(value)) {
		return { granularity: 'yearly', year: parseInt(value, 10), quarter, month, week: 1 };
	}

	// Quarterly: YYYY-Q#
	const qMatch = value.match(/^(\d{4})-Q([1-4])$/);
	if (qMatch) {
		return { granularity: 'quarterly', year: parseInt(qMatch[1]!, 10), quarter: parseInt(qMatch[2]!, 10), month, week: 1 };
	}

	// Monthly: YYYY-MM
	const mMatch = value.match(/^(\d{4})-(\d{2})$/);
	if (mMatch) {
		return { granularity: 'monthly', year: parseInt(mMatch[1]!, 10), quarter, month: parseInt(mMatch[2]!, 10) - 1, week: 1 };
	}

	// Weekly: YYYY-W##
	// Attempt reverse-lookup: find which month-relative week index maps to this ISO week
	const wMatch = value.match(/^(\d{4})-W(\d{2})$/);
	if (wMatch) {
		const isoY = parseInt(wMatch[1]!, 10);
		const isoW = parseInt(wMatch[2]!, 10);
		// Search through months to find the match
		for (let mi = 0; mi < 12; mi++) {
			for (let wi = 1; wi <= 5; wi++) {
				const resolvedWeek = isoWeekForMonthWeek(isoY, mi, wi);
				const resolvedWeekYear = isoWeekYearForMonthWeek(isoY, mi, wi);
				if (resolvedWeek === isoW && resolvedWeekYear === isoY) {
					return { granularity: 'weekly', year: isoY, quarter, month: mi, week: wi };
				}
			}
		}
		// Fallback: use stored year but default month/week
		return { granularity: 'weekly', year: isoY, quarter, month, week: 1 };
	}

	return { granularity: 'none', year, quarter, month, week: 1 };
}

/**
 * Renders the Timespan cascading dropdown picker into `container`.
 *
 * @param container  Parent HTMLElement to render into.
 * @param value      Current stored value (e.g. "2026-Q3" or "").
 * @param onChange   Callback invoked with the new stored value on every change.
 */
export function renderTimespanPicker(
	container: HTMLElement,
	value: string,
	onChange: (value: string) => void,
): void {
	const now = new Date();
	const currentYear = now.getFullYear();

	let state: TimespanState = parseTimespanValue(value, now);

	const wrapper = container.createDiv({ cls: 'lifeui-timespan-picker' });

	// ── Granularity row ──────────────────────────────────────────────────────
	const granularityRow = wrapper.createDiv({ cls: 'lifeui-timespan-row' });
	granularityRow.createEl('label', { cls: 'lifeui-timespan-label', text: 'Timespan' });
	const granularitySelect = granularityRow.createEl('select', { cls: 'lifeui-timespan-select dropdown' });

	const granularityOptions: Array<[Granularity, string]> = [
		['none', '— None —'],
		['yearly', 'Yearly'],
		['quarterly', 'Quarterly'],
		['monthly', 'Monthly'],
		['weekly', 'Weekly'],
	];
	for (const [val, label] of granularityOptions) {
		const opt = granularitySelect.createEl('option', { value: val, text: label });
		if (state.granularity === val) opt.selected = true;
	}

	// ── Sub-pickers container ────────────────────────────────────────────────
	const subContainer = wrapper.createDiv({ cls: 'lifeui-timespan-subpickers' });

	// ── Helper text ──────────────────────────────────────────────────────────
	const helperEl = wrapper.createDiv({ cls: 'lifeui-timespan-helper' });

	// ── Render helpers ───────────────────────────────────────────────────────

	function buildYearOptions(select: HTMLSelectElement, selectedYear: number): void {
		select.empty();
		for (let y = currentYear - YEAR_BACK; y <= currentYear + YEAR_FORWARD; y++) {
			const opt = select.createEl('option', { value: String(y), text: String(y) });
			if (y === selectedYear) opt.selected = true;
		}
	}

	function renderSubpickers(): void {
		subContainer.empty();
		helperEl.textContent = '';
		helperEl.classList.remove('lifeui-timespan-helper--visible');

		if (state.granularity === 'none') return;

		// Year selector (always shown for non-none granularities)
		const yearRow = subContainer.createDiv({ cls: 'lifeui-timespan-row lifeui-timespan-row--sub' });
		yearRow.createEl('label', { cls: 'lifeui-timespan-label', text: 'Year' });
		const yearSelect = yearRow.createEl('select', { cls: 'lifeui-timespan-select dropdown' });
		buildYearOptions(yearSelect, state.year);

		yearSelect.addEventListener('change', () => {
			state = { ...state, year: parseInt(yearSelect.value, 10), week: 1 };
			renderSubpickers();
			emitChange();
		});

		if (state.granularity === 'quarterly') {
			const qRow = subContainer.createDiv({ cls: 'lifeui-timespan-row lifeui-timespan-row--sub' });
			qRow.createEl('label', { cls: 'lifeui-timespan-label', text: 'Quarter' });
			const qSelect = qRow.createEl('select', { cls: 'lifeui-timespan-select dropdown' });
			for (let q = 1; q <= 4; q++) {
				const opt = qSelect.createEl('option', { value: String(q), text: `Q${q}` });
				if (q === state.quarter) opt.selected = true;
			}
			qSelect.addEventListener('change', () => {
				state = { ...state, quarter: parseInt(qSelect.value, 10) };
				updateHelper();
				emitChange();
			});
		}

		if (state.granularity === 'monthly' || state.granularity === 'weekly') {
			const mRow = subContainer.createDiv({ cls: 'lifeui-timespan-row lifeui-timespan-row--sub' });
			mRow.createEl('label', { cls: 'lifeui-timespan-label', text: 'Month' });
			const mSelect = mRow.createEl('select', { cls: 'lifeui-timespan-select dropdown' });
			for (let mi = 0; mi < 12; mi++) {
				const opt = mSelect.createEl('option', { value: String(mi), text: MONTHS[mi] });
				if (mi === state.month) opt.selected = true;
			}
			mSelect.addEventListener('change', () => {
				state = { ...state, month: parseInt(mSelect.value, 10), week: 1 };
				if (state.granularity === 'weekly') renderSubpickers();
				else updateHelper();
				emitChange();
			});
		}

		if (state.granularity === 'weekly') {
			renderWeekDropdown(subContainer);
		}

		updateHelper();
	}

	function renderWeekDropdown(parent: HTMLElement): void {
		const wRow = parent.createDiv({ cls: 'lifeui-timespan-row lifeui-timespan-row--sub' });
		wRow.createEl('label', { cls: 'lifeui-timespan-label', text: 'Week' });
		const wSelect = wRow.createEl('select', { cls: 'lifeui-timespan-select dropdown' });

		let hasOptions = false;
		for (let wi = 1; wi <= 5; wi++) {
			const isoWeek = isoWeekForMonthWeek(state.year, state.month, wi);
			if (isoWeek === null) break;
			const weekYear = isoWeekYearForMonthWeek(state.year, state.month, wi);
			const isoStr = fmtIsoWeek(weekYear, isoWeek);
			const opt = wSelect.createEl('option', { value: String(wi), text: `W${wi} → ${isoStr}` });
			if (wi === state.week) opt.selected = true;
			hasOptions = true;
		}

		if (!hasOptions) {
			// Fallback: shouldn't happen for valid months, but guard gracefully
			wSelect.createEl('option', { value: '1', text: 'W1' });
		}

		wSelect.addEventListener('change', () => {
			state = { ...state, week: parseInt(wSelect.value, 10) };
			updateHelper();
			emitChange();
		});
	}

	function updateHelper(): void {
		const stored = deriveTimespanValue(state);
		if (stored) {
			helperEl.textContent = stored;
			helperEl.classList.add('lifeui-timespan-helper--visible');
		} else {
			helperEl.textContent = '';
			helperEl.classList.remove('lifeui-timespan-helper--visible');
		}
	}

	function emitChange(): void {
		onChange(deriveTimespanValue(state));
	}

	// ── Granularity change handler ───────────────────────────────────────────
	granularitySelect.addEventListener('change', () => {
		const newGranularity = granularitySelect.value as Granularity;
		// Preserve year/month across granularity switches; reset week to 1
		state = newGranularity === 'weekly'
			? { ...state, granularity: newGranularity, ...currentWeekSelection(now) }
			: { ...state, granularity: newGranularity, week: 1 };
		if (newGranularity === 'quarterly' && state.quarter < 1) state = { ...state, quarter: 1 };
		renderSubpickers();
		emitChange();
	});

	// ── Initial render ───────────────────────────────────────────────────────
	renderSubpickers();
	// Emit the current value so the parent state is seeded if a stored value
	// was parsed (e.g. when revisiting the step via Back).
	if (value) emitChange();
}

/** Validates a stored timespan value.  Returns an error string or null. */
export function validateTimespanValue(value: string): string | null {
	if (!value) return null; // empty is valid (optional)
	if (
		/^\d{4}$/.test(value) ||
		/^\d{4}-Q[1-4]$/.test(value) ||
		/^\d{4}-\d{2}$/.test(value) ||
		/^\d{4}-W\d{2}$/.test(value)
	) {
		return null;
	}
	return 'Timespan must be a valid period (e.g. 2026, 2026-Q3, 2026-07, 2026-W27).';
}
