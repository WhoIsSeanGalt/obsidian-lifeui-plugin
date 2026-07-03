import { requireApiVersion, Setting, SettingGroup } from 'obsidian';

export interface SettingsContainer {
	addSetting: (cb: (setting: Setting) => void) => void;
}

export function createSettingsGroup(containerEl: HTMLElement, heading?: string): SettingsContainer {
	if (requireApiVersion('1.11.0')) {
		const group = new SettingGroup(containerEl);
		if (heading) {
			group.setHeading(heading);
		}
		return group;
	}

	if (heading) {
		containerEl.createEl('h3', { text: heading });
	}

	return {
		addSetting: (cb: (setting: Setting) => void) => {
			const setting = new Setting(containerEl);
			cb(setting);
		},
	};
}
