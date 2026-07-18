import { App, PluginSettingTab } from "obsidian";

interface AppWithInternalPlugins extends App {
	plugins: { enabledPlugins: Set<string> };
}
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
	inboxFile: string;
	taskSymbolUnprocessed: string;
	taskSymbolPrepared: string;
	taskSymbolBlocked: string;
	taskSymbolActivated: string;
	taskSymbolCompleted: string;
	taskSymbolDiscarded: string;
	taskDateFormat: 'emoji' | 'dataview';
	taskUnprocessedTasksStatusName: string;
	taskBlockedTasksStatusName: string;
	taskPreparedTasksSymbol: string;
	taskActivatedTasksSymbol: string;
	taskCompletedTasksSymbol: string;
	taskDiscardedTasksSymbol: string;
	taskSetCreatedDate: boolean;
	taskSetDoneDate: boolean;
	taskSetCancelledDate: boolean;
}

export const DEFAULT_SETTINGS: LifeUIPluginSettings = {
	goalsFile: "",
	areasFolder: "",
	objectivesFolder: "",
	keyResultsFolder: "",
	projectsFolder: "",
	goalsTemplate: "",
	areaTemplate: "",
	objectiveTemplate: "",
	keyResultTemplate: "",
	projectTemplate: "",
	inboxFile: "",
	taskSymbolUnprocessed: "_",
	taskSymbolPrepared: " ",
	taskSymbolBlocked: "\\",
	taskSymbolActivated: "/",
	taskSymbolCompleted: "x",
	taskSymbolDiscarded: "-",
	taskDateFormat: "emoji",
	taskUnprocessedTasksStatusName: "",
	taskBlockedTasksStatusName: "",
	taskPreparedTasksSymbol: "",
	taskActivatedTasksSymbol: "",
	taskCompletedTasksSymbol: "",
	taskDiscardedTasksSymbol: "",
	taskSetCreatedDate: true,
	taskSetDoneDate: true,
	taskSetCancelledDate: true,
}

type PathKey = 'goalsFile' | 'areasFolder' | 'objectivesFolder' | 'keyResultsFolder' | 'projectsFolder' | 'goalsTemplate' | 'areaTemplate' | 'objectiveTemplate' | 'keyResultTemplate' | 'projectTemplate' | 'inboxFile';

export const PATH_DEFAULTS: Record<PathKey, string> = {
	goalsFile: 'Archives/Dashboards/Goals.md',
	areasFolder: 'Areas/Focus',
	objectivesFolder: 'Pipelines/Goals/Objectives',
	keyResultsFolder: 'Pipelines/Goals/Key Results',
	projectsFolder: 'Pipelines/Goals/Projects',
	goalsTemplate: 'Archives/Templates/Pipelines/Goals/Goals Template.md',
	areaTemplate: 'Archives/Templates/Pipelines/Goals/Area Template.md',
	objectiveTemplate: 'Archives/Templates/Pipelines/Goals/Objective Template.md',
	keyResultTemplate: 'Archives/Templates/Pipelines/Goals/Key Result Template.md',
	projectTemplate: 'Archives/Templates/Pipelines/Goals/Project Template.md',
	inboxFile: 'Resources/Inbox.md',
};

export const PATH_FIELDS: ReadonlyArray<PathKey> = [
	'goalsFile', 'areasFolder', 'objectivesFolder', 'keyResultsFolder', 'projectsFolder',
	'goalsTemplate', 'areaTemplate', 'objectiveTemplate', 'keyResultTemplate', 'projectTemplate',
	'inboxFile',
];

/** Helper: adds a path text field with subdued placeholder. Stores empty string when cleared; consumers resolve via PATH_DEFAULTS. */
function addPathField(
	group: { addSetting: (cb: (s: import('obsidian').Setting) => void) => void },
	name: string,
	desc: string,
	placeholder: string,
	getValue: () => string,
	setValue: (v: string) => Promise<void>,
): void {
	group.addSetting((setting) => {
		setting.setName(name).setDesc(desc).addText((text) => {
			const applyStyle = (v: string) => {
				text.inputEl.style.color = v ? '' : 'var(--text-muted)';
			};
			const current = getValue();
			text.setPlaceholder(placeholder).setValue(current);
			applyStyle(current);
			text.onChange(async (value: string) => {
				await setValue(value);
				applyStyle(value);
			});
		});
	});
}

export class LifeUISettingTab extends PluginSettingTab {
	plugin: LifeUIPlugin;

	constructor(app: App, plugin: LifeUIPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		void this._display();
	}

	private async _display(): Promise<void> {
		const { containerEl } = this;

		containerEl.empty();

		// Folder Paths Group
		const folderGroup = createSettingsGroup(containerEl, 'Folder Paths');

		addPathField(folderGroup, 'Goals file', 'Path to the Goals dashboard file',
			PATH_DEFAULTS.goalsFile,
			() => this.plugin.settings.goalsFile,
			async (v) => { this.plugin.settings.goalsFile = v; await this.plugin.saveSettings(); },
		);

		addPathField(folderGroup, 'Areas folder', 'Folder for Area notes',
			PATH_DEFAULTS.areasFolder,
			() => this.plugin.settings.areasFolder,
			async (v) => { this.plugin.settings.areasFolder = v; await this.plugin.saveSettings(); },
		);

		addPathField(folderGroup, 'Objectives folder', 'Folder for Objective notes',
			PATH_DEFAULTS.objectivesFolder,
			() => this.plugin.settings.objectivesFolder,
			async (v) => { this.plugin.settings.objectivesFolder = v; await this.plugin.saveSettings(); },
		);

		addPathField(folderGroup, 'Key Results folder', 'Folder for Key Result notes',
			PATH_DEFAULTS.keyResultsFolder,
			() => this.plugin.settings.keyResultsFolder,
			async (v) => { this.plugin.settings.keyResultsFolder = v; await this.plugin.saveSettings(); },
		);

		addPathField(folderGroup, 'Projects folder', 'Folder for Project notes',
			PATH_DEFAULTS.projectsFolder,
			() => this.plugin.settings.projectsFolder,
			async (v) => { this.plugin.settings.projectsFolder = v; await this.plugin.saveSettings(); },
		);

		addPathField(folderGroup, 'Inbox file',
			'Path to the inbox note where tasks are appended when no Project is selected. Created automatically if it does not exist.',
			PATH_DEFAULTS.inboxFile,
			() => this.plugin.settings.inboxFile,
			async (v) => { this.plugin.settings.inboxFile = v; await this.plugin.saveSettings(); },
		);

		const tasksInstalled = !!(this.app as AppWithInternalPlugins).plugins?.enabledPlugins?.has('obsidian-tasks-plugin');

		interface TasksStatus { symbol: string; name: string; type: string; }
		let allStatuses: TasksStatus[] = [];
		let onHoldStatuses: TasksStatus[] = [];
		let tasksFormatLabel = 'unknown';
		let tasksReadError = false;
		let tasksSetCreatedDate = false;
		let tasksSetDoneDate = true;
		let tasksSetCancelledDate = true;

		if (tasksInstalled) {
			try {
				const raw2 = await this.app.vault.adapter.read(`${this.app.vault.configDir}/plugins/obsidian-tasks-plugin/data.json`);
				const data2 = JSON.parse(raw2) as Record<string, unknown>;
				const ss2 = data2['statusSettings'] as Record<string, unknown> | undefined;
				allStatuses = [
					...((ss2?.['coreStatuses'] ?? []) as TasksStatus[]),
					...((ss2?.['customStatuses'] ?? []) as TasksStatus[]),
				];
				onHoldStatuses = allStatuses.filter((s: TasksStatus) => s.type === 'ON_HOLD');
				const fmt2 = data2['taskFormat'] as string | undefined;
				tasksFormatLabel = fmt2 === 'dataview'
					? 'Dataview'
					: 'Tasks Emoji Format';
				tasksSetCreatedDate = (data2['setCreatedDate'] as boolean) ?? false;
				tasksSetDoneDate = (data2['setDoneDate'] as boolean) ?? true;
				tasksSetCancelledDate = (data2['setCancelledDate'] as boolean) ?? true;
			} catch {
				tasksReadError = true;
				tasksFormatLabel = 'Could not read \u2014 using LifeUI defaults';
			}
		}

		// Task Format Group
		const taskFormatGroup = createSettingsGroup(containerEl, 'Tasks');

		if (tasksInstalled) {
			taskFormatGroup.addSetting((setting) => {
				setting
					.setName('Task format')
					.setDesc(`Inherited from Obsidian Tasks: ${tasksFormatLabel}.`);
				const fmtExampleEl = setting.descEl.createEl('span');
				fmtExampleEl.setCssProps({ 'display': 'block', 'margin-top': '4px', 'font-family': 'var(--font-monospace)', 'font-size': 'var(--font-ui-small)' });
				fmtExampleEl.textContent = tasksFormatLabel === 'Dataview' ? '[due:: 2026-07-11]' : '📅 2026-07-11';
			});
		} else {
			taskFormatGroup.addSetting((setting) => {
				setting
					.setName('Task format')
					.setDesc('Format used when writing date fields to task lines.')
					.addDropdown(drop => drop
						.addOption('emoji', 'Tasks emoji format')
						.addOption('dataview', 'Dataview')
						.setValue(this.plugin.settings.taskDateFormat)
						.onChange(async (value: string) => {
							this.plugin.settings.taskDateFormat = value as 'emoji' | 'dataview';
							await this.plugin.saveSettings();
							fmtExampleEl.textContent = value === 'dataview' ? '[due:: 2026-07-11]' : '📅 2026-07-11';
							reloadNoteEl.setCssProps({ 'display': 'block' });
						}));
				const fmtExampleEl = setting.descEl.createEl('span');
				fmtExampleEl.setCssProps({ 'display': 'block', 'margin-top': '4px', 'font-family': 'var(--font-monospace)', 'font-size': 'var(--font-ui-small)' });
				fmtExampleEl.textContent = this.plugin.settings.taskDateFormat === 'dataview' ? '[due:: 2026-07-11]' : '📅 2026-07-11';
				const reloadNoteEl = setting.descEl.createEl('span');
				reloadNoteEl.setCssProps({ 'display': 'none', 'margin-top': '6px', 'color': 'var(--color-accent)', 'font-size': 'var(--font-ui-small)' });
				reloadNoteEl.textContent = 'Reload the plugin for this change to take effect.';
			});
		}

		// Task Dates Group
		const taskDatesGroup = createSettingsGroup(containerEl, 'Task Dates');

		if (tasksInstalled) {
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set created date on every added task')
					.setDesc(`Inherited from Obsidian Tasks: ${tasksSetCreatedDate ? 'On' : 'Off'}.`);
			});
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set done date on every completed task')
					.setDesc(`Inherited from Obsidian Tasks: ${tasksSetDoneDate ? 'On' : 'Off'}.`);
			});
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set cancelled date on every cancelled task')
					.setDesc(`Inherited from Obsidian Tasks: ${tasksSetCancelledDate ? 'On' : 'Off'}.`);
			});
		} else {
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set created date on every added task')
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setDesc('Enabling this will add a timestamp \u2795 YYYY-MM-DD before other date values, when a task is created.')
					.addToggle(toggle => toggle
						.setValue(this.plugin.settings.taskSetCreatedDate)
						.onChange(async (value) => {
							this.plugin.settings.taskSetCreatedDate = value;
							await this.plugin.saveSettings();
						}));
			});
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set done date on every completed task')
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setDesc('Enabling this will add a timestamp \u2705 YYYY-MM-DD at the end when a task is toggled to done.')
					.addToggle(toggle => toggle
						.setValue(this.plugin.settings.taskSetDoneDate)
						.onChange(async (value) => {
							this.plugin.settings.taskSetDoneDate = value;
							await this.plugin.saveSettings();
						}));
			});
			taskDatesGroup.addSetting((setting) => {
				setting
					.setName('Set cancelled date on every cancelled task')
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					.setDesc('Enabling this will add a timestamp \u274c YYYY-MM-DD at the end when a task is toggled to cancelled.')
					.addToggle(toggle => toggle
						.setValue(this.plugin.settings.taskSetCancelledDate)
						.onChange(async (value) => {
							this.plugin.settings.taskSetCancelledDate = value;
							await this.plugin.saveSettings();
						}));
			});
		}

		// Task Statuses Group
		const taskGroup = createSettingsGroup(containerEl, 'Task Statuses');

		const formatTasksStatusLabel = (s: TasksStatus) => `[${s.symbol || ' '}] - ${s.name}`;

		if (tasksInstalled) {
			if (tasksReadError) {
				taskGroup.addSetting((setting) => {
					setting.setName('Could not read tasks plugin settings').setDesc('Check that the Obsidian tasks plugin is enabled and has been configured.');
				});
			}

			const directLanes: Array<{ lifeUIName: string; type: string; settingKey: keyof LifeUIPluginSettings }> = [
				{ lifeUIName: 'Prepared',  type: 'TODO',        settingKey: 'taskPreparedTasksSymbol' },
				{ lifeUIName: 'Completed', type: 'DONE',        settingKey: 'taskCompletedTasksSymbol' },
				{ lifeUIName: 'Activated', type: 'IN_PROGRESS', settingKey: 'taskActivatedTasksSymbol' },
				{ lifeUIName: 'Discarded', type: 'CANCELLED',   settingKey: 'taskDiscardedTasksSymbol' },
			];

			taskGroup.addSetting((setting) => {
				setting
					.setName('Task statuses')
					.setDesc('Each status is inherited from the first matching type in your tasks plugin. You can override any value using the dropdowns below.');
			});

			for (const lane of directLanes) {
				const candidates = allStatuses.filter((s: TasksStatus) => s.type === lane.type);
				if (candidates.length === 0) continue;
				const savedVal = this.plugin.settings[lane.settingKey] as string;
				const effectiveVal = candidates.find((s: TasksStatus) => s.symbol === savedVal) ? savedVal : candidates[0]!.symbol;
				if (this.plugin.settings[lane.settingKey] !== effectiveVal) {
					(this.plugin.settings[lane.settingKey] as string) = effectiveVal;
					await this.plugin.saveSettings();
				}
				taskGroup.addSetting((setting) => {
					setting
						.setName(lane.lifeUIName)
						.setDesc(`${lane.type} status used for the ${lane.lifeUIName} lane.`)
						.addDropdown(drop => {
							for (const s of candidates) {
								drop.addOption(s.symbol, formatTasksStatusLabel(s));
							}
							drop.setValue(effectiveVal);
							drop.onChange(async (value: string) => {
								(this.plugin.settings[lane.settingKey] as string) = value;
								await this.plugin.saveSettings();
							});
						});
				});
			}

			const firstOnHold = onHoldStatuses[0];
			const secondOnHold = onHoldStatuses[1];

			if (firstOnHold) {
				const onHoldSymbols = new Set(onHoldStatuses.map((s: TasksStatus) => s.symbol));
				const savedBlockedValid = onHoldSymbols.has(this.plugin.settings.taskBlockedTasksStatusName);
				const savedUnprocessedValid = onHoldSymbols.has(this.plugin.settings.taskUnprocessedTasksStatusName);
				const effectiveBlocked = savedBlockedValid
					? this.plugin.settings.taskBlockedTasksStatusName
					: firstOnHold.symbol;
				const effectiveUnprocessed = secondOnHold
					? (savedUnprocessedValid && this.plugin.settings.taskUnprocessedTasksStatusName !== effectiveBlocked
						? this.plugin.settings.taskUnprocessedTasksStatusName
						: secondOnHold.symbol)
					: firstOnHold.symbol;

				if (this.plugin.settings.taskBlockedTasksStatusName !== effectiveBlocked) {
					this.plugin.settings.taskBlockedTasksStatusName = effectiveBlocked;
					await this.plugin.saveSettings();
				}
				if (this.plugin.settings.taskUnprocessedTasksStatusName !== effectiveUnprocessed) {
					this.plugin.settings.taskUnprocessedTasksStatusName = effectiveUnprocessed;
					await this.plugin.saveSettings();
				}

				let blockedDropdown: import('obsidian').DropdownComponent;
				let unprocessedDropdown: import('obsidian').DropdownComponent | undefined;

				const syncDropdowns = async (changedKey: 'blocked' | 'unprocessed') => {
					if (!unprocessedDropdown || !secondOnHold) return;
					const bVal = this.plugin.settings.taskBlockedTasksStatusName;
					const uVal = this.plugin.settings.taskUnprocessedTasksStatusName;
					if (bVal === uVal) {
						const other = onHoldStatuses.find((s: TasksStatus) => s.symbol !== bVal);
						if (changedKey === 'blocked' && other) {
							this.plugin.settings.taskUnprocessedTasksStatusName = other.symbol;
							unprocessedDropdown.setValue(other.symbol);
							await this.plugin.saveSettings();
						} else if (changedKey === 'unprocessed' && other) {
							this.plugin.settings.taskBlockedTasksStatusName = other.symbol;
							blockedDropdown.setValue(other.symbol);
							await this.plugin.saveSettings();
						}
					}
				};

				taskGroup.addSetting((setting) => {
					setting
						.setName('Blocked')
						// eslint-disable-next-line obsidianmd/ui/sentence-case
						.setDesc('ON_HOLD status used for the blocked lane.')
						.addDropdown(drop => {
							blockedDropdown = drop;
							for (const s of onHoldStatuses) {
								drop.addOption(s.symbol, formatTasksStatusLabel(s));
							}
							drop.setValue(effectiveBlocked);
							drop.onChange(async (value: string) => {
								this.plugin.settings.taskBlockedTasksStatusName = value;
								await this.plugin.saveSettings();
								await syncDropdowns('blocked');
							});
						});
				});

				if (secondOnHold) {
					taskGroup.addSetting((setting) => {
						setting
							.setName('Unprocessed')
							// eslint-disable-next-line obsidianmd/ui/sentence-case
							.setDesc('ON_HOLD status used for the unprocessed lane.')
							.addDropdown(drop => {
								unprocessedDropdown = drop;
								for (const s of onHoldStatuses) {
									drop.addOption(s.symbol, formatTasksStatusLabel(s));
								}
								drop.setValue(effectiveUnprocessed);
								drop.onChange(async (value: string) => {
									this.plugin.settings.taskUnprocessedTasksStatusName = value;
									await this.plugin.saveSettings();
									await syncDropdowns('unprocessed');
								});
							});
					});
				} else {
					taskGroup.addSetting((setting) => {
						// eslint-disable-next-line obsidianmd/ui/sentence-case
						setting.setName('Unprocessed').setDesc('No second ON_HOLD status defined in tasks plugin. Add one to enable this lane.');
						setting.descEl.setCssProps({ 'color': 'var(--color-accent)' });
					});
				}
			} else {
				taskGroup.addSetting((setting) => {
					// eslint-disable-next-line obsidianmd/ui/sentence-case
					setting.setName('Blocked / unprocessed').setDesc('No ON_HOLD statuses defined in the tasks plugin. Add at least one to enable these lanes.');
					setting.descEl.setCssProps({ 'color': 'var(--color-accent)' });
				});
			}
		} else {
			const laneFields: Array<{ name: string; desc: string; defaultVal: string; key: keyof LifeUIPluginSettings }> = [
				{ name: 'Unprocessed', desc: 'Checkbox character for the unprocessed lane.', defaultVal: '_', key: 'taskSymbolUnprocessed' },
				{ name: 'Blocked',     desc: 'Checkbox character for the blocked lane.',     defaultVal: '\\', key: 'taskSymbolBlocked' },
				{ name: 'Prepared',    desc: 'Checkbox character for the prepared lane.',    defaultVal: ' ', key: 'taskSymbolPrepared' },
				{ name: 'Activated',   desc: 'Checkbox character for the activated lane.',   defaultVal: '/', key: 'taskSymbolActivated' },
				{ name: 'Completed',   desc: 'Checkbox character for the completed lane.',   defaultVal: 'x', key: 'taskSymbolCompleted' },
				{ name: 'Discarded',   desc: 'Checkbox character for the discarded lane.',   defaultVal: '-', key: 'taskSymbolDiscarded' },
			];
			const errorEls = new Map<keyof LifeUIPluginSettings, HTMLElement>();
			const validateSymbols = () => {
				const values = laneFields.map((f) => this.plugin.settings[f.key] as string || f.defaultVal);
				const seen = new Set<string>();
				let hasDupe = false;
				for (const v of values) {
					if (seen.has(v)) { hasDupe = true; break; }
					seen.add(v);
				}
				for (const [key, el] of errorEls) {
					const dupeKeys = hasDupe
						? laneFields.filter((f) => values.filter((v) => v === (this.plugin.settings[f.key] as string || f.defaultVal)).length > 1).map((f) => f.key)
						: [];
					el.setCssProps({ 'display': dupeKeys.includes(key) ? '' : 'none' });
				}
				return !hasDupe;
			};
			for (const field of laneFields) {
				taskGroup.addSetting((setting) => {
					setting.setName(field.name).setDesc(field.desc).addText((text) => {
						text.setPlaceholder(field.defaultVal)
							.setValue(this.plugin.settings[field.key] as string)
							.onChange(async (value) => {
								(this.plugin.settings[field.key] as string) = value.length === 0 ? '' : value.charAt(0);
								await this.plugin.saveSettings();
								text.inputEl.setCssProps({ 'color': !(this.plugin.settings[field.key] as string) || this.plugin.settings[field.key] === field.defaultVal ? 'var(--text-muted)' : '' });
								validateSymbols();
							});
						text.inputEl.maxLength = 1;
						text.inputEl.setCssProps({ 'color': !(this.plugin.settings[field.key] as string) || this.plugin.settings[field.key] === field.defaultVal ? 'var(--text-muted)' : '' });
					});
					const errorEl = setting.settingEl.createDiv({ cls: 'lifeui-settings-error' });
					errorEl.textContent = 'Duplicate \u2014 each status must have a unique character.';
					errorEl.setCssProps({ 'display': 'none' });
					errorEls.set(field.key, errorEl);
				});
			}
		}

		// Template Paths Group
		const templateGroup = createSettingsGroup(containerEl, 'Template Paths');

		addPathField(templateGroup, 'Goals template', 'Optional template file for Goals notes',
			PATH_DEFAULTS.goalsTemplate,
			() => this.plugin.settings.goalsTemplate,
			async (v) => { this.plugin.settings.goalsTemplate = v; await this.plugin.saveSettings(); },
		);

		addPathField(templateGroup, 'Area template', 'Optional template file for Area notes',
			PATH_DEFAULTS.areaTemplate,
			() => this.plugin.settings.areaTemplate,
			async (v) => { this.plugin.settings.areaTemplate = v; await this.plugin.saveSettings(); },
		);

		addPathField(templateGroup, 'Objective template', 'Optional template file for Objective notes',
			PATH_DEFAULTS.objectiveTemplate,
			() => this.plugin.settings.objectiveTemplate,
			async (v) => { this.plugin.settings.objectiveTemplate = v; await this.plugin.saveSettings(); },
		);

		addPathField(templateGroup, 'Key Result template', 'Optional template file for Key Result notes',
			PATH_DEFAULTS.keyResultTemplate,
			() => this.plugin.settings.keyResultTemplate,
			async (v) => { this.plugin.settings.keyResultTemplate = v; await this.plugin.saveSettings(); },
		);

		addPathField(templateGroup, 'Project template', 'Optional template file for Project notes',
			PATH_DEFAULTS.projectTemplate,
			() => this.plugin.settings.projectTemplate,
			async (v) => { this.plugin.settings.projectTemplate = v; await this.plugin.saveSettings(); },
		);
	}
}
