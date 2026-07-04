import {Plugin} from 'obsidian';
import {DEFAULT_SETTINGS, LifeUIPluginSettings, LifeUISettingTab} from "./settings";
import { createProgressProcessor } from "./progress/progress-block";
import { injectProgressStyles } from "./progress/progress-styles";

export default class LifeUIPlugin extends Plugin {
	settings: LifeUIPluginSettings;

	async onload() {
		await this.loadSettings();

		// Inject progress bar styles
		injectProgressStyles();

		// Register lifeui-progress codeblock processor
		this.registerMarkdownCodeBlockProcessor('lifeui-progress', createProgressProcessor(this));

		// TODO: Register lifeui-kanban codeblock processor
		// TODO: Register creation commands

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new LifeUISettingTab(this.app, this));
	}

	onunload() {
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<LifeUIPluginSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
