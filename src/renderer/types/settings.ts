import { AGENT_PROVIDERS } from "@shared/types/agent.types";
import type { LanguagePreference } from "@/i18n/config";
import type { FolderColor } from "@/types/folder";

// Context bar visibility settings
export interface ContextBarSettings {
	showGitBranch: boolean;
	showGitStatus: boolean;
	showWorkingDirectory: boolean;
	showExitCode: boolean;
}

// Default settings with all elements visible
export const DEFAULT_CONTEXT_BAR_SETTINGS: ContextBarSettings = {
	showGitBranch: true,
	showGitStatus: true,
	showWorkingDirectory: true,
	showExitCode: true,
};

// Persistence key for context bar settings
export const CONTEXT_BAR_SETTINGS_KEY = "settings/context-bar";

// Table of contents panel settings
export interface TocSettings {
	isVisible: boolean;
	maxHeadingLevel: number;
	width: number;
}

export const TOC_MIN_WIDTH = 150;
export const TOC_MAX_WIDTH = 350;

export const DEFAULT_TOC_SETTINGS: TocSettings = {
	isVisible: true,
	maxHeadingLevel: 3,
	width: 220,
};

export const TOC_SETTINGS_KEY = "settings/toc";

export type TerminalUrlOpenMode = "system" | "shoji";

/**
 * Ids of the sidebar tool views. Mirrors SIDEBAR_VIEWS, which cannot be
 * imported here — it pulls in React components and this module is the shared
 * settings contract.
 */
export type SidebarViewId = "explorer" | "search" | "git";

// Application-wide settings
export interface AppSettings {
	language: LanguagePreference; // UI language; "system" follows the OS locale
	terminalFontFamily: string;
	terminalFontSize: number;
	terminalBufferSize: number; // Scrollback buffer size in lines
	terminalRenderer: "auto" | "webgl" | "dom";
	defaultShell: string;
	defaultFolderColor: FolderColor;
	maxTerminalsPerFolder: number; // Maximum terminals allowed per folder
	orphanDetectionEnabled: boolean; // Enable automatic cleanup of inactive terminals
	orphanDetectionTimeout: number | null; // Timeout in ms, null = disabled
	confirmTerminalClose: boolean; // Show a confirmation dialog before closing a terminal
	terminalUrlOpenMode: TerminalUrlOpenMode; // Controls how Ctrl/Cmd+Click terminal URLs are opened
	sidebarVisible: boolean;
	/**
	 * The right-hand sidebar, which hosts the agent. Separate from
	 * `sidebarVisible` because the two are independent surfaces — the agent sits
	 * beside your code, not instead of the explorer.
	 */
	rightSidebarVisible: boolean;
	/**
	 * Provider and model the agent talks to. Neither is secret — the API key
	 * lives in the OS keychain, never here.
	 */
	agentProvider: string;
	agentModel: string;
	/**
	 * Which tool view the sidebar shows. One choice, so it is one setting —
	 * a boolean per view made "none selected" and "two selected" representable,
	 * and cost one whole-settings write per flag on every switch.
	 */
	sidebarView: SidebarViewId;
	terminalPanelVisible: boolean;
	/**
	 * One-time marker for the move to the dock-only terminal model. Settings
	 * saved before it exists get the dock revealed once, so terminals that used
	 * to live in workspace panes are not left behind a hidden panel.
	 */
	terminalPanelMigrated: boolean;
}

// Terminal buffer size options
export const BUFFER_SIZE_OPTIONS = [
	{ value: 1000, label: "1,000 lines" },
	{ value: 5000, label: "5,000 lines" },
	{ value: 10000, label: "10,000 lines" },
	{ value: 25000, label: "25,000 lines" },
	{ value: 50000, label: "50,000 lines" },
];

// Font family options for terminal
export const FONT_FAMILY_OPTIONS = [
	{ value: 'Menlo, Monaco, "Courier New", monospace', label: "Menlo" },
	{ value: 'Monaco, Menlo, "Courier New", monospace', label: "Monaco" },
	{ value: 'Consolas, "Courier New", monospace', label: "Consolas" },
	{ value: '"Courier New", Courier, monospace', label: "Courier New" },
	{ value: '"Source Code Pro", Menlo, monospace', label: "Source Code Pro" },
	{ value: '"JetBrains Mono", Menlo, monospace', label: "JetBrains Mono" },
	{ value: '"Fira Code", Menlo, monospace', label: "Fira Code" },
];

// Max terminals per folder options
export const MAX_TERMINALS_OPTIONS = [
	{ value: 5, label: "5 terminals" },
	{ value: 10, label: "10 terminals" },
	{ value: 15, label: "15 terminals" },
	{ value: 20, label: "20 terminals" },
	{ value: 50, label: "50 terminals" },
];

// Orphan detection timeout options
export const ORPHAN_TIMEOUT_OPTIONS = [
	{ value: 60000, label: "1 minute" },
	{ value: 300000, label: "5 minutes" },
	{ value: 600000, label: "10 minutes" },
	{ value: 1800000, label: "30 minutes" },
	{ value: 3600000, label: "1 hour" },
];

// Terminal renderer strategy options
export const TERMINAL_RENDERER_OPTIONS = [
	{ value: "auto", label: "Auto (WebGL with DOM fallback)" },
	{ value: "webgl", label: "WebGL" },
	{ value: "dom", label: "DOM" },
];

// Terminal URL opening mode options
export const TERMINAL_URL_OPEN_MODE_OPTIONS: Array<{
	value: TerminalUrlOpenMode;
	label: string;
}> = [
	{ value: "system", label: "System Default Browser" },
	{ value: "shoji", label: "Shoji Browser" },
];

// Default application settings
export const DEFAULT_APP_SETTINGS: AppSettings = {
	language: "system",
	terminalFontFamily: 'Menlo, Monaco, "Courier New", monospace',
	terminalFontSize: 14,
	terminalBufferSize: 10000,
	terminalRenderer: "auto",
	defaultShell: "",
	defaultFolderColor: "blue",
	maxTerminalsPerFolder: 10,
	orphanDetectionEnabled: true,
	orphanDetectionTimeout: 600000, // 10 minutes
	confirmTerminalClose: true,
	terminalUrlOpenMode: "system",
	sidebarVisible: true,
	sidebarView: "explorer",
	rightSidebarVisible: false,
	// Derived, so the pair cannot drift from the registry that defines it — the
	// settings UI keeps them consistent the same way when the user switches.
	agentProvider: AGENT_PROVIDERS[0].id,
	agentModel: AGENT_PROVIDERS[0].defaultModel,
	// The dock is the only host for terminals, so it starts open
	terminalPanelVisible: true,
	terminalPanelMigrated: true,
};

// Persistence key for app settings
export const APP_SETTINGS_KEY = "settings/app";

// Keyboard shortcut definition
export interface KeyboardShortcut {
	id: string;
	label: string;
	description: string;
	defaultKey: string; // Normalized format: "ctrl+k", "ctrl+shift+p"
	customKey?: string; // User's custom binding, undefined = use default
}

// All keyboard shortcuts configuration
export type KeyboardShortcutsConfig = Record<string, KeyboardShortcut>;

// Default keyboard shortcuts matching current WorkspaceDashboard handlers
export const DEFAULT_KEYBOARD_SHORTCUTS: KeyboardShortcutsConfig = {
	commandPalette: {
		id: "commandPalette",
		label: "Command Palette",
		description: "Open the command palette for quick actions",
		defaultKey: "ctrl+k",
	},
	commandPaletteAlt: {
		id: "commandPaletteAlt",
		label: "Command Palette (Alt)",
		description: "Open command palette (VS Code style)",
		defaultKey: "ctrl+shift+p",
	},
	terminalSearch: {
		id: "terminalSearch",
		label: "Terminal Search",
		description: "Search within terminal output",
		defaultKey: "ctrl+f",
	},
	commandHistory: {
		id: "commandHistory",
		label: "Command History",
		description: "Search command history",
		defaultKey: "ctrl+r",
	},
	newFolder: {
		id: "newFolder",
		label: "New Folder",
		description: "Create a new folder",
		defaultKey: "ctrl+n",
	},
	newTerminal: {
		id: "newTerminal",
		label: "New Terminal",
		description: "Create a new terminal",
		defaultKey: "ctrl+t",
	},
	newBrowserTab: {
		id: "newBrowserTab",
		label: "New Browser Tab",
		description: "Create a new browser tab",
		defaultKey: "ctrl+shift+n",
	},
	nextTerminal: {
		id: "nextTerminal",
		label: "Next Tab",
		description:
			"Switch to next tab (terminal or editor) using the Tauri-safe fallback",
		defaultKey: "ctrl+pagedown",
	},
	prevTerminal: {
		id: "prevTerminal",
		label: "Previous Tab",
		description:
			"Switch to previous tab (terminal or editor) using the Tauri-safe fallback",
		defaultKey: "ctrl+pageup",
	},
	zoomIn: {
		id: "zoomIn",
		label: "Zoom In",
		description: "Increase terminal font size",
		defaultKey: "ctrl+=",
	},
	zoomOut: {
		id: "zoomOut",
		label: "Zoom Out",
		description: "Decrease terminal font size",
		defaultKey: "ctrl+-",
	},
	zoomReset: {
		id: "zoomReset",
		label: "Reset Zoom",
		description: "Reset terminal font size to default",
		defaultKey: "ctrl+0",
	},
	sidebarToggle: {
		id: "sidebarToggle",
		label: "Toggle Sidebar",
		description: "Show or hide the sidebar, keeping its current view",
		defaultKey: "ctrl+b",
	},
	closeTab: {
		id: "closeTab",
		label: "Close Tab",
		description: "Close the active tab (terminal, editor, or browser)",
		defaultKey: "ctrl+w",
	},
	saveFile: {
		id: "saveFile",
		label: "Save File",
		description: "Save the current editor file",
		defaultKey: "ctrl+s",
	},
	toggleFileExplorer: {
		id: "toggleFileExplorer",
		label: "Show File Explorer",
		description: "Switch the sidebar to the file explorer",
		defaultKey: "ctrl+shift+e",
	},
	toggleSearch: {
		id: "toggleSearch",
		label: "Show Search",
		description: "Switch the sidebar to the search view",
		defaultKey: "ctrl+shift+f",
	},
	toggleFiler: {
		id: "toggleFiler",
		label: "Open Filer",
		description: "Open the dual-pane filer as a workspace tab",
		defaultKey: "ctrl+shift+d",
	},
	toggleSourceControl: {
		id: "toggleSourceControl",
		label: "Show Source Control",
		description: "Switch the sidebar to the git source-control view",
		defaultKey: "ctrl+shift+g",
	},
	toggleAgentSidebar: {
		id: "toggleAgentSidebar",
		label: "Toggle Agent",
		description: "Show or hide the agent in the right sidebar",
		defaultKey: "ctrl+shift+a",
	},
	splitPaneRight: {
		id: "splitPaneRight",
		label: "Split Right",
		description: "Split the active pane, putting the current tab on the right",
		defaultKey: "ctrl+shift+k ctrl+\\",
	},
	splitPaneDown: {
		id: "splitPaneDown",
		label: "Split Down",
		description: "Split the active pane, putting the current tab below",
		defaultKey: "ctrl+shift+k ctrl+-",
	},
	// ⌥ alone, deliberately without the command modifier. ⌘⌥H is the app menu's
	// "Hide Others", and the menu consumes it before the webview sees the key;
	// ⌘H is "Hide" for the same reason. Dropping ⌘ also settles the AltGr
	// problem on Windows/Linux: AltGr arrives as ctrlKey+altKey and normalizes
	// to 'alt+ctrl+…', so an alt-only binding can no longer be confused with
	// typing `ł` on a Polish layout. macOS rewrites e.key under Option, which is
	// why normalizeKeyEvent reads the physical key from e.code when alt is held.
	focusRegionLeft: {
		id: "focusRegionLeft",
		label: "Focus Region Left",
		description: "Move focus to the region on the left",
		defaultKey: "alt+h",
	},
	focusRegionDown: {
		id: "focusRegionDown",
		label: "Focus Region Down",
		description: "Move focus to the region below",
		defaultKey: "alt+j",
	},
	focusRegionUp: {
		id: "focusRegionUp",
		label: "Focus Region Up",
		description: "Move focus to the region above",
		defaultKey: "alt+k",
	},
	focusRegionRight: {
		id: "focusRegionRight",
		label: "Focus Region Right",
		description: "Move focus to the region on the right",
		defaultKey: "alt+l",
	},
	toggleTerminalPanel: {
		id: "toggleTerminalPanel",
		label: "Toggle Terminal Panel",
		description: "Show or hide the bottom terminal panel",
		defaultKey: "ctrl+j",
	},
	fileExplorerRename: {
		id: "fileExplorerRename",
		label: "Rename File",
		description: "Rename selected file",
		defaultKey: "f2",
	},
	fileExplorerDelete: {
		id: "fileExplorerDelete",
		label: "Delete Files",
		description: "Delete selected files",
		defaultKey: "delete",
	},
};

// Persistence key for keyboard shortcuts
export const KEYBOARD_SHORTCUTS_KEY = "settings/keyboard-shortcuts";
