import { TFile } from 'obsidian';

export interface TokenInputOptions {
	candidates: TFile[];
	displayName: (file: TFile) => string;
	initialSelection?: TFile[];
	placeholder?: string;
	onChange: (selected: TFile[]) => void;
}

export class TokenInput {
	private readonly candidates: TFile[];
	private readonly displayName: (file: TFile) => string;
	private readonly onChange: (selected: TFile[]) => void;
	private selected: TFile[];
	private inputEl!: HTMLInputElement;
	private focused = false;
	private chipsEl!: HTMLElement;
	private suggestionsEl!: HTMLElement;

	constructor(container: HTMLElement, options: TokenInputOptions) {
		this.candidates = [...options.candidates];
		this.displayName = options.displayName;
		this.onChange = options.onChange;
		this.selected = [...(options.initialSelection ?? [])];
		this.render(container, options.placeholder ?? 'Type to filter notes...');
	}

	getSelected(): TFile[] {
		return [...this.selected];
	}

	setSelected(selected: TFile[]): void {
		this.selected = [...selected];
		this.update();
	}

	private render(container: HTMLElement, placeholder: string): void {
		const wrapper = container.createDiv({ cls: 'lifeui-token-input-wrapper' });
		this.chipsEl = wrapper.createDiv({ cls: 'lifeui-token-chips' });
		this.inputEl = wrapper.createEl('input', {
			type: 'text',
			placeholder,
			cls: 'lifeui-token-input',
		});
		this.suggestionsEl = wrapper.createDiv({ cls: 'lifeui-token-suggestions' });
		this.inputEl.addEventListener('input', () => this.updateSuggestions());
		this.inputEl.addEventListener('focus', () => {
			this.focused = true;
			this.updateSuggestions();
		});
		this.inputEl.addEventListener('blur', () => {
			this.focused = false;
			this.hideSuggestions();
		});
		this.inputEl.addEventListener('keydown', (e) => {
			if (e.key !== 'Enter') return;
			e.stopPropagation();
			const query = this.inputEl.value.trim().toLowerCase();
			const selectedPaths = new Set(this.selected.map((f) => f.path));
			const matches = this.candidates.filter((f) => !selectedPaths.has(f.path) && this.displayName(f).toLowerCase().includes(query));
			if (matches[0]) this.add(matches[0]);
		});
		this.update();
	}

	private update(): void {
		this.renderChips();
		this.updateSuggestions();
	}

	private renderChips(): void {
		this.chipsEl.empty();
		for (const file of this.selected) {
			const chip = this.chipsEl.createDiv({ cls: 'lifeui-token-chip' });
			chip.createSpan({ text: this.displayName(file) });
			const removeBtn = chip.createEl('button', { text: '×', cls: 'lifeui-token-remove' });
			removeBtn.addEventListener('click', (e) => {
				e.stopPropagation();
				this.remove(file);
			});
		}
	}

	private hideSuggestions(): void {
		this.suggestionsEl.empty();
	}

	private updateSuggestions(): void {
		if (!this.focused) {
			this.suggestionsEl.empty();
			return;
		}
		const query = this.inputEl.value.trim().toLowerCase();
		const selectedPaths = new Set(this.selected.map((f) => f.path));
		const matches = this.candidates
			.filter((f) => !selectedPaths.has(f.path))
			.filter((f) => this.displayName(f).toLowerCase().includes(query));

		this.suggestionsEl.empty();
		if (matches.length === 0) {
			this.suggestionsEl.createDiv({ cls: 'lifeui-token-empty setting-item-description', text: 'No matching notes' });
			return;
		}
		for (const file of matches) {
			const item = this.suggestionsEl.createDiv({ cls: 'lifeui-token-suggestion', text: this.displayName(file) });
			item.addEventListener('mousedown', (e) => {
				e.preventDefault();
				this.add(file);
			});
		}
	}

	private add(file: TFile): void {
		if (this.selected.some((f) => f.path === file.path)) return;
		this.selected.push(file);
		this.inputEl.value = '';
		this.update();
		this.onChange([...this.selected]);
	}

	private remove(file: TFile): void {
		this.selected = this.selected.filter((f) => f.path !== file.path);
		this.update();
		this.onChange([...this.selected]);
	}
}
