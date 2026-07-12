import { Plugin } from 'obsidian';
import { DEFAULT_SETTINGS, PATH_DEFAULTS, LifeUIPluginSettings, LifeUISettingTab } from "./settings";
import { createProgressProcessor } from "./progress/progress-block";
import { createBoardProcessor } from "./board/board-block";
import { NoteListenerRegistry } from "./utils/note-listener";
import { registerCreationCommands } from "./commands";
import { makeGetExpectedFolder, registerRenameHandler } from "./utils/rename-handler";
import { createTaskCheckboxExtension, injectLivePreviewStyles } from "./tasks/task-checkbox-extension";

export default class LifeUIPlugin extends Plugin {
	settings: LifeUIPluginSettings;
	private listenerRegistry: NoteListenerRegistry;

	async onload() {
		await this.loadSettings();

		this.listenerRegistry = new NoteListenerRegistry(this.app);

		// Register lifeui-progress codeblock processor
		this.registerMarkdownCodeBlockProcessor('lifeui-progress', createProgressProcessor(this, this.listenerRegistry));

		// Register lifeui-board codeblock processor
		this.registerMarkdownCodeBlockProcessor('lifeui-board', createBoardProcessor(this, this.listenerRegistry));

		// Register note creation commands
		registerCreationCommands(this);

		// Inject live-preview checkbox styles last in <head> so they win over app.css
		// and the plugin's own styles.css (which Obsidian appends after onload).
		this.register(() => { document.getElementById('lifeui-lp-checkbox-styles')?.remove(); });
		setTimeout(() => injectLivePreviewStyles(), 0);

		// Register CM6 editor extension for task checkbox icons in live preview
		this.registerEditorExtension(createTaskCheckboxExtension(this));

		// Register rename handler to keep parent wikilinks in sync
		registerRenameHandler(this, makeGetExpectedFolder(this.settings));

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new LifeUISettingTab(this.app, this));
	}

	onunload() {
		this.listenerRegistry.teardownAll();
	}

	/** Resolve a path setting, falling back to PATH_DEFAULTS if the stored value is empty. */
	resolvePath(key: keyof typeof PATH_DEFAULTS): string {
		return this.settings[key] || PATH_DEFAULTS[key];
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<LifeUIPluginSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
