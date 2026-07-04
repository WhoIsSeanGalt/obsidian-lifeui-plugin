import { Plugin, TFile } from 'obsidian';

// Progress bar types based on PRD §3 Feature 2
type ProgressType = 'manual-kr' | 'auto-kr' | 'objective' | 'project' | 'area' | 'goals' | 'error';

interface ProgressData {
	type: ProgressType;
	progress: number;
	target: number;
	direction: 'up' | 'down';
	status?: string;
	children?: any[];
	error?: string;
}

export function createProgressProcessor(plugin: Plugin) {
	return async (source: string, el: HTMLElement, ctx: any) => {
		// Get the host note information
		const file = ctx.sourcePath ? plugin.app.vault.getAbstractFileByPath(ctx.sourcePath) : null;
		if (!file || !(file instanceof TFile)) {
			renderError(el, 'Could not find the host note');
			return;
		}

		const fileCache = plugin.app.metadataCache.getFileCache(file);
		
		if (!fileCache?.frontmatter) {
			renderError(el, 'No frontmatter found in this note');
			return;
		}

		const frontmatter = fileCache.frontmatter;
		const objectType = frontmatter.object as string;
		
		// Dispatch based on object type per PRD §3 Feature 2
		const progressData = getProgressData(plugin, objectType, file.path, frontmatter);
		
		// Render the progress bar
		renderProgressBar(el, progressData);
		
		// Set up live updates with debounced listener
		setupLiveUpdates(plugin, file.path, el, ctx);
	};
}

function getProgressData(plugin: Plugin, objectType: string, filePath: string, frontmatter: any): ProgressData {
	switch (objectType) {
		case 'key-result':
			return getKeyResultProgress(frontmatter);
		case 'objective':
			return getObjectiveProgress(plugin, frontmatter, filePath);
		case 'project':
			return getProjectProgress(plugin, frontmatter, filePath);
		case 'area':
		case 'goals':
			return {
				type: 'error',
				progress: 0,
				target: 0,
				direction: 'up' as const,
				error: `Progress bars are not supported for ${objectType} notes`
			};
		default:
			return {
				type: 'error',
				progress: 0,
				target: 0,
				direction: 'up' as const,
				error: `Unknown object type: ${objectType}`
			};
	}
}

function getKeyResultProgress(frontmatter: any): ProgressData {
	const tracking = frontmatter.tracking as string;
	
	if (tracking === 'manual') {
		return {
			type: 'manual-kr',
			progress: Number(frontmatter.progress) || 0,
			target: Number(frontmatter.target) || 100,
			direction: frontmatter.direction as 'up' | 'down' || 'up'
		};
	} else if (tracking === 'auto') {
		// Auto KR: task rollup - will be implemented with task parsing
		return {
			type: 'auto-kr',
			progress: 0, // Will be calculated from tasks
			target: 0, // Will be calculated from tasks
			direction: frontmatter.direction as 'up' | 'down' || 'up'
		};
	} else {
		return {
			type: 'error',
			progress: 0,
			target: 0,
			direction: 'up' as const,
			error: 'Key result must have tracking mode set to "manual" or "auto"'
		};
	}
}

function getObjectiveProgress(plugin: Plugin, frontmatter: any, filePath: string): ProgressData {
	// Objective: KR status count
	// Find all KR notes that have this objective as parent
	const krNotes = findChildNotes(plugin, filePath, 'key-result');
	
	const completedCount = krNotes.filter(note => 
		note.frontmatter.status === 'done'
	).length;
	
	return {
		type: 'objective',
		progress: completedCount,
		target: krNotes.length,
		direction: 'up' as const
	};
}

function getProjectProgress(plugin: Plugin, frontmatter: any, filePath: string): ProgressData {
	// Project: task count
	// Parse tasks in the note body
	const file = plugin.app.vault.getAbstractFileByPath(filePath);
	if (!file) {
		return {
			type: 'error',
			progress: 0,
			target: 0,
			direction: 'up' as const,
			error: 'Could not read file content'
		};
	}
	
	// For now, return a placeholder - task parsing will be implemented
	return {
		type: 'project',
		progress: 0, // Will be calculated from tasks
		target: 0, // Will be calculated from tasks
		direction: 'up' as const
	};
}

function findChildNotes(plugin: Plugin, parentPath: string, childType: string): Array<{path: string, frontmatter: any}> {
	const children: Array<{path: string, frontmatter: any}> = [];
	const parentFile = plugin.app.metadataCache.getFirstLinkpathDest(parentPath, parentPath);
	
	if (!parentFile) return children;
	
	// Get the parent note's basename for wikilink matching
	const parentBasename = parentFile.basename;
	
	// Search through all files to find children
	const allFiles = plugin.app.vault.getFiles();
	for (const file of allFiles) {
		const cache = plugin.app.metadataCache.getFileCache(file);
		if (cache?.frontmatter?.object === childType) {
			const parent = cache.frontmatter.parent as string;
			if (parent && parent.includes(`[[${parentBasename}]]`)) {
				children.push({
					path: file.path,
					frontmatter: cache.frontmatter
				});
			}
		}
	}
	
	return children;
}

function renderProgressBar(el: HTMLElement, data: ProgressData) {
	el.empty();
	
	if (data.type === 'error') {
		renderError(el, data.error || 'Unknown error');
		return;
	}
	
	const container = el.createDiv({ cls: 'lifeui-progress-container' });
	
	// Progress percentage - invert for down direction
	let percentage: number;
	if (data.direction === 'down') {
		// For down direction: lower is better, so invert the calculation
		percentage = data.target > 0 ? ((data.target - data.progress) / data.target) * 100 : 0;
	} else {
		// For up direction: higher is better, normal calculation
		percentage = data.target > 0 ? (data.progress / data.target) * 100 : 0;
	}
	
	const clampedPercentage = Math.max(0, Math.min(100, percentage));
	
	// Create progress bar
	const progressBar = container.createDiv({ cls: 'lifeui-progress-bar' });
	progressBar.setAttribute('role', 'progressbar');
	progressBar.setAttribute('aria-valuenow', Math.round(clampedPercentage).toString());
	progressBar.setAttribute('aria-valuemin', '0');
	progressBar.setAttribute('aria-valuemax', '100');
	progressBar.setAttribute('aria-label', `Progress: ${Math.round(clampedPercentage)}%`);
	progressBar.setAttribute('data-direction', data.direction);
	
	// Progress fill
	const progressFill = progressBar.createDiv({ cls: 'lifeui-progress-fill' });
	progressFill.style.width = `${clampedPercentage}%`;
	
	// Progress text
	const progressText = container.createDiv({ cls: 'lifeui-progress-text' });
	progressText.textContent = `${data.progress} / ${data.target} (${Math.round(clampedPercentage)}%)`;
	
	// Add type-specific styling
	progressBar.addClass(`lifeui-progress-${data.type}`);
}

function renderError(el: HTMLElement, message: string) {
	const errorEl = el.createDiv({ cls: 'lifeui-error-notice' });
	errorEl.setAttribute('aria-live', 'polite');
	errorEl.createSpan({ cls: 'lifeui-error-icon', text: '⚠️' });
	errorEl.createSpan({ cls: 'lifeui-error-text', text: message });
}

function setupLiveUpdates(plugin: Plugin, filePath: string, el: HTMLElement, ctx: any) {
	let timeoutId: NodeJS.Timeout;
	
	const debouncedUpdate = () => {
		if (timeoutId) clearTimeout(timeoutId);
		timeoutId = setTimeout(async () => {
			// Re-render the progress bar
			const file = plugin.app.vault.getAbstractFileByPath(filePath);
			if (!file || !(file instanceof TFile)) return;
			
			const fileCache = plugin.app.metadataCache.getFileCache(file);
			if (!fileCache?.frontmatter) return;
			
			const frontmatter = fileCache.frontmatter;
			const objectType = frontmatter.object as string;
			const progressData = getProgressData(plugin, objectType, filePath, frontmatter);
			renderProgressBar(el, progressData);
		}, 300); // 300ms debounce per PRD §4
	};
	
	// Register listeners for metadata changes and file modifications
	const metadataListener = plugin.app.metadataCache.on('changed', (file) => {
		if (file.path === filePath) {
			debouncedUpdate();
		}
	});
	
	const vaultListener = plugin.app.vault.on('modify', (file) => {
		if (file.path === filePath) {
			debouncedUpdate();
		}
	});
	
	// Note: Cleanup will be handled when the plugin unloads
	// Codeblock processors don't have individual cleanup mechanisms
}
