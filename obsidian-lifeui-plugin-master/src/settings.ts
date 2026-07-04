import { App, PluginSettingTab } from "obsidian";
import { createSettingsGroup } from "./utils/settings-compat";
import LifeUIPlugin from "./main";

export interface LifeUIPluginSettings {
	goalsFile: string;
	areasFolder: string;
	objectivesFolder: string;
	keyResultsFolder: string;
	projectsFolder: string;
	goalsTemplate: string;
	areaTemplate: string;
	objectiveTemplate: string;
	keyResultTemplate: string;
	projectTemplate: string;
}

export const DEFAULT_SETTINGS: LifeUIPluginSettings = {
	goalsFile: "Archives/Dashboards/Goals.md",
	areasFolder: "Areas/Focus",
	objectivesFolder: "Pipelines/Goals/Objectives",
	keyResultsFolder: "Pipelines/Goals/Key Results",
	projectsFolder: "Pipelines/Goals/Projects",
	goalsTemplate: "",
	areaTemplate: "",
	objectiveTemplate: "",
	keyResultTemplate: "",
	projectTemplate: ""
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

		// Folder Paths Group
		const folderGroup = createSettingsGroup(containerEl, 'Folder Paths');
		
		folderGroup.addSetting((setting) => {
			setting
				.setName('Goals file')
				.setDesc('Path to the goals dashboard file')
				.addText(text => text
					.setPlaceholder('Archives/Dashboards/Goals.md')
					.setValue(this.plugin.settings.goalsFile)
					.onChange(async (value: string) => {
						this.plugin.settings.goalsFile = value;
						await this.plugin.saveSettings();
					}));
		});

		folderGroup.addSetting((setting) => {
			setting
				.setName('Areas folder')
				.setDesc('Folder for area notes')
				.addText(text => text
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setPlaceholder('areas/focus')
					.setValue(this.plugin.settings.areasFolder)
					.onChange(async (value: string) => {
						this.plugin.settings.areasFolder = value;
						await this.plugin.saveSettings();
					}));
		});

		folderGroup.addSetting((setting) => {
			setting
				.setName('Objectives folder')
				.setDesc('Folder for objective notes')
				.addText(text => text
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setPlaceholder('pipelines/goals/objectives')
					.setValue(this.plugin.settings.objectivesFolder)
					.onChange(async (value: string) => {
						this.plugin.settings.objectivesFolder = value;
						await this.plugin.saveSettings();
					}));
		});

		folderGroup.addSetting((setting) => {
			setting
				.setName('Key results folder')
				.setDesc('Folder for key result notes')
				.addText(text => text
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setPlaceholder('pipelines/goals/key results')
					.setValue(this.plugin.settings.keyResultsFolder)
					.onChange(async (value: string) => {
						this.plugin.settings.keyResultsFolder = value;
						await this.plugin.saveSettings();
					}));
		});

		folderGroup.addSetting((setting) => {
			setting
				.setName('Projects folder')
				.setDesc('Folder for project notes')
				.addText(text => text
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setPlaceholder('pipelines/goals/projects')
					.setValue(this.plugin.settings.projectsFolder)
					.onChange(async (value: string) => {
						this.plugin.settings.projectsFolder = value;
						await this.plugin.saveSettings();
					}));
		});

		// Template Paths Group
		const templateGroup = createSettingsGroup(containerEl, 'Template Paths');
		
		templateGroup.addSetting((setting) => {
			setting
				.setName('Goals template')
				.setDesc('Optional template file for goals notes')
				.addText(text => text
					.setPlaceholder('Leave empty for inline generation')
					.setValue(this.plugin.settings.goalsTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.goalsTemplate = value;
						await this.plugin.saveSettings();
					}));
		});

		templateGroup.addSetting((setting) => {
			setting
				.setName('Area template')
				.setDesc('Optional template file for area notes')
				.addText(text => text
					.setPlaceholder('Leave empty for inline generation')
					.setValue(this.plugin.settings.areaTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.areaTemplate = value;
						await this.plugin.saveSettings();
					}));
		});

		templateGroup.addSetting((setting) => {
			setting
				.setName('Objective template')
				.setDesc('Optional template file for objective notes')
				.addText(text => text
					.setPlaceholder('Leave empty for inline generation')
					.setValue(this.plugin.settings.objectiveTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.objectiveTemplate = value;
						await this.plugin.saveSettings();
					}));
		});

		templateGroup.addSetting((setting) => {
			setting
				.setName('Key result template')
				.setDesc('Optional template file for key result notes')
				.addText(text => text
					.setPlaceholder('Leave empty for inline generation')
					.setValue(this.plugin.settings.keyResultTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.keyResultTemplate = value;
						await this.plugin.saveSettings();
					}));
		});

		templateGroup.addSetting((setting) => {
			setting
				.setName('Project template')
				.setDesc('Optional template file for project notes')
				.addText(text => text
					.setPlaceholder('Leave empty for inline generation')
					.setValue(this.plugin.settings.projectTemplate)
					.onChange(async (value: string) => {
						this.plugin.settings.projectTemplate = value;
						await this.plugin.saveSettings();
					}));
		});
	}
}
