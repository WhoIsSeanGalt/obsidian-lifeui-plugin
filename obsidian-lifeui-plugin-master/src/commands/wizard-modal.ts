import { App, Modal, setIcon } from 'obsidian';
import type LifeUIPlugin from '../main';

export interface WizardStep<T extends object> {
	id: string;
	required: boolean;
	render: (container: HTMLElement, data: T, updateData: (patch: Partial<T>) => void, wizard: WizardModal<T>) => void;
	validate?: (data: T) => string | null;
	hasInput?: (data: T) => boolean;
	errorTarget?: string;
}

export class WizardModal<T extends object> extends Modal {
	private readonly plugin: LifeUIPlugin;
	private readonly wizardTitle: string;
	private readonly steps: WizardStep<T>[];
	private data: T;
	private readonly onSubmit: (data: T) => Promise<void>;
	private currentIndex = 0;
	private readonly stepStates: ('completed' | 'skipped')[];

	private stepContainer!: HTMLElement;
	private errorEl!: HTMLElement;
	private backBtn!: HTMLButtonElement;
	private nextBtn!: HTMLButtonElement;
	private createBtn!: HTMLButtonElement;
	private progressEl!: HTMLElement;
	private footerEl!: HTMLElement;
	private readonly modalClass?: string;

	constructor(app: App, plugin: LifeUIPlugin, title: string, steps: WizardStep<T>[], initialData: T, onSubmit: (data: T) => Promise<void>, modalClass?: string) {
		super(app);
		this.plugin = plugin;
		this.wizardTitle = title;
		this.steps = steps;
		this.data = initialData;
		this.onSubmit = onSubmit;
		this.modalClass = modalClass;
		this.stepStates = new Array<'completed' | 'skipped'>(steps.length).fill('completed');
	}

	override onOpen(): void {
		this.modalEl.addClass('lifeui-wizard-modal');
		if (this.modalClass) this.modalEl.addClass(this.modalClass);
		this.contentEl.empty();
		this.titleEl.textContent = this.buildTitle();
		this.stepContainer = this.contentEl.createDiv({ cls: 'lifeui-wizard-step' });
		this.errorEl = this.contentEl.createDiv({ cls: 'lifeui-wizard-error' });
		this.footerEl = this.contentEl.createDiv({ cls: 'lifeui-wizard-footer' });
		const footerLeft = this.footerEl.createDiv({ cls: 'lifeui-wizard-footer-left' });
		this.backBtn = footerLeft.createEl('button', { text: 'Back', cls: 'mod-cta' });
		this.nextBtn = footerLeft.createEl('button', { text: 'Next', cls: 'mod-cta' });
		const footerCenter = this.footerEl.createDiv({ cls: 'lifeui-wizard-footer-center' });
		this.progressEl = footerCenter.createSpan({ cls: 'lifeui-wizard-progress' });
		const footerRight = this.footerEl.createDiv({ cls: 'lifeui-wizard-footer-right' });
		this.createBtn = footerRight.createEl('button', { text: this.wizardTitle, cls: 'mod-cta lifeui-wizard-create' });
		this.backBtn.addEventListener('click', () => this.goBack());
		this.nextBtn.addEventListener('click', () => this.goNext());
		this.createBtn.addEventListener('click', () => this.skipToSubmit());
		this.contentEl.addEventListener('keydown', (e) => {
			if (e.key !== 'Enter') return;
			const target = e.target as HTMLElement;
			if (target.tagName === 'INPUT' || target.tagName === 'SELECT') {
				e.preventDefault();
				this.goNext();
			}
		});
		this.contentEl.addEventListener('input', () => this.updateCreateButton());
		this.contentEl.addEventListener('change', () => this.updateCreateButton());
		this.renderStep();
	}

	private buildTitle(): string {
		return this.wizardTitle;
	}

	private getStepIcon(index: number): string {
		const step = this.steps[index]!;
		if (index === this.currentIndex) {
			return step.required ? 'circle-dot' : 'circle-dot-dashed';
		}
		if (index < this.currentIndex) {
			const state = this.stepStates[index];
			if (state === 'skipped') return 'circle-minus';
			return step.required ? 'circle-check' : 'circle-plus';
		}
		return step.required ? 'circle' : 'circle-dashed';
	}

	private renderProgress(): void {
		this.progressEl.empty();
		for (let i = 0; i < this.steps.length; i++) {
			const iconEl = this.progressEl.createSpan({ cls: 'lifeui-wizard-progress-icon' });
			setIcon(iconEl, this.getStepIcon(i));
		}
	}

	private renderStep(): void {
		this.stepContainer.empty();
		this.clearError();
		this.titleEl.textContent = this.buildTitle();
		this.backBtn.style.display = this.currentIndex === 0 ? 'none' : '';
		this.nextBtn.style.display = this.currentIndex === this.steps.length - 1 ? 'none' : '';
		this.nextBtn.textContent = 'Next';
		this.renderProgress();
		this.createBtn.style.display = this.shouldShowCreate() ? '' : 'none';
		this.updateCreateButton();
		const step = this.steps[this.currentIndex]!;
		step.render(this.stepContainer, this.data, (patch) => {
			this.data = { ...this.data, ...patch };
		}, this);
		this.stepContainer.querySelectorAll('input:not(.lifeui-token-input), select').forEach((el) => {
			el.addEventListener('keydown', (e: KeyboardEvent) => {
				if (e.key !== 'Enter') return;
				e.preventDefault();
				e.stopPropagation();
				this.goNext();
			});
		});
		if (this.currentIndex === this.steps.length - 1) {
			this.focusCreate();
		} else if (this.currentIndex > 0) {
			this.focusNext();
		}
	}

	private goNext(): void {
		const step = this.steps[this.currentIndex]!;
		const error = step.validate ? step.validate(this.data) : null;
		if (error) {
			this.setError(error);
			return;
		}
		this.clearError();

		const hasInput = step.hasInput ? step.hasInput(this.data) : true;
		this.stepStates[this.currentIndex] = step.required || hasInput ? 'completed' : 'skipped';

		this.currentIndex++;
		if (this.currentIndex >= this.steps.length) {
			void this.submit();
			return;
		}
		this.renderStep();
	}

	private updateCreateButton(): void {
		this.createBtn.disabled = !this.isCreateEnabled();
	}

	private isCreateEnabled(): boolean {
		const step = this.steps[this.currentIndex]!;
		if (step.validate && step.validate(this.data)) return false;
		return true;
	}

	private shouldShowCreate(): boolean {
		if (this.currentIndex === this.steps.length - 1) return true;
		return this.steps.slice(this.currentIndex + 1).every((step) => !step.required);
	}

	private skipToSubmit(): void {
		const step = this.steps[this.currentIndex]!;
		const error = step.validate ? step.validate(this.data) : null;
		if (error) {
			this.setError(error);
			return;
		}
		this.clearError();

		const hasInput = step.hasInput ? step.hasInput(this.data) : true;
		this.stepStates[this.currentIndex] = step.required || hasInput ? 'completed' : 'skipped';

		for (let i = this.currentIndex + 1; i < this.steps.length; i++) {
			this.stepStates[i] = 'skipped';
		}
		void this.submit();
	}

	private goBack(): void {
		if (this.currentIndex === 0) return;
		this.currentIndex--;
		this.renderStep();
	}

	private async submit(): Promise<void> {
		this.nextBtn.disabled = true;
		this.backBtn.disabled = true;
		this.createBtn.disabled = true;
		try {
			await this.onSubmit(this.data);
			this.close();
		} catch (e) {
			this.setError(String(e));
			this.nextBtn.disabled = false;
			this.backBtn.disabled = false;
			this.createBtn.disabled = !this.isCreateEnabled();
		}
	}

	setError(message: string): void {
		const step = this.steps[this.currentIndex]!;
		const target = step.errorTarget
			? this.stepContainer.querySelector<HTMLElement>(step.errorTarget)
			: null;
		if (target) {
			target.appendChild(this.errorEl);
		} else {
			this.contentEl.insertBefore(this.errorEl, this.footerEl);
		}
		this.errorEl.textContent = message;
		this.errorEl.addClass('lifeui-wizard-error-visible');
	}

	clearError(): void {
		this.errorEl.textContent = '';
		this.errorEl.removeClass('lifeui-wizard-error-visible');
	}

	refreshTitle(): void {
		this.titleEl.textContent = this.buildTitle();
		this.renderProgress();
	}

	focusNext(): void {
		this.nextBtn.focus();
	}

	focusCreate(): void {
		this.createBtn.focus();
	}
}
