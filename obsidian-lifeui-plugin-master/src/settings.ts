import { App, PluginSettingTab } from "obsidian";
import { createSettingsGroup } from "./utils/settings-compat";
import LifeUIPlugin from "./main";

export interface LifeUIPluginSettings {
	mySetting: string;
}

export const DEFAULT_SETTINGS: LifeUIPluginSettings = {
	mySetting: 'default'
}

export class LifeUISettingTab extends PluginSettingTab {
	plugin: LifeUIPlugin;

	constructor(app: App, plugin: LifeUIPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		containerEl.empty();

		const generalGroup = createSettingsGroup(containerEl);
		generalGroup.addSetting((setting) => {
			setting
				.setName('Setting #1')
				.setDesc('It\'s a secret')
				.addText(text => text
					.setPlaceholder('Enter your secret')
					.setValue(this.plugin.settings.mySetting)
					.onChange(async (value: string) => {
						this.plugin.settings.mySetting = value;
						await this.plugin.saveSettings();
					}));
		});
	}
}
