import { Plugin } from 'obsidian';
import { DEFAULT_SETTINGS, LifeUIPluginSettings, LifeUISettingTab } from "./settings";
import { createProgressProcessor } from "./progress/progress-block";
import { createKanbanProcessor } from "./kanban/kanban-block";
import { NoteListenerRegistry } from "./utils/note-listener";
import { registerCreationCommands } from "./commands";
import { makeGetExpectedFolder, registerRenameHandler } from "./utils/rename-handler";

export default class LifeUIPlugin extends Plugin {
	settings: LifeUIPluginSettings;
	private listenerRegistry: NoteListenerRegistry;

	async onload() {
		await this.loadSettings();

		this.listenerRegistry = new NoteListenerRegistry(this.app);

		// Register lifeui-progress codeblock processor
		this.registerMarkdownCodeBlockProcessor('lifeui-progress', createProgressProcessor(this, this.listenerRegistry));

		// Register lifeui-kanban codeblock processor
		this.registerMarkdownCodeBlockProcessor('lifeui-kanban', createKanbanProcessor(this, this.listenerRegistry));

		// Register note creation commands
		registerCreationCommands(this);

		// Register rename handler to keep parent wikilinks in sync
		registerRenameHandler(this, makeGetExpectedFolder(this.settings));

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new LifeUISettingTab(this.app, this));
	}

	onunload() {
		this.listenerRegistry.teardownAll();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<LifeUIPluginSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
