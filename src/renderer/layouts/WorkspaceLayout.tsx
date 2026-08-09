import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FolderKanban, Terminal } from "lucide-react";
import { useFocusRegion } from "@/hooks/use-focus-region";
import { TERMINAL_DOCK_REGION_ID } from "@/lib/focus-regions";
import { focusFirstTarget, moveFocus } from "@/lib/focus-navigation";
import type { NavDirection } from "@/lib/spatial-navigation";
import { ActivityBar } from "@/components/sidebar/ActivityBar";
import { SidebarShell } from "@/components/sidebar/SidebarShell";
import { RightSidebar } from "@/components/sidebar/RightSidebar";
import { PaneRenderer } from "@/components/workspace/PaneRenderer";
import { PaneDndProvider } from "@/hooks/use-pane-dnd";
import { StatusBar } from "@/components/StatusBar";
import { CreateSnapshotModal } from "@/components/CreateSnapshotModal";
import { CommandPalette } from "@/components/CommandPalette";
import { CommandHistoryModal } from "@/components/CommandHistoryModal";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useSidebarView } from "@/hooks/use-sidebar-view";
import { useAddFolder } from "@/hooks/use-add-folder";
import { hasFolderPath } from "@/sidebar-views";
import { settingsPath } from "@/pages/settings/settings-categories";
import type { SidebarViewId } from "@/types/settings";
import {
	ResizablePanelGroup,
	ResizablePanel,
	ResizableHandle,
} from "@/components/ui/resizable";
import {
	useFolders,
	useActiveFolder,
	useActiveFolderId,
	useFolderActions,
	useFoldersLoaded,
} from "@/stores/folder-store";
import {
	useActiveTerminal,
	useActiveTerminalId,
} from "@/stores/terminal-store";
import { useFileExplorerStore } from "@/stores/file-explorer-store";
import { useEditorStore } from "@/stores/editor-store";
import { useCommandHistoryStore } from "@/stores/command-history-store";
import {
	useWorkspaceStore,
	useActiveTab,
	usePaneRoot,
	useFullscreenPaneId,
	findPaneById,
	editorTabId,
	getActiveFilePathFromTree,
	browserTabId,
} from "@/stores/workspace-store";
import { useBrowserSessionStore } from "@/stores/browser-session-store";
import { TerminalPanel } from "@/components/terminal-panel/TerminalPanel";
import { useCreatePanelTerminal } from "@/hooks/use-panel-terminal";
import {
	useTerminalPanelStore,
	useTerminalPanelVisible,
	TERMINAL_PANEL_MIN_HEIGHT,
	TERMINAL_PANEL_MAX_HEIGHT,
} from "@/stores/terminal-panel-store";
import { useCreateSnapshot, useSnapshotLoader } from "@/hooks/use-snapshots";
import { useRecentCommandsLoader } from "@/hooks/use-recent-commands";
import {
	useCommandHistoryLoader,
	useAddCommand,
	useCommandHistory,
	useAllCommandHistory,
} from "@/hooks/use-command-history";
import {
	filesystemApi,
	windowApi,
	keyboardApi,
	terminalApi,
	persistenceApi,
} from "@/lib/api";
import {
	useKeyboardShortcutsStore,
	resolveShortcut,
	cancelPendingChord,
	formatKeyForDisplay,
	matchesShortcut,
	parseChords,
} from "@/stores/keyboard-shortcuts-store";
import { isMac } from "@/lib/platform";
import {
	useAppSettings,
	useTerminalFontSize,
} from "@/stores/app-settings-store";
import {
	useUpdateAppSetting,
	useUpdatePanelVisibility,
	waitForPendingAppSettingsPersistence,
} from "@/hooks/use-app-settings";
import { useFileWatcher } from "@/hooks/use-file-watcher";
import { useEditorPersistence } from "@/hooks/use-editor-persistence";
import { useAgentPersistence } from "@/hooks/use-agent-persistence";
import { DEFAULT_APP_SETTINGS } from "@/types/settings";
import { toast } from "sonner";
import { TitleBar } from "@/components/TitleBar";

const FOCUS_DIRECTION_BY_SHORTCUT: Record<string, NavDirection> = {
	focusRegionLeft: "left",
	focusRegionDown: "down",
	focusRegionUp: "up",
	focusRegionRight: "right",
};

function getShortcutTargetContext(target: EventTarget | null): {
	isInEditor: boolean;
	isInTerminal: boolean;
	isInInput: boolean;
} {
	const element = target instanceof HTMLElement ? target : document.body;
	const isInEditor = !!(
		element.closest(".monaco-editor") || element.closest(".bn-editor")
	);
	const isInTerminal = !!element.closest(".xterm");
	const isInInput =
		!isInTerminal &&
		(element.tagName === "INPUT" ||
			element.tagName === "TEXTAREA" ||
			element.isContentEditable ||
			!!element.closest('[contenteditable="true"]'));

	return { isInEditor, isInTerminal, isInInput };
}

export default function WorkspaceLayout(): React.JSX.Element {
	const location = useLocation();
	const navigate = useNavigate();
	const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
	const [isShortcutMenuOpen, setIsShortcutMenuOpen] = useState(false);
	const [isCreateSnapshotModalOpen, setIsCreateSnapshotModalOpen] =
		useState(false);
	const [dirtyCloseFilePath, setDirtyCloseFilePath] = useState<string | null>(
		null,
	);
	const [isCommandHistoryOpen, setIsCommandHistoryOpen] = useState(false);
	const [isAppCloseDialogOpen, setIsAppCloseDialogOpen] = useState(false);
	const [appCloseDirtyCount, setAppCloseDirtyCount] = useState(0);

	const isLoaded = useFoldersLoaded();
	const folders = useFolders();
	const activeFolder = useActiveFolder();
	const activeFolderId = useActiveFolderId();
	const {
		selectFolder,
		updateFolder,
		deleteFolder,
		archiveFolder,
		restoreFolder,
		reorderFolders,
	} = useFolderActions();

	const addFolderFromPicker = useAddFolder();

	const activeTerminal = useActiveTerminal();
	const activeTerminalId = useActiveTerminalId();
	const createPanelTerminal = useCreatePanelTerminal();

	// Sidebar: one activity-bar-selected tool view, shown when the sidebar is open
	const {
		views: sidebarViews,
		activeView: activeSidebarView,
		isOpen: isSidebarVisible,
		switchTo: switchSidebarView,
		selectView: selectSidebarView,
		toggleSidebar,
	} = useSidebarView();
	// Tool views are scoped to a directory on disk, so a folder without a path
	// shows no sidebar — the activity bar must not claim otherwise.
	const isSidebarShowing =
		isSidebarVisible && !!activeFolder && hasFolderPath(activeFolder);
	const isRightSidebarVisible = useAppSettings().rightSidebarVisible;
	const isTerminalPanelVisible = useTerminalPanelVisible();
	const terminalPanelHeight = useTerminalPanelStore((state) => state.height);
	const terminalDockRef = useRef<HTMLDivElement | null>(null);

	const registerTerminalDockRegion = useFocusRegion(
		TERMINAL_DOCK_REGION_ID,
		useCallback((): boolean => {
			const dock = terminalDockRef.current;
			return dock ? focusFirstTarget(dock) : false;
		}, []),
	);

	// The dock element is already held for imperative resizing, so one callback
	// feeds both rather than adding a second wrapper element.
	const attachTerminalDock = useCallback(
		(element: HTMLDivElement | null): void => {
			terminalDockRef.current = element;
			registerTerminalDockRegion(element);
		},
		[registerTerminalDockRegion],
	);

	// Drag the top edge of the terminal dock to resize it. The height is applied
	// imperatively to the dock element during the drag (no state update, so
	// neither this large component nor localStorage churns per pointer frame) and
	// committed to the store once on release.
	const handleTerminalDockResizeMouseDown = useCallback(
		(e: React.MouseEvent): void => {
			e.preventDefault();
			const startY = e.clientY;
			const startHeight = useTerminalPanelStore.getState().height;
			let latestHeight = startHeight;
			const onMove = (ev: MouseEvent): void => {
				// Dragging up (smaller clientY) grows the dock.
				latestHeight = Math.min(
					TERMINAL_PANEL_MAX_HEIGHT,
					Math.max(TERMINAL_PANEL_MIN_HEIGHT, startHeight + (startY - ev.clientY)),
				);
				if (terminalDockRef.current) {
					terminalDockRef.current.style.height = `${latestHeight}px`;
				}
			};
			const onEnd = (): void => {
				window.removeEventListener("mousemove", onMove);
				window.removeEventListener("mouseup", onEnd);
				window.removeEventListener("blur", onEnd);
				document.body.style.userSelect = "";
				useTerminalPanelStore.getState().setHeight(latestHeight);
			};
			document.body.style.userSelect = "none";
			window.addEventListener("mousemove", onMove);
			window.addEventListener("mouseup", onEnd);
			// Release if the window loses focus mid-drag so listeners don't leak.
			window.addEventListener("blur", onEnd);
		},
		[],
	);
	const activeTab = useActiveTab();
	const fullscreenPaneId = useFullscreenPaneId();
	const paneRoot = usePaneRoot();
	const fullscreenPane = useMemo(() => {
		if (!fullscreenPaneId) return null;
		const pane = findPaneById(paneRoot, fullscreenPaneId);
		return pane?.type === "leaf" ? pane : null;
	}, [fullscreenPaneId, paneRoot]);
	const prevFolderIdRef = useRef<string>("");
	const watchedRootPathRef = useRef<string | null>(null);
	const folderSwitchRequestIdRef = useRef(0);

	// File watcher hook
	useFileWatcher();

	// Sync file explorer root path and register folder root watcher when folder changes
	useEffect(() => {
		const nextRootPathCandidate = activeFolder?.path;
		if (
			!activeFolder ||
			typeof nextRootPathCandidate !== "string" ||
			nextRootPathCandidate === ""
		) {
			// Folder removed or has no path — clear explorer root and unwatch
			useFileExplorerStore.getState().setRootPath("");
			if (watchedRootPathRef.current) {
				filesystemApi.unwatchDirectory(watchedRootPathRef.current);
				watchedRootPathRef.current = null;
			}
			prevFolderIdRef.current = activeFolderId;
			return;
		}
		if (activeFolderId === prevFolderIdRef.current) {
			return;
		}

		const nextRootPath = nextRootPathCandidate;

		const switchRequestId = ++folderSwitchRequestIdRef.current;
		const previousWatchedRoot = watchedRootPathRef.current;

		let cancelled = false;

		async function applyFolderSwitch(): Promise<void> {
			try {
				const watchResult = await filesystemApi.watchDirectory(nextRootPath);

				if (
					cancelled ||
					switchRequestId !== folderSwitchRequestIdRef.current
				) {
					filesystemApi.unwatchDirectory(nextRootPath);
					return;
				}

				if (!watchResult.success) {
					useFileExplorerStore.getState().setRootPath(nextRootPath);
					useFileExplorerStore.getState().setRootLoadError({
						message: watchResult.error,
						code: watchResult.code,
					});
					return;
				}

				useFileExplorerStore.getState().setRootPath(nextRootPath);

				if (previousWatchedRoot && previousWatchedRoot !== nextRootPath) {
					filesystemApi.unwatchDirectory(previousWatchedRoot);
				}

				watchedRootPathRef.current = nextRootPath;
				prevFolderIdRef.current = activeFolderId;
			} catch (error) {
				if (
					cancelled ||
					switchRequestId !== folderSwitchRequestIdRef.current
				) {
					return;
				}

				const message =
					error instanceof Error
						? error.message
						: "Failed to watch folder directory";
				useFileExplorerStore.getState().setRootPath(nextRootPath);
				useFileExplorerStore.getState().setRootLoadError({
					message,
					code: "WATCH_FAILED",
				});
			}
		}

		void applyFolderSwitch();

		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps -- activeFolder?.path covers the only property used
	}, [activeFolder?.path, activeFolderId]);

	// Editor state persistence
	useEditorPersistence(activeFolderId);
	useAgentPersistence(activeFolderId);

	useEffect(() => {
		return () => {
			if (watchedRootPathRef.current) {
				filesystemApi.unwatchDirectory(watchedRootPathRef.current);
			}
		};
	}, []);

	// Sync the legacy activeFilePath store from the workspace pane tree
	useEffect(() => {
		return useWorkspaceStore.subscribe((state, prevState) => {
			if (
				state.root === prevState.root &&
				state.activePaneId === prevState.activePaneId
			)
				return;

			const filePath = getActiveFilePathFromTree(state);
			const editorStore = useEditorStore.getState();
			if (editorStore.activeFilePath !== filePath) {
				editorStore.setActiveFilePath(filePath);
			}
		});
	}, []);

	const closeAppWithPersistenceFlush = useCallback(async () => {
		try {
			const [pendingAppSettingsResult, pendingPersistenceResult] =
				await Promise.allSettled([
					waitForPendingAppSettingsPersistence(),
					persistenceApi.flushPendingWrites(),
				]);

			if (pendingAppSettingsResult.status === "rejected") {
				console.error(
					"Failed to wait for app settings persistence before close:",
					pendingAppSettingsResult.reason,
				);
			}

			if (pendingPersistenceResult.status === "fulfilled") {
				if (!pendingPersistenceResult.value.success) {
					console.error(
						"Failed to flush pending persistence writes before close:",
						pendingPersistenceResult.value.error,
					);
				}
			} else {
				console.error(
					"Failed to flush pending persistence writes before close:",
					pendingPersistenceResult.reason,
				);
			}
		} finally {
			windowApi.respondToClose("close");
			setIsAppCloseDialogOpen(false);
		}
	}, []);

	// Intercept app close to check for unsaved files
	useEffect(() => {
		return windowApi.onCloseRequested(() => {
			const dirtyCount = useEditorStore.getState().getDirtyFileCount();
			if (dirtyCount > 0) {
				setAppCloseDirtyCount(dirtyCount);
				setIsAppCloseDialogOpen(true);
			} else {
				void closeAppWithPersistenceFlush();
			}

			return Promise.resolve(false);
		});
	}, [closeAppWithPersistenceFlush]);

	// Load snapshots when folder changes
	useSnapshotLoader();
	// Load recent commands for command palette
	useRecentCommandsLoader();
	// Load command history for current folder
	useCommandHistoryLoader(activeFolderId);
	const addCommand = useAddCommand();
	const commandHistory = useCommandHistory(activeFolderId);
	const allCommandHistory = useAllCommandHistory();
	const createSnapshot = useCreateSnapshot();

	const handleCreateSnapshot = useCallback(
		async (name: string, description?: string) => {
			await createSnapshot(name, description);
		},
		[createSnapshot],
	);

	const handleOpenSnapshotModal = useCallback(() => {
		setIsCommandPaletteOpen(false);
		setIsCreateSnapshotModalOpen(true);
	}, []);

	// Both land on the one settings screen, differing only in which category it
	// opens on — the scope is now a section of a single page.
	const handleOpenFolderSettings = useCallback(() => {
		setIsCommandPaletteOpen(false);
		navigate(settingsPath("general"));
	}, [navigate]);

	const handleOpenAppPreferences = useCallback(() => {
		setIsCommandPaletteOpen(false);
		navigate(settingsPath("language"));
	}, [navigate]);

	const handleOpenCommandHistory = useCallback(() => {
		setIsCommandPaletteOpen(false);
		setIsCommandHistoryOpen(true);
	}, []);

	const handleOpenShortcutMenu = useCallback(() => {
		setIsCommandPaletteOpen(false);
		setIsShortcutMenuOpen(true);
	}, []);

	// Keyboard shortcuts
	const shortcuts = useKeyboardShortcutsStore((state) => state.shortcuts);
	const fontSize = useTerminalFontSize();
	const updateAppSetting = useUpdateAppSetting();
	const updatePanelVisibility = useUpdatePanelVisibility();

	// Helper to get active key for a shortcut
	const getActiveKey = useCallback(
		(id: string): string => {
			const shortcut = shortcuts[id];
			return shortcut?.customKey ?? shortcut?.defaultKey ?? "";
		},
		[shortcuts],
	);

	const getShortcutLabel = useCallback(
		(id: string): string | undefined => {
			const key = getActiveKey(id);
			return key ? formatKeyForDisplay(key) : undefined;
		},
		[getActiveKey],
	);

	const getFolderShortcutLabel = useCallback((index: number): string | undefined => {
		if (index < 0 || index > 8) return undefined;
		return formatKeyForDisplay(`ctrl+${index + 1}`);
	}, []);

	// Determine if we should show the terminal area (only on workspace dashboard)
	const isWorkspaceRoute = location.pathname === "/";

	// Unified tab cycling - cycles through ALL workspace tabs in active pane
	const cycleTab = useCallback(
		(direction: "next" | "prev") => {
			if (!isWorkspaceRoute) return;
			const store = useWorkspaceStore.getState();
			const nextTabId = store.getNextTabId(direction === "next" ? 1 : -1);
			if (nextTabId) {
				store.setActiveTab(store.activePaneId, nextTabId);
			}
		},
		[isWorkspaceRoute],
	);

	const handleOpenAgent = useCallback(() => {
		setIsCommandPaletteOpen(false);
		void updatePanelVisibility("rightSidebarVisible", true).catch((error) => {
			toast.error(
				error instanceof Error ? error.message : "Failed to show the agent",
			);
		});
	}, [updatePanelVisibility]);

	const handleOpenAgentTab = useCallback(() => {
		setIsCommandPaletteOpen(false);
		useWorkspaceStore.getState().addAgentTab();
	}, []);

	const handleOpenFiler = useCallback(() => {
		setIsCommandPaletteOpen(false);
		if (activeFolderId) {
			useWorkspaceStore.getState().addFilerTab(activeFolderId);
		}
	}, [activeFolderId]);

	const handleNewBrowserTab = useCallback((paneId?: string) => {
		const resolvedPaneId = paneId ?? useWorkspaceStore.getState().activePaneId;
		if (resolvedPaneId) {
			const browserTabId = crypto.randomUUID();
			useBrowserSessionStore.getState().createTab(browserTabId);
			useWorkspaceStore.getState().addBrowserTab(browserTabId, resolvedPaneId);
		}
	}, []);

	// Moving between regions runs before any surface sees the key, unlike every
	// other shortcut below. A surface that binds the same key wins the
	// bubble-phase race and leaves the move dead exactly where it is needed most:
	// Monaco claims Alt+L on Windows/Linux (find-in-selection) and calls
	// preventDefault + stopPropagation on a match, and it stops propagation for
	// every key while an IME is composing. Handling the move here removes the
	// question of who else wants the key.
	useEffect(() => {
		const handleRegionMove = (e: KeyboardEvent): void => {
			// Mid-composition the keys belong to the IME, and while recording a
			// shortcut they belong to the recorder — which registers its own capture
			// listener later than this one, so it cannot outrun it.
			if (e.isComposing) return;
			if (
				document.activeElement instanceof HTMLElement &&
				document.activeElement.closest("[data-shortcut-recorder]")
			) {
				return;
			}

			for (const [id, direction] of Object.entries(FOCUS_DIRECTION_BY_SHORTCUT)) {
				const shortcut = shortcuts[id];
				if (!shortcut) continue;

				// Single-chord bindings only. A sequence needs the pending-chord state
				// that the handler below owns, so a user who rebinds a move to one
				// keeps the bubble-phase path.
				const key = shortcut.customKey ?? shortcut.defaultKey;
				if (parseChords(key).length !== 1) continue;
				if (!matchesShortcut(e, key)) continue;

				// preventDefault also stops the character ⌥H would otherwise insert,
				// and it is what makes the handler below skip this event.
				e.preventDefault();
				e.stopPropagation();
				moveFocus(direction);
				return;
			}
		};

		window.addEventListener("keydown", handleRegionMove, { capture: true });
		return () =>
			window.removeEventListener("keydown", handleRegionMove, { capture: true });
	}, [shortcuts]);

	useEffect(() => {
		const handleKeyDown = (e: KeyboardEvent) => {
			// Safety net: skip workspace handling when an earlier handler has already
			// processed this event by calling preventDefault() — e.g. xterm clipboard
			// ops or ConnectedTerminal's customKeyEventHandler for terminal-owned keys.
			if (e.defaultPrevented) return;

			const { isInEditor, isInTerminal, isInInput } = getShortcutTargetContext(
				e.target,
			);

			// One place decides which shortcut a keystroke is, so this handler only
			// decides what each one does.
			const resolution = resolveShortcut(e, shortcuts);

			// The first chord of a multi-chord binding: swallow it and wait. The
			// status bar shows what is pending so the key does not just vanish.
			if (resolution.type === "pending") {
				e.preventDefault();
				e.stopPropagation();
				return;
			}

			const shortcutId = resolution.type === "matched" ? resolution.id : null;

			switch (shortcutId) {
				// Works even in editors: saving is what you want mid-edit
				case "saveFile":
					e.preventDefault();
					if (activeTab?.type === "editor") {
						useEditorStore.getState().saveFile(activeTab.filePath);
					}
					return;

				// On macOS ⌘+W closes the tab; Ctrl+W stays with the shell
				// (backward-kill-word), which matchesShortcut already enforces.
				case "closeTab":
					e.preventDefault();
					// Focus inside the dock closes that terminal — the panel owns the
					// flow, including the close confirmation.
					if (isInTerminal) {
						if (activeTerminalId) {
							useTerminalPanelStore
								.getState()
								.requestCloseTerminal(activeTerminalId);
						}
						return;
					}
					if (activeTab?.type === "editor") {
						const fileState = useEditorStore
							.getState()
							.openFiles.get(activeTab.filePath);
						if (fileState?.isDirty) {
							setDirtyCloseFilePath(activeTab.filePath);
						} else {
							const didClose = useEditorStore
								.getState()
								.closeFileIfIdle(activeTab.filePath);
							if (didClose) {
								useWorkspaceStore.getState().removeTab(activeTab.id);
							}
						}
					} else if (activeTab?.type === "browser") {
						useBrowserSessionStore.getState().removeTab(activeTab.browserTabId);
						useWorkspaceStore.getState().removeTab(activeTab.id);
					}
					return;

				// Open the filer. It is a workspace tab, not a sidebar view, so it
				// does not go through the switcher below.
				case "toggleFiler":
					if (!isInEditor && !isInInput && !isInTerminal) {
						e.preventDefault();
						handleOpenFiler();
					}
					return;

				// Open or close the sidebar, keeping its current view
				case "sidebarToggle":
					if (!isInEditor && !isInInput) {
						e.preventDefault();
						e.stopPropagation();
						void toggleSidebar().catch((error) => {
							toast.error(
								error instanceof Error
									? error.message
									: "Failed to update sidebar visibility",
							);
						});
					}
					return;

				// The agent's home is the right sidebar; a tab is the opt-in.
				case "toggleAgentSidebar":
					e.preventDefault();
					e.stopPropagation();
					void updatePanelVisibility(
						"rightSidebarVisible",
						!isRightSidebarVisible,
					).catch((error) => {
						toast.error(
							error instanceof Error ? error.message : "Failed to toggle the agent",
						);
					});
					return;

				// Split the active pane, putting the active tab in the new one.
				case "splitPaneRight":
				case "splitPaneDown": {
					if (!isWorkspaceRoute) return;
					e.preventDefault();
					e.stopPropagation();
					const store = useWorkspaceStore.getState();
					const pane = store.getActivePaneLeaf();
					const tab = pane?.tabs.find((entry) => entry.id === pane.activeTabId);
					if (!pane || !tab) return;

					const position =
						shortcutId === "splitPaneRight" ? "right" : "bottom";
					const direction =
						shortcutId === "splitPaneRight" ? "horizontal" : "vertical";

					if (pane.tabs.length > 1) {
						store.moveTabToNewSplit(tab.id, pane.id, pane.id, position);
						return;
					}

					// Moving a pane's only tab empties it, so the pane collapses and
					// nothing splits. A file can sit in two panes, so show it in both;
					// the other surfaces are one-per-workspace and cannot be copied.
					if (tab.type === "editor") {
						store.splitPane(pane.id, direction, { ...tab }, position);
					}
					return;
				}

				// Only reached when a move is rebound to a chord sequence — the
				// single-chord case is handled in the capture phase above, which
				// swallows the event before it ever reaches here.
				case "focusRegionLeft":
				case "focusRegionDown":
				case "focusRegionUp":
				case "focusRegionRight":
					e.preventDefault();
					e.stopPropagation();
					moveFocus(FOCUS_DIRECTION_BY_SHORTCUT[shortcutId]);
					return;

				// Like the sidebar toggle, this works from terminal focus too (the
				// terminal passthrough lets it through).
				case "toggleTerminalPanel":
					e.preventDefault();
					e.stopPropagation();
					void updatePanelVisibility(
						"terminalPanelVisible",
						!isTerminalPanelVisible,
					).catch((error) => {
						toast.error(
							error instanceof Error
								? error.message
								: "Failed to update terminal panel visibility",
						);
					});
					return;

				// ── Global: reachable while typing in an editor, browser or terminal ──
				case "commandPalette":
				case "commandPaletteAlt":
					e.preventDefault();
					e.stopPropagation();
					if (document.activeElement instanceof HTMLElement) {
						document.activeElement.blur();
					}
					setIsCommandPaletteOpen(true);
					return;

				case "commandHistory":
					e.preventDefault();
					e.stopPropagation();
					if (activeFolderId) {
						if (document.activeElement instanceof HTMLElement) {
							document.activeElement.blur();
						}
						setIsCommandHistoryOpen(true);
					}
					return;

				case "newFolder":
					e.preventDefault();
					e.stopPropagation();
					if (document.activeElement instanceof HTMLElement) {
						document.activeElement.blur();
					}
					void addFolderFromPicker();
					return;

				// Opens in the terminal dock, workspace only
				case "newTerminal":
					if (!isWorkspaceRoute) return;
					e.preventDefault();
					e.stopPropagation();
					void createPanelTerminal();
					return;

				case "newBrowserTab":
					if (!isWorkspaceRoute) return;
					e.preventDefault();
					e.stopPropagation();
					handleNewBrowserTab();
					return;

				case "nextTerminal":
					e.preventDefault();
					e.stopPropagation();
					cycleTab("next");
					return;

				case "prevTerminal":
					e.preventDefault();
					e.stopPropagation();
					cycleTab("prev");
					return;

				case "zoomIn": {
					e.preventDefault();
					e.stopPropagation();
					const newSize = Math.min(fontSize + 1, 24);
					if (newSize !== fontSize) updateAppSetting("terminalFontSize", newSize);
					return;
				}

				case "zoomOut": {
					e.preventDefault();
					e.stopPropagation();
					const newSize = Math.max(fontSize - 1, 10);
					if (newSize !== fontSize) updateAppSetting("terminalFontSize", newSize);
					return;
				}

				case "zoomReset":
					e.preventDefault();
					e.stopPropagation();
					if (fontSize !== DEFAULT_APP_SETTINGS.terminalFontSize) {
						updateAppSetting(
							"terminalFontSize",
							DEFAULT_APP_SETTINGS.terminalFontSize,
						);
					}
					return;

				// Handled at pane level; swallowed here so the browser does not
				// open its own find bar.
				case "terminalSearch":
					if (isWorkspaceRoute) {
						e.preventDefault();
						e.stopPropagation();
					}
					return;
			}

			// Sidebar tool views come from a registry, so they are matched by the
			// ids it declares rather than listed above.
			const requestedView = sidebarViews.find(
				(view) => view.shortcutId === shortcutId,
			);
			if (requestedView) {
				if (!isInEditor && !isInInput && !isInTerminal) {
					e.preventDefault();
					void switchSidebarView(requestedView.id).catch((error) => {
						toast.error(
							error instanceof Error
								? error.message
								: "Failed to switch the sidebar view",
						);
					});
				}
				return;
			}

			// Folder switching is positional rather than a registered shortcut.
			if (
				(e.metaKey || e.ctrlKey) &&
				!e.shiftKey &&
				!e.altKey &&
				/^[1-9]$/.test(e.key)
			) {
				e.preventDefault();
				const index = parseInt(e.key) - 1;
				if (folders[index]) selectFolder(folders[index].id);
				return;
			}
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [
		folders,
		selectFolder,
		activeFolderId,
		activeTerminalId,
		shortcuts,
		fontSize,
		updateAppSetting,
		isWorkspaceRoute,
		cycleTab,
		activeTab,
		createPanelTerminal,
		handleNewBrowserTab,
		updatePanelVisibility,
		sidebarViews,
		switchSidebarView,
		toggleSidebar,
		isRightSidebarVisible,
		isTerminalPanelVisible,
	]);

	// Listen for optional backend shortcut callbacks. In current Tauri fallback mode this is effectively a future-compat shim.
	useEffect(() => {
		return keyboardApi.onShortcut((shortcut) => {
			switch (shortcut) {
				case "nextTerminal":
					cycleTab("next");
					break;
				case "prevTerminal":
					cycleTab("prev");
					break;
				case "zoomIn": {
					const newSize = Math.min(fontSize + 1, 24);
					if (newSize !== fontSize) {
						updateAppSetting("terminalFontSize", newSize);
					}
					break;
				}
				case "zoomOut": {
					const newSize = Math.max(fontSize - 1, 10);
					if (newSize !== fontSize) {
						updateAppSetting("terminalFontSize", newSize);
					}
					break;
				}
				case "zoomReset":
					if (fontSize !== DEFAULT_APP_SETTINGS.terminalFontSize) {
						updateAppSetting(
							"terminalFontSize",
							DEFAULT_APP_SETTINGS.terminalFontSize,
						);
					}
					break;
				case "sidebarToggle":
					void toggleSidebar().catch((error) => {
						toast.error(
							error instanceof Error
								? error.message
								: "Failed to update sidebar visibility",
						);
					});
					break;
			}
		});
	}, [
		cycleTab,
		fontSize,
		updateAppSetting,
		updatePanelVisibility,
		toggleSidebar,
	]);

	// Dirty file close handlers
	const handleCloseEditorTab = useCallback((filePath: string) => {
		const fileState = useEditorStore.getState().openFiles.get(filePath);
		if (
			fileState?.operationStatus === "saving" ||
			fileState?.operationStatus === "reloading"
		) {
			return;
		}
		if (fileState?.isDirty) {
			setDirtyCloseFilePath(filePath);
		} else {
			useEditorStore.getState().closeFileIfIdle(filePath);
			useWorkspaceStore.getState().removeTab(editorTabId(filePath));
		}
	}, []);

	const handleSaveThenClose = useCallback(async () => {
		if (dirtyCloseFilePath) {
			const saved = await useEditorStore
				.getState()
				.saveFile(dirtyCloseFilePath);
			if (!saved) {
				toast.error("Failed to save file. Changes were not discarded.");
				setDirtyCloseFilePath(null);
				return;
			}
			useEditorStore.getState().closeFileIfIdle(dirtyCloseFilePath);
			useWorkspaceStore.getState().removeTab(editorTabId(dirtyCloseFilePath));
			setDirtyCloseFilePath(null);
		}
	}, [dirtyCloseFilePath]);

	const handleDiscardAndClose = useCallback(() => {
		if (dirtyCloseFilePath) {
			useEditorStore.getState().closeFileIfIdle(dirtyCloseFilePath);
			useWorkspaceStore.getState().removeTab(editorTabId(dirtyCloseFilePath));
			setDirtyCloseFilePath(null);
		}
	}, [dirtyCloseFilePath]);

	const handleCancelDirtyClose = useCallback(() => {
		setDirtyCloseFilePath(null);
	}, []);

	// App close dialog handlers
	const handleSaveAllAndClose = useCallback(async () => {
		await useEditorStore.getState().saveAllDirty();
		const remaining = useEditorStore.getState().getDirtyFileCount();
		if (remaining > 0) {
			toast.error(
				"Some files failed to save. Please try again or discard changes.",
			);
			return;
		}
		await closeAppWithPersistenceFlush();
	}, [closeAppWithPersistenceFlush]);

	const handleDiscardAllAndClose = useCallback(() => {
		void closeAppWithPersistenceFlush();
	}, [closeAppWithPersistenceFlush]);

	const handleCancelAppClose = useCallback(() => {
		windowApi.respondToClose("cancel");
		setIsAppCloseDialogOpen(false);
	}, []);

	// Command history handlers
	const handleInsertCommand = useCallback(
		(command: string) => {
			// TODO: Route to active terminal pane via context
			if (activeTerminal?.ptyId) {
				terminalApi.write(activeTerminal.ptyId, command);
			}
		},
		[activeTerminal],
	);

	const handleClearCommandHistory = useCallback(async () => {
		if (!activeFolderId) return;
		// Persist empty array first, then clear in-memory on success
		const result = await persistenceApi.write(
			`folders/${activeFolderId}/command-history`,
			[],
		);
		if (!result.success) {
			toast.error(`Failed to clear history: ${result.error}`);
			throw new Error(result.error);
		}
		// Only clear in-memory state after successful persistence
		const { clearHistory } = useCommandHistoryStore.getState();
		clearHistory(activeFolderId);
	}, [activeFolderId]);

	// Show loading state while folders are being loaded
	if (!isLoaded) {
		return (
			<div className="h-screen flex flex-col overflow-hidden bg-background">
				<TitleBar
					isShortcutsOpen={isShortcutMenuOpen}
					onShortcutsOpenChange={setIsShortcutMenuOpen}
				/>
				<div className="flex-1 flex items-center justify-center">
					<div className="text-muted-foreground text-sm">Loading...</div>
				</div>
			</div>
		);
	}

	return (
		<div className="h-screen flex flex-col overflow-hidden bg-background">
			<TitleBar
				isShortcutsOpen={isShortcutMenuOpen}
				onShortcutsOpenChange={setIsShortcutMenuOpen}
			/>

			<div className="flex-1 flex overflow-hidden min-h-0 h-full p-2 gap-0">
				{/* Activity bar — always present, so the sidebar can be reopened
				    without reaching for the title bar or a shortcut */}
				<ActivityBar
					views={sidebarViews}
					activeViewId={isSidebarShowing ? activeSidebarView.id : null}
					onSelectView={(id: SidebarViewId) => {
						void selectSidebarView(id).catch((error) => {
							toast.error(
								error instanceof Error
									? error.message
									: "Failed to switch the sidebar view",
							);
						});
					}}
					getShortcutLabel={getShortcutLabel}
				/>

				<PaneDndProvider>
					<div className="flex-1 flex min-h-0 h-full gap-0 overflow-hidden min-w-0">
						{/* The one sidebar: folders on top, the active tool view below */}
						{isSidebarShowing && hasFolderPath(activeFolder) && (
								<SidebarShell
									view={activeSidebarView}
									folder={activeFolder}
									onNewFolder={() => void addFolderFromPicker()}
								/>
							)}

						{/* Main Content Area */}
						<main className="flex-1 flex flex-col min-w-0 rounded-xl bg-card overflow-hidden">
							{folders.length === 0 ? (
								/* No Folders Empty State */
								<div className="flex-1 flex flex-col items-center justify-center bg-background px-6 rounded-xl">
									<motion.div
										initial={{ opacity: 0, scale: 0.9 }}
										animate={{ opacity: 1, scale: 1 }}
										transition={{ duration: 0.4, ease: "easeOut" }}
										className="flex flex-col items-center text-center max-w-md"
									>
										<div className="mb-6">
											<FolderKanban className="w-24 h-24 text-muted-foreground/50" />
										</div>
										<h2 className="text-xl font-semibold text-foreground mb-2">
											No Folders Yet
										</h2>
										<p className="text-muted-foreground text-sm mb-6 leading-relaxed">
											Create your first folder to organize your terminals,
											snapshots, and commands
										</p>
										<button
											onClick={() => void addFolderFromPicker()}
											className="px-6 py-2.5 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 transition-colors text-sm font-medium shadow-sm hover:shadow"
										>
											Create Your First Folder
										</button>
									</motion.div>
								</div>
							) : (
								<>
									{isWorkspaceRoute ? (
										<motion.div
											key={fullscreenPaneId ? "fullscreen" : "normal"}
											initial={{ opacity: 0.85, scale: 0.97 }}
											animate={{ opacity: 1, scale: 1 }}
											transition={{ duration: 0.2, ease: "easeOut" }}
											className="flex-1 min-h-0 h-full overflow-hidden"
										>
											<PaneRenderer
												node={fullscreenPane ?? paneRoot}
												onAddBrowserTab={handleNewBrowserTab}
												onCloseEditorTab={handleCloseEditorTab}
											/>
										</motion.div>
									) : (
										<div className="flex-1 overflow-hidden bg-background relative rounded-xl">
											<div className="w-full h-full">
												<Outlet />
											</div>
										</div>
									)}

									{/* Terminal dock — bottom panel, workspace route only */}
									{isWorkspaceRoute && isTerminalPanelVisible && (
										<div
											ref={attachTerminalDock}
											tabIndex={-1}
											className="relative shrink-0 min-h-0 flex flex-col border-t border-border focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
											style={{ height: terminalPanelHeight }}
										>
											{/* Drag the top edge to resize the dock */}
											<div
												onMouseDown={handleTerminalDockResizeMouseDown}
												className="h-1 shrink-0 cursor-row-resize bg-transparent hover:bg-primary/20"
											/>
											<div className="flex-1 min-h-0">
												<TerminalPanel />
											</div>
										</div>
									)}

								</>
							)}
						</main>

						{/* The agent, beside the code rather than in place of it */}
						{isRightSidebarVisible && (
							<RightSidebar
								onClose={() => {
									void updatePanelVisibility("rightSidebarVisible", false).catch(
										(error) => {
											toast.error(
												error instanceof Error
													? error.message
													: "Failed to hide the agent",
											);
										},
									);
								}}
							/>
						)}
					</div>
				</PaneDndProvider>
			</div>

			{/* Spans the window rather than the content column: it reports on the
			    whole workspace, and the sidebars it would otherwise stop short of
			    are part of that. */}
			{folders.length > 0 && <StatusBar folder={activeFolder} />}

			{/* Modals */}
			<CommandPalette
				isOpen={isCommandPaletteOpen}
				onClose={() => setIsCommandPaletteOpen(false)}
				folders={folders}
				onSwitchFolder={selectFolder}
				onAddTerminal={() => void createPanelTerminal()}
				onNewBrowserTab={handleNewBrowserTab}
				onOpenFiler={activeFolderId ? handleOpenFiler : undefined}
				onOpenAgent={handleOpenAgent}
				onOpenAgentTab={handleOpenAgentTab}
				onSaveSnapshot={handleOpenSnapshotModal}
				onOpenFolderSettings={handleOpenFolderSettings}
				onOpenAppPreferences={handleOpenAppPreferences}
				onOpenCommandHistory={activeFolderId ? handleOpenCommandHistory : undefined}
				onOpenShortcutMenu={handleOpenShortcutMenu}
				getShortcutLabel={getShortcutLabel}
				getFolderShortcutLabel={getFolderShortcutLabel}
			/>

			<CreateSnapshotModal
				isOpen={isCreateSnapshotModalOpen}
				onClose={() => setIsCreateSnapshotModalOpen(false)}
				onCreateSnapshot={handleCreateSnapshot}
			/>

			<CommandHistoryModal
				isOpen={isCommandHistoryOpen}
				onClose={() => setIsCommandHistoryOpen(false)}
				entries={commandHistory}
				allEntries={allCommandHistory}
				onSelectCommand={handleInsertCommand}
				onClearHistory={handleClearCommandHistory}
			/>

			{/* Dirty File Close Confirmation */}
			<ConfirmDialog
				isOpen={dirtyCloseFilePath !== null}
				title="Unsaved Changes"
				message={`Save changes to "${dirtyCloseFilePath?.split(/[\\/]/).pop() ?? ""}" before closing?`}
				confirmLabel="Save"
				cancelLabel="Cancel"
				secondaryAction={{ label: "Discard", onClick: handleDiscardAndClose }}
				onConfirm={handleSaveThenClose}
				onCancel={handleCancelDirtyClose}
			/>

			{/* App Close Unsaved Files Confirmation */}
			<ConfirmDialog
				isOpen={isAppCloseDialogOpen}
				title="Unsaved Changes"
				message={`You have ${appCloseDirtyCount} unsaved file${appCloseDirtyCount !== 1 ? "s" : ""}. Save changes before closing?`}
				confirmLabel="Save All"
				cancelLabel="Cancel"
				secondaryAction={{
					label: "Don't Save",
					onClick: handleDiscardAllAndClose,
				}}
				onConfirm={handleSaveAllAndClose}
				onCancel={handleCancelAppClose}
			/>
		</div>
	);
}
