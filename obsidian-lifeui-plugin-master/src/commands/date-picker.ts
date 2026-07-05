/**
 * Native date picker field rendered with Obsidian's Setting API shell.
 *
 * Uses <input type="date"> so the OS-native calendar popup handles selection.
 * The value is always "" or "YYYY-MM-DD" — no format validation required.
 */

import { Setting } from 'obsidian';

/**
 * Renders a labelled date picker row inside `container`.
 *
 * @param container  Parent element to render into.
 * @param label      Field label shown on the left.
 * @param value      Current stored value ("YYYY-MM-DD" or "").
 * @param onChange   Callback invoked with the new value on every change.
 */
export function renderDatePicker(
	container: HTMLElement,
	label: string,
	value: string,
	onChange: (value: string) => void,
): void {
	const setting = new Setting(container).setName(label);
	setting.controlEl.empty();
	const input = setting.controlEl.createEl('input', { cls: 'lifeui-date-input' });
	input.type = 'date';
	if (value) input.value = value;
	input.addEventListener('change', () => onChange(input.value));
}
