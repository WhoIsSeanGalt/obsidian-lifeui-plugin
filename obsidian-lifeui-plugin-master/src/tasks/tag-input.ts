import { Setting } from 'obsidian';

export interface TagInputOptions {
	tags: string[];
	onChange: (tags: string[]) => void;
	getLeafSuggestions?: (category: string, subcategory: string) => Promise<string[]>;
}

interface TagTreeNode {
	label: string;
	children?: Record<string, TagTreeNode>;
	leaves?: string[];
}

const TAG_TREE: Record<string, TagTreeNode> = {
	'#2_Where': {
		label: 'Where',
		children: {
			Errands: { label: 'Errands' },
			Residences: { label: 'Residences' },
			Vehicles: { label: 'Vehicles' },
		},
	},
	'#3_Who': {
		label: 'Who',
		children: {
			Companions: { label: 'Companions' },
			Organizations: { label: 'Organizations' },
			People: { label: 'People' },
		},
	},
	'#4_What': {
		label: 'What',
		children: {
			Software: {
				label: 'Software',
				leaves: ['Android', 'Internet', 'Windows'],
			},
			Hardware: { label: 'Hardware' },
		},
	},
};

const CATEGORY_OPTIONS: Record<string, string> = {
	'#2_Where': 'Where',
	'#3_Who': 'Who',
	'#4_What': 'What',
};

export class TagChipInput {
	private readonly container: HTMLElement;
	private readonly onChange: (tags: string[]) => void;
	private tags: string[];

	private categorySelect: HTMLSelectElement;
	private subcategorySelect: HTMLSelectElement;
	private leafSelect?: HTMLSelectElement;
	private leafInput?: HTMLInputElement;
	private leafSuggestionsEl?: HTMLElement;
	private leafSuggestions: string[] = [];
	private addBtn: HTMLButtonElement;

	private chipsEl: HTMLElement;
	private errorEl: HTMLElement;
	private readonly getLeafSuggestions?: (category: string, subcategory: string) => Promise<string[]>;

	constructor(container: HTMLElement, options: TagInputOptions) {
		this.container = container;
		this.onChange = options.onChange;
		this.tags = [...options.tags];
		this.getLeafSuggestions = options.getLeafSuggestions;

		this.render();
	}

	setTags(tags: string[]): void {
		this.tags = [...tags];
		this.renderChips();
	}

	getTags(): string[] {
		return [...this.tags];
	}

	private render(): void {
		this.container.empty();
		this.container.addClass('lifeui-tag-chip-input');

		const controls = this.container.createDiv({ cls: 'lifeui-tag-chip-controls' });

		const categoryWrapper = controls.createDiv({ cls: 'lifeui-tag-chip-field' });
		this.categorySelect = categoryWrapper.createEl('select');
		this.categorySelect.addClass('lifeui-tag-chip-category');
		const emptyCat = document.createElement('option');
		emptyCat.value = '';
		emptyCat.textContent = 'Category';
		this.categorySelect.appendChild(emptyCat);
		for (const [value, label] of Object.entries(CATEGORY_OPTIONS)) {
			const opt = document.createElement('option');
			opt.value = value;
			opt.textContent = label;
			this.categorySelect.appendChild(opt);
		}

		const subcategoryWrapper = controls.createDiv({ cls: 'lifeui-tag-chip-field' });
		this.subcategorySelect = subcategoryWrapper.createEl('select');
		this.subcategorySelect.addClass('lifeui-tag-chip-subcategory');
		const emptySub = document.createElement('option');
		emptySub.value = '';
		emptySub.textContent = 'Subcategory';
		this.subcategorySelect.appendChild(emptySub);

		const leafWrapper = controls.createDiv({ cls: 'lifeui-tag-chip-field lifeui-tag-chip-leaf' });
		this.leafInput = leafWrapper.createEl('input');
		this.leafInput.type = 'text';
		// eslint-disable-next-line obsidianmd/ui/sentence-case -- placeholder shows literal tag format
		this.leafInput.placeholder = 'leaf-tag';
		this.leafInput.addClass('lifeui-tag-chip-leaf-input');

		this.leafSuggestionsEl = leafWrapper.createDiv({ cls: 'lifeui-tag-chip-leaf-suggestions is-hidden' });

		this.leafSelect = leafWrapper.createEl('select');
		this.leafSelect.addClass('lifeui-tag-chip-leaf-select');
		this.leafSelect.addClass('is-hidden');

		this.addBtn = controls.createEl('button', { text: 'Add', cls: 'lifeui-tag-chip-add' });
		this.addBtn.type = 'button';

		this.chipsEl = this.container.createDiv({ cls: 'lifeui-tag-chip-list' });
		this.errorEl = this.container.createDiv({ cls: 'lifeui-tag-chip-error is-hidden' });

		this.categorySelect.addEventListener('change', () => this.onCategoryChange());
		this.subcategorySelect.addEventListener('change', () => this.onSubcategoryChange());
		const leafInput = this.leafInput;
		const showLeafSuggestions = () => {
			if (this.leafSuggestions.length === 0) return;
			this.renderLeafSuggestions(leafInput.value);
			this.leafSuggestionsEl?.removeClass('is-hidden');
		};
		const hideLeafSuggestions = () => {
			setTimeout(() => this.leafSuggestionsEl?.addClass('is-hidden'), 150);
		};

		leafInput.addEventListener('focus', showLeafSuggestions);
		leafInput.addEventListener('input', () => {
			this.updateLeafError();
			this.updateAddButton();
			showLeafSuggestions();
		});
		leafInput.addEventListener('blur', hideLeafSuggestions);
		this.leafSelect.addEventListener('change', () => this.updateAddButton());
		leafInput.addEventListener('keydown', (e) => {
			if (e.key !== 'Enter') return;
			const leaf = this.getLeafValue();
			if (!leaf || !this.isValidKebab(leaf)) return;
			e.stopImmediatePropagation();
			this.addTag();
		});
		this.addBtn.addEventListener('click', () => this.addTag());

		this.onCategoryChange();
		this.renderChips();
	}

	private onCategoryChange(): void {
		const cat = this.categorySelect.value;
		this.subcategorySelect.innerHTML = '';
		const emptySub = document.createElement('option');
		emptySub.value = '';
		emptySub.textContent = 'Subcategory';
		this.subcategorySelect.appendChild(emptySub);

		if (!cat) {
			this.subcategorySelect.disabled = true;
			this.setLeafMode('free');
			this.leafInput!.disabled = true;
			this.leafSelect!.disabled = true;
			this.updateAddButton();
			void this.updateLeafSuggestions();
			return;
		}

		this.subcategorySelect.disabled = false;
		const node = TAG_TREE[cat];
		if (node?.children) {
			for (const [key, child] of Object.entries(node.children)) {
				const opt = document.createElement('option');
				opt.value = key;
				opt.textContent = child.label ?? key;
				this.subcategorySelect.appendChild(opt);
			}
		}
		this.onSubcategoryChange();
	}

	private onSubcategoryChange(): void {
		const cat = this.categorySelect.value;
		const sub = this.subcategorySelect.value;
		if (!cat || !sub) {
			this.setLeafMode('free');
			this.leafInput!.disabled = true;
			this.leafSelect!.disabled = true;
			this.updateAddButton();
			return;
		}

		const leaves = TAG_TREE[cat]?.children?.[sub]?.leaves;
		if (leaves && leaves.length > 0) {
			this.setLeafMode('select');
			this.leafSelect!.disabled = false;
			this.leafSelect!.innerHTML = '';
			const emptyLeaf = document.createElement('option');
			emptyLeaf.value = '';
			emptyLeaf.textContent = 'Select';
			this.leafSelect!.appendChild(emptyLeaf);
			for (const leaf of leaves) {
				const opt = document.createElement('option');
				opt.value = this.normalizeKebab(leaf);
				opt.textContent = leaf;
				this.leafSelect!.appendChild(opt);
			}
		} else {
			this.setLeafMode('free');
			this.leafInput!.disabled = false;
			this.leafInput!.value = '';
		}
		this.updateAddButton();
		this.updateLeafError();
		void this.updateLeafSuggestions();
	}

	private setLeafMode(mode: 'free' | 'select'): void {
		if (mode === 'free') {
			this.leafInput!.removeClass('is-hidden');
			this.leafSelect!.addClass('is-hidden');
		} else {
			this.leafInput!.addClass('is-hidden');
			this.leafSelect!.removeClass('is-hidden');
		}
	}

	private renderLeafSuggestions(query: string): void {
		if (!this.leafSuggestionsEl) return;
		this.leafSuggestionsEl.empty();
		const q = query.trim().toLowerCase();
		const filtered = this.leafSuggestions.filter((leaf) => leaf.toLowerCase().includes(q));
		if (filtered.length === 0) {
			this.leafSuggestionsEl.addClass('is-hidden');
			return;
		}
		const leafInput = this.leafInput!;
		for (const leaf of filtered) {
			const row = this.leafSuggestionsEl.createDiv({ cls: 'lifeui-tag-chip-leaf-suggestion', text: leaf });
			row.addEventListener('mousedown', (e) => {
				e.preventDefault();
			});
			row.addEventListener('click', () => {
				leafInput.value = leaf;
				this.updateLeafError();
				this.updateAddButton();
				this.leafSuggestionsEl?.addClass('is-hidden');
			});
		}
	}

	private async updateLeafSuggestions(): Promise<void> {
		if (!this.getLeafSuggestions) return;
		const cat = this.categorySelect.value;
		const sub = this.subcategorySelect.value;
		if (!cat || !sub || !this.leafInput || this.leafInput.hasClass('is-hidden')) {
			this.leafSuggestions = [];
			this.renderLeafSuggestions('');
			return;
		}
		this.leafSuggestions = await this.getLeafSuggestions(cat, sub);
		if (document.activeElement === this.leafInput) {
			this.renderLeafSuggestions(this.leafInput.value);
			this.leafSuggestionsEl?.removeClass('is-hidden');
		}
	}

	private getLeafValue(): string {
		return !this.leafSelect!.hasClass('is-hidden') ? this.leafSelect!.value : this.leafInput!.value.trim();
	}

	private normalizeKebab(value: string): string {
		return value
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+/, '')
			.replace(/-+$/, '');
	}

	private isValidKebab(value: string): boolean {
		return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
	}

	private updateLeafError(): void {
		if (this.leafInput!.hasClass('is-hidden')) {
			this.errorEl.addClass('is-hidden');
			this.errorEl.textContent = '';
			return;
		}
		const raw = this.leafInput!.value.trim();
		if (!raw || this.isValidKebab(raw)) {
			this.errorEl.addClass('is-hidden');
			this.errorEl.textContent = '';
			return;
		}
		this.errorEl.textContent = 'Leaf tag must use kebab-case (for example, leaf-tag).';
		this.errorEl.removeClass('is-hidden');
	}

	private updateAddButton(): void {
		const cat = this.categorySelect.value;
		const sub = this.subcategorySelect.value;
		const leaf = this.getLeafValue();
		this.addBtn.disabled = !(cat && sub && leaf && this.isValidKebab(leaf));
	}

	hasInvalidPendingLeaf(): boolean {
		if (!this.leafInput!.hasClass('is-hidden')) {
			const raw = this.leafInput!.value.trim();
			return raw.length > 0 && !this.isValidKebab(raw);
		}
		return false;
	}

	private addTag(): void {
		const cat = this.categorySelect.value;
		const sub = this.subcategorySelect.value;
		const leaf = this.getLeafValue();
		if (!cat || !sub || !leaf || !this.isValidKebab(leaf)) return;

		const tag = `${cat}/${sub}/${leaf}`;
		if (!this.tags.includes(tag)) {
			this.tags.push(tag);
			this.onChange([...this.tags]);
		}
		this.renderChips();

		this.categorySelect.value = '';
		this.onCategoryChange();
		this.categorySelect.focus();
	}

	private removeTag(tag: string): void {
		this.tags = this.tags.filter((t) => t !== tag);
		this.onChange([...this.tags]);
		this.renderChips();
	}

	private renderChips(): void {
		this.chipsEl.empty();
		if (this.tags.length === 0) {
			this.chipsEl.addClass('is-hidden');
			return;
		}
		this.chipsEl.removeClass('is-hidden');
		for (const tag of this.tags) {
			const chip = this.chipsEl.createSpan({ cls: 'lifeui-tag-chip', text: tag });
			const remove = chip.createSpan({ cls: 'lifeui-tag-chip-remove' });
			remove.textContent = '\u00d7';
			remove.addEventListener('click', () => this.removeTag(tag));
		}
	}
}

export function renderEffortPicker(container: HTMLElement, value: '' | '1' | '2' | '3', onChange: (value: '' | '1' | '2' | '3') => void): void {
	const wrapper = container.createDiv({ cls: 'lifeui-effort-picker' });
	const buttons: HTMLButtonElement[] = [];
	const options: Array<{ value: '' | '1' | '2' | '3'; label: string }> = [
		{ value: '1', label: 'Easy' },
		{ value: '2', label: 'Moderate' },
		{ value: '3', label: 'Hard' },
	];
	for (const opt of options) {
		const btn = wrapper.createEl('button', { text: opt.label, cls: 'lifeui-effort-option' });
		btn.type = 'button';
		if (value === opt.value) btn.addClass('lifeui-effort-selected');
		btn.addEventListener('click', () => {
			const newValue = value === opt.value ? '' : opt.value;
			for (const b of buttons) b.removeClass('lifeui-effort-selected');
			if (newValue) btn.addClass('lifeui-effort-selected');
			onChange(newValue);
		});
		buttons.push(btn);
	}
}

const ESTIMATE_OPTIONS: Array<{ value: string; label: string }> = [
	{ value: '1', label: '1 min' },
	{ value: '2', label: '2 min' },
	{ value: '5', label: '5 min' },
	{ value: '10', label: '10 min' },
	{ value: '15', label: '15 min' },
	{ value: '30', label: '30 min' },
	{ value: '45', label: '45 min' },
	{ value: '60', label: '1 hr' },
	{ value: '75', label: '1 hr 15 min' },
	{ value: '90', label: '1 hr 30 min' },
	{ value: '105', label: '1 hr 45 min' },
	{ value: '120', label: '2 hr' },
	{ value: '135', label: '2 hr 15 min' },
	{ value: '150', label: '2 hr 30 min' },
	{ value: '165', label: '2 hr 45 min' },
	{ value: '180', label: '3 hr' },
	{ value: '195', label: '3 hr 15 min' },
	{ value: '210', label: '3 hr 30 min' },
	{ value: '225', label: '3 hr 45 min' },
	{ value: '240', label: '4 hr' },
];

export function renderEstimatePicker(container: HTMLElement, value: string, onChange: (value: string) => void): void {
	new Setting(container)
		.setClass('lifeui-estimate-picker')
		.addDropdown((drop) => {
			drop.addOption('', 'Select estimate');
			for (const opt of ESTIMATE_OPTIONS) {
				drop.addOption(opt.value, opt.label);
			}
			drop.setValue(value);
			drop.onChange(onChange);
		});
}

export function formatEstimateLabel(minutes: string): string {
	const option = ESTIMATE_OPTIONS.find((o) => o.value === minutes);
	return option?.label ?? '';
}
