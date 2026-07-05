/* eslint-disable obsidianmd/ui/sentence-case */
import type LifeUIPlugin from '../main';
import { createAreaCommand } from './create-area';
import { createKeyResultCommand } from './create-key-result';
import { createObjectiveCommand } from './create-objective';
import { createProjectCommand } from './create-project';
import { createOrOpenGoals } from './create-goals';

export function registerCreationCommands(plugin: LifeUIPlugin): void {
	plugin.addCommand({
		id: 'create-or-open-goals',
		name: 'Create or open Goals',
		callback: () => void createOrOpenGoals(plugin),
	});

	plugin.addCommand({
		id: 'create-area',
		name: 'Create Area',
		callback: () => createAreaCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-objective',
		name: 'Create Objective',
		callback: () => createObjectiveCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-key-result',
		name: 'Create Key Result',
		callback: () => createKeyResultCommand(plugin),
	});

	plugin.addCommand({
		id: 'create-project',
		name: 'Create Project',
		callback: () => createProjectCommand(plugin),
	});
}
