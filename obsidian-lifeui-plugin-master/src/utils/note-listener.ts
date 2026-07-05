import { App, TFile } from 'obsidian';

type RendererCallback = () => void;

interface NoteListenerEntry {
	callbacks: Set<RendererCallback>;
	metaRef: ReturnType<App['metadataCache']['on']>;
	vaultRef: ReturnType<App['vault']['on']>;
	deleteRef: ReturnType<App['vault']['on']>;
	timerId: ReturnType<typeof setTimeout> | null;
}

/**
 * Shared note-level debounced listener registry.
 *
 * PRD §4: When multiple lifeui-kanban or lifeui-progress codeblocks exist in the
 * same note they share a single debounced listener keyed by the host note's file
 * path. On each debounced fire the listener iterates all registered renderer
 * callbacks and re-renders them together. Each renderer callback is unregistered
 * individually on codeblock unload. When the host note is deleted the note-level
 * listener and all callbacks for that file path are unregistered immediately.
 *
 * Dependency tracking: a host note (e.g. a KR) can declare that changes to a
 * dependency file (e.g. a linked Project) should also trigger its re-render.
 * depMap: depFilePath → Set<hostFilePath>
 */
export class NoteListenerRegistry {
	private readonly entries = new Map<string, NoteListenerEntry>();

	/** depFilePath → set of host file paths that depend on it */
	private readonly depMap = new Map<string, Set<string>>();
	private depVaultRef: ReturnType<App['vault']['on']> | null = null;
	private depMetaRef: ReturnType<App['metadataCache']['on']> | null = null;

	constructor(private readonly app: App) {}

	/**
	 * Register a renderer callback for the given file path.
	 * Returns an unregister function — call it from the codeblock's cleanup / ctx.addChild teardown.
	 */
	register(filePath: string, callback: RendererCallback): () => void {
		if (!this.entries.has(filePath)) {
			this.entries.set(filePath, this.createEntry(filePath));
		}

		const entry = this.entries.get(filePath)!;
		entry.callbacks.add(callback);

		return () => this.unregister(filePath, callback);
	}

	/**
	 * Declare that changes to `depPath` should fire re-renders for `hostPath`.
	 * Call this after computing which child notes a codeblock depends on.
	 * Replaces the full dependency set for hostPath on each call.
	 */
	setDependencies(hostPath: string, depPaths: string[]): void {
		// Remove hostPath from any existing dep entries
		for (const [, hosts] of this.depMap) {
			hosts.delete(hostPath);
		}

		for (const dep of depPaths) {
			if (!this.depMap.has(dep)) {
				this.depMap.set(dep, new Set());
			}
			this.depMap.get(dep)!.add(hostPath);
		}

		this.ensureDepListeners();
	}

	private ensureDepListeners(): void {
		if (this.depVaultRef !== null) return;

		this.depVaultRef = this.app.vault.on('modify', (file) => {
			this.fireHostsForDep(file.path);
		});

		this.depMetaRef = this.app.metadataCache.on('changed', (file: TFile) => {
			this.fireHostsForDep(file.path);
		});
	}

	private fireHostsForDep(depPath: string): void {
		const hosts = this.depMap.get(depPath);
		if (!hosts) return;
		for (const hostPath of hosts) {
			this.fireEntry(hostPath);
		}
	}

	private fireEntry(filePath: string): void {
		const entry = this.entries.get(filePath);
		if (!entry) return;
		if (entry.timerId !== null) clearTimeout(entry.timerId);
		entry.timerId = setTimeout(() => {
			entry.timerId = null;
			for (const cb of entry.callbacks) {
				try { cb(); } catch { /* swallow per-renderer errors */ }
			}
		}, 300);
	}

	private createEntry(filePath: string): NoteListenerEntry {
		const fire = () => this.fireEntry(filePath);

		const metaRef = this.app.metadataCache.on('changed', (file: TFile) => {
			if (file.path === filePath) fire();
		});

		const vaultRef = this.app.vault.on('modify', (file) => {
			if (file.path === filePath) fire();
		});

		const deleteRef = this.app.vault.on('delete', (file) => {
			if (file.path === filePath) this.teardownEntry(filePath);
		});

		return { callbacks: new Set(), metaRef, vaultRef, deleteRef, timerId: null };
	}

	private unregister(filePath: string, callback: RendererCallback): void {
		const entry = this.entries.get(filePath);
		if (!entry) return;
		entry.callbacks.delete(callback);
		if (entry.callbacks.size === 0) this.teardownEntry(filePath);
	}

	private teardownEntry(filePath: string): void {
		const entry = this.entries.get(filePath);
		if (!entry) return;
		if (entry.timerId !== null) clearTimeout(entry.timerId);
		this.app.metadataCache.offref(entry.metaRef);
		this.app.vault.offref(entry.vaultRef);
		this.app.vault.offref(entry.deleteRef);
		this.entries.delete(filePath);
		// Clean up dep map entries for this host
		for (const [, hosts] of this.depMap) {
			hosts.delete(filePath);
		}
	}

	/** Call from Plugin.onunload() to release all listeners. */
	teardownAll(): void {
		for (const filePath of [...this.entries.keys()]) {
			this.teardownEntry(filePath);
		}
		this.depMap.clear();
		if (this.depVaultRef !== null) {
			this.app.vault.offref(this.depVaultRef);
			this.depVaultRef = null;
		}
		if (this.depMetaRef !== null) {
			this.app.metadataCache.offref(this.depMetaRef);
			this.depMetaRef = null;
		}
	}
}
