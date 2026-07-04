// Progress bar styles using Obsidian native CSS variables per PRD §4

export const progressStyles = `
/* LifeUI Progress Bar Styles */
.lifeui-progress-container {
	margin: 12px 0;
}

.lifeui-progress-bar {
	width: 100%;
	height: 8px;
	background-color: var(--background-modifier-border);
	border-radius: 4px;
	overflow: hidden;
	position: relative;
	transition: background-color 0.2s ease;
}

.lifeui-progress-fill {
	height: 100%;
	background-color: var(--interactive-accent);
	border-radius: 4px;
	transition: width 0.3s ease, background-color 0.2s ease;
	position: relative;
}

.lifeui-progress-text {
	font-size: 12px;
	color: var(--text-muted);
	margin-top: 4px;
	text-align: center;
	font-family: var(--font-interface);
}

/* Type-specific progress bar colors */
.lifeui-progress-manual-kr .lifeui-progress-fill {
	background-color: var(--color-blue);
}

.lifeui-progress-auto-kr .lifeui-progress-fill {
	background-color: var(--color-green);
}

.lifeui-progress-objective .lifeui-progress-fill {
	background-color: var(--color-purple);
}

.lifeui-progress-project .lifeui-progress-fill {
	background-color: var(--color-orange);
}

/* Direction-based styling */
.lifeui-progress-bar[data-direction="down"] .lifeui-progress-fill {
	background-color: var(--color-red);
}

/* Error notice styles */
.lifeui-error-notice {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 8px 12px;
	background-color: var(--background-modifier-error-rgb);
	border: 1px solid var(--background-modifier-error);
	border-radius: 4px;
	color: var(--text-error);
	font-size: 12px;
	margin: 8px 0;
}

.lifeui-error-icon {
	font-size: 14px;
	flex-shrink: 0;
}

.lifeui-error-text {
	font-family: var(--font-interface);
	line-height: 1.3;
}

/* Mobile responsive adjustments */
@media (max-width: 768px) {
	.lifeui-progress-container {
		margin: 16px 0;
		padding: 8px;
		border: 1px solid var(--background-modifier-border);
		border-radius: 6px;
		background: var(--background-primary);
	}
	
	.lifeui-progress-bar {
		height: 16px;
		border: 2px solid var(--background-modifier-border);
	}
	
	.lifeui-progress-fill {
		min-height: 12px;
	}
	
	.lifeui-progress-text {
		font-size: 14px;
		margin-top: 8px;
		font-weight: 500;
		color: var(--text-normal);
	}
	
	.lifeui-error-notice {
		font-size: 14px;
		padding: 8px 12px;
		border-width: 2px;
	}
}

/* Extra small mobile */
@media (max-width: 480px) {
	.lifeui-progress-bar {
		height: 14px;
	}
	
	.lifeui-progress-text {
		font-size: 13px;
		margin-top: 6px;
	}
}

/* Focus and accessibility */
.lifeui-progress-bar:focus {
	outline: 2px solid var(--interactive-accent);
	outline-offset: 2px;
}

/* High contrast mode support */
@media (prefers-contrast: high) {
	.lifeui-progress-bar {
		border: 1px solid var(--text-normal);
	}
	
	.lifeui-progress-fill {
		border: 1px solid var(--text-normal);
	}
}

/* Reduced motion support */
@media (prefers-reduced-motion: reduce) {
	.lifeui-progress-fill,
	.lifeui-progress-bar {
		transition: none;
	}
}
`;

// Function to inject styles into the document
export function injectProgressStyles() {
	// Check if styles already exist
	if (document.getElementById('lifeui-progress-styles')) {
		return;
	}
	
	try {
		const styleEl = document.createElement('style');
		styleEl.id = 'lifeui-progress-styles';
		styleEl.textContent = progressStyles;
		
		// Try to append to head first
		if (document.head) {
			document.head.appendChild(styleEl);
		} else if (document.documentElement) {
			// Fallback for mobile
			document.documentElement.appendChild(styleEl);
		}
		
		console.log('LifeUI progress styles injected successfully');
	} catch (error) {
		console.warn('Failed to inject LifeUI progress styles:', error);
	}
}
