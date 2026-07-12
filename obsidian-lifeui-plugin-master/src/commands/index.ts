/* eslint-disable obsidianmd/ui/sentence-case */
import type LifeUIPlugin from '../main';
import { MarkdownView, TFile } from 'obsidian';
import { createAreaCommand } from './create-area';
import { createKeyResultCommand } from './create-key-result';
import { createObjectiveCommand } from './create-objective';
import { createProjectCommand } from './create-project';
import { createOrOpenGoals } from './create-goals';
import { getOrCreateInboxFile, openNewTaskWizard } from '../tasks/task-wizard';
import { openTaskEditModal } from '../tasks/task-edit-modal';

export function registerCreationCommands(plugin: LifeUIPlugin): void {
	plugin.addCommand({
		id: 'create-or-open-goals',
		name: 'Create or open Goals',
		callback: () => void createOrOpenGoals(plugin),
	});

	plugin.addCommand({
		id: 'create-area',
		name: 'New Area',
		callback: () => createAreaCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-objective',
		name: 'New Objective',
		callback: () => createObjectiveCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-key-result',
		name: 'New Key Result',
		callback: () => createKeyResultCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-project',
		name: 'New Project',
		callback: () => createProjectCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-task',
		name: 'New Task',
		callback: async () => {
			const file = plugin.app.workspace.getActiveFile();
			if (file && file instanceof TFile) {
				await openNewTaskWizard(plugin, file, true);
			} else {
				const inbox = await getOrCreateInboxFile(plugin);
				await openNewTaskWizard(plugin, inbox, true);
			}
		},
	});

	plugin.addCommand({
		id: 'edit-task',
		name: 'Edit Task',
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
			if (!view?.file) return false;
			const editor = view.editor;
			const lineNumber = editor.getCursor().line;
			const line = editor.getLine(lineNumber);
			if (!/^\s*-\s*\[[^\]]*\]/.test(line)) return false;
			if (!checking) void openTaskEditModal(plugin, view.file, lineNumber);
			return true;
		},
	});
}
