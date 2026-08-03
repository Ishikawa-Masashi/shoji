import { useState, useRef, useEffect, useCallback } from "react";
import { useShallow } from "zustand/shallow";
import { X as XIcon, Columns2, GitCompare, Globe, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { EditorTab } from "./EditorTab";
import { fileName } from "@/components/git/git-format";
import { useWorkspaceStore, useLeafCount, editorTabId } from "@/stores/workspace-store";
import { useEditorStore } from "@/stores/editor-store";
import { usePaneDnd } from "@/hooks/use-pane-dnd";
import type { WorkspaceTab } from "@/stores/workspace-store";
import type { TabReorderPosition } from "@/types/workspace.types";
import { ContextMenu } from "@/components/ContextMenu";
import { useBrowserSessionStore } from "@/stores/browser-session-store";
import { useAnnotationStore } from "@/stores/annotation-store";
import { clipboardApi } from "@/lib/api";
import { browserTabShow } from "@/lib/browser-api";

// Helper to compute drop position from mouse coordinates
function computeTabPosition(
	target: HTMLElement,
	clientX: number,
): TabReorderPosition {
	const rect = target.getBoundingClientRect();
	const x = clientX - rect.left;
	const halfWidth = rect.width / 2;
	return x < halfWidth ? "before" : "after";
}

interface EditorTabWrapperProps {
	tab: Extract<WorkspaceTab, { type: "editor" }>;
	isActive: boolean;
	isDragging: boolean;
	isDropTarget: boolean;
	dropPosition: TabReorderPosition | null;
	onSelect: () => void;
	onClose: () => void;
	onCloseOthers: () => void;
	onCloseAll: () => void;
	onCopyPath: () => void;
	onDragStart: (e: React.DragEvent) => void;
	onDragOver: (e: React.DragEvent) => void;
	onDragLeave: () => void;
	onDrop: (e: React.DragEvent) => void;
}

function EditorTabWrapper({
	tab,
	isActive,
	isDragging,
	isDropTarget,
	dropPosition,
	onSelect,
	onClose,
	onCloseOthers,
	onCloseAll,
	onCopyPath,
	onDragStart,
	onDragOver,
	onDragLeave,
	onDrop,
}: EditorTabWrapperProps): React.JSX.Element {
	const { isDirty, operationStatus } = useEditorStore(
		useShallow((state) => {
			const file = state.openFiles.get(tab.filePath);
			return {
				isDirty: file?.isDirty ?? false,
				operationStatus: file?.operationStatus ?? "idle",
			};
		}),
	);
	return (
		<div
			draggable
			onDragStart={onDragStart}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
			className={cn(
				"relative h-full transition-all duration-150 ease-out",
				isDragging && "opacity-50 scale-[0.98]",
			)}
		>
			{/* Drop indicator line */}
			{isDropTarget && dropPosition === "before" && (
				<div className="absolute left-0 top-1 bottom-1 w-0.5 bg-primary rounded-full z-10" />
			)}
			{isDropTarget && dropPosition === "after" && (
				<div className="absolute right-0 top-1 bottom-1 w-0.5 bg-primary rounded-full z-10" />
			)}
			<EditorTab
				filePath={tab.filePath}
				isActive={isActive}
				isDirty={isDirty}
				isPreview={tab.preview}
				operationStatus={operationStatus}
				onSelect={onSelect}
				onClose={onClose}
				onCloseOthers={onCloseOthers}
				onCloseAll={onCloseAll}
				onCopyPath={onCopyPath}
			/>
		</div>
	);
}

interface BrowserTabInlineProps {
	tab: { type: "browser"; id: string; browserTabId: string };
	isActive: boolean;
	isDragging: boolean;
	isDropTarget: boolean;
	dropPosition: TabReorderPosition | null;
	onSelect: () => void;
	onClose: () => void;
	onDragStart: (e: React.DragEvent) => void;
	onDragOver: (e: React.DragEvent) => void;
	onDragLeave: () => void;
	onDrop: (e: React.DragEvent) => void;
}

function BrowserTabInline({
	tab,
	isActive,
	isDragging,
	isDropTarget,
	dropPosition,
	onSelect,
	onClose,
	onDragStart,
	onDragOver,
	onDragLeave,
	onDrop,
}: BrowserTabInlineProps): React.JSX.Element {
	const [contextMenu, setContextMenu] = useState<{
		x: number;
		y: number;
	} | null>(null);
	const browserTab = useBrowserSessionStore((state) => state.getTab(tab.browserTabId));
	const label = (() => {
		if (!browserTab) return "Browser";
		if (browserTab.title.trim()) return browserTab.title.trim();
		if (browserTab.url) {
			try {
				const parsed = new URL(browserTab.url);
				return parsed.host || parsed.hostname || browserTab.url;
			} catch {
				return browserTab.url.replace(/^https?:\/\//, "").split("/")[0] || "Browser";
			}
		}
		return "Browser";
	})();

	return (
		<>
			<div
				draggable
				onDragStart={onDragStart}
				onDragOver={onDragOver}
				onDragLeave={onDragLeave}
				onDrop={onDrop}
				onClick={onSelect}
				onContextMenu={(e) => {
					e.preventDefault();
					e.stopPropagation();
					setContextMenu({ x: e.clientX, y: e.clientY });
				}}
				className={cn(
					"relative h-full px-3 flex items-center border-r border-border min-w-[100px] cursor-pointer group transition-all duration-150 ease-out border-b-2 border-b-transparent",
					isActive
						? "bg-background border-b-primary"
						: "hover:bg-secondary/50 text-muted-foreground",
					isDragging && "opacity-50 scale-[0.98]",
				)}
			>
				{/* Drop indicator line */}
				{isDropTarget && dropPosition === "before" && (
					<div className="absolute left-0 top-1 bottom-1 w-0.5 bg-primary rounded-full" />
				)}
				{isDropTarget && dropPosition === "after" && (
					<div className="absolute right-0 top-1 bottom-1 w-0.5 bg-primary rounded-full" />
				)}

				<Globe
					size={12}
					className={cn("mr-2", isActive ? "text-primary" : "")}
				/>
				<span className={cn("text-[11px] font-medium truncate", isActive && "text-foreground")}>
					{label}
				</span>
				<button
					onClick={(e) => {
						e.stopPropagation();
						onClose();
					}}
					className="ml-auto p-0.5 rounded-md hover:bg-secondary opacity-0 group-hover:opacity-100 transition-opacity"
				>
					<XIcon size={11} />
				</button>
			</div>

			{contextMenu && (
				<ContextMenu
					items={[
						{
							label: "Close",
							icon: <XIcon size={12} />,
							onClick: onClose,
						},
					]}
					x={contextMenu.x}
					y={contextMenu.y}
					onClose={() => setContextMenu(null)}
				/>
			)}
		</>
	);
}

interface SimpleTabProps {
	icon: React.ReactNode;
	label: string;
	/** Tooltip text — usually the full path the label truncates. */
	title: string;
	/** Italic, marking a provisionally opened tab. */
	isPreview?: boolean;
	isActive: boolean;
	isDragging: boolean;
	isDropTarget: boolean;
	dropPosition: TabReorderPosition | null;
	onSelect: () => void;
	onClose: () => void;
	onDragStart: (e: React.DragEvent) => void;
	onDragOver: (e: React.DragEvent) => void;
	onDragLeave: () => void;
	onDrop: (e: React.DragEvent) => void;
}

/**
 * A tab that is just an icon, a label and a close button. Editor and browser
 * tabs carry extra chrome (dirty markers, context menus, live favicons) and
 * keep their own components; everything else shares this one.
 */
function SimpleTab({
	icon,
	label,
	title,
	isPreview = false,
	isActive,
	isDragging,
	isDropTarget,
	dropPosition,
	onSelect,
	onClose,
	onDragStart,
	onDragOver,
	onDragLeave,
	onDrop,
}: SimpleTabProps): React.JSX.Element {
	return (
		<div
			draggable
			onDragStart={onDragStart}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
			onClick={onSelect}
			className={cn(
				"relative h-full px-3 flex items-center border-r border-border min-w-[100px] cursor-pointer group transition-all duration-150 ease-out border-b-2 border-b-transparent",
				isActive
					? "bg-background border-b-primary"
					: "hover:bg-secondary/50 text-muted-foreground",
				isDragging && "opacity-50 scale-[0.98]",
			)}
			title={title}
		>
			{isDropTarget && dropPosition === "before" && (
				<div className="absolute left-0 top-1 bottom-1 w-0.5 bg-primary rounded-full" />
			)}
			{isDropTarget && dropPosition === "after" && (
				<div className="absolute right-0 top-1 bottom-1 w-0.5 bg-primary rounded-full" />
			)}

			{icon}
			<span
				className={cn(
					"text-[11px] font-medium truncate",
					isActive && "text-foreground",
					// Italic marks a preview tab, as in VS Code
					isPreview && "italic",
				)}
			>
				{label}
			</span>
			<button
				onClick={(e) => {
					e.stopPropagation();
					onClose();
				}}
				className="ml-auto p-0.5 rounded-md hover:bg-secondary opacity-0 group-hover:opacity-100 transition-opacity"
			>
				<XIcon size={11} />
			</button>
		</div>
	);
}

interface WorkspaceTabBarProps {
	paneId: string;
	tabs: WorkspaceTab[];
	activeTabId: string | null;
	onAddBrowserTab?: () => void;
	onCloseEditorTab?: (filePath: string) => void;
}

export function WorkspaceTabBar({
	paneId,
	tabs,
	activeTabId,
	onAddBrowserTab,
	onCloseEditorTab,
}: WorkspaceTabBarProps): React.JSX.Element {
	const { setActiveTab, setActivePane, fullscreenPaneId, togglePaneFullscreen } =
		useWorkspaceStore(
			useShallow((state) => ({
				setActiveTab: state.setActiveTab,
				setActivePane: state.setActivePane,
				fullscreenPaneId: state.fullscreenPaneId,
				togglePaneFullscreen: state.togglePaneFullscreen,
			}))
		);
	const leafCount = useLeafCount();
	const {
		startTabDrag,
		dragPayload,
		reorderPreview,
		setReorderPreview,
		clearReorderPreview,
		handleTabReorder,
	} = usePaneDnd();

	const [hasOverflow, setHasOverflow] = useState(false);
	const tabsContainerRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const checkOverflow = (): void => {
			if (tabsContainerRef.current) {
				const { scrollWidth, clientWidth } = tabsContainerRef.current;
				setHasOverflow(scrollWidth > clientWidth);
			}
		};
		checkOverflow();
		window.addEventListener("resize", checkOverflow);
		return () => window.removeEventListener("resize", checkOverflow);
	}, [tabs.length]);

	// Native child webviews paint above the DOM, so the active browser tab has to
	// be re-shown explicitly whenever the pane's tab selection changes.
	useEffect(() => {
		const activeBrowserTab = tabs.find(
			(tab): tab is WorkspaceTab & { type: "browser"; browserTabId: string } =>
				tab.type === "browser" && tab.id === activeTabId,
		);
		if (!activeBrowserTab) return;
		void browserTabShow(activeBrowserTab.browserTabId).catch(console.error);
	}, [tabs, activeTabId]);

	const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
		if (tabsContainerRef.current) {
			e.preventDefault();
			tabsContainerRef.current.scrollLeft += e.deltaY;
		}
	}, []);

	const handleCloseEditorTab = useCallback(
		(filePath: string) => {
			const operationStatus =
				useEditorStore.getState().openFiles.get(filePath)?.operationStatus ??
				"idle";
			if (operationStatus === "saving" || operationStatus === "reloading") {
				return;
			}

			if (onCloseEditorTab) {
				onCloseEditorTab(filePath);
			} else {
				// Fallback: close from store directly
				const didClose = useEditorStore.getState().closeFileIfIdle(filePath);
				if (didClose) {
					useWorkspaceStore.getState().closeTab(paneId, editorTabId(filePath));
				}
			}
		},
		[onCloseEditorTab, paneId],
	);

	const handleCloseOtherEditorTabs = useCallback(
		(filePath: string) => {
			const editorTabs = tabs.filter(
				(t): t is WorkspaceTab & { type: "editor" } =>
					t.type === "editor" && t.filePath !== filePath,
			);
			for (const tab of editorTabs) {
				handleCloseEditorTab(tab.filePath);
			}
		},
		[tabs, handleCloseEditorTab],
	);

	const handleCloseAllEditorTabs = useCallback(() => {
		const editorTabs = tabs.filter(
			(t): t is WorkspaceTab & { type: "editor" } => t.type === "editor",
		);
		for (const tab of editorTabs) {
			handleCloseEditorTab(tab.filePath);
		}
	}, [tabs, handleCloseEditorTab]);

	const handleTabDragStart = useCallback(
		(tabId: string, e: React.DragEvent) => {
			startTabDrag(tabId, paneId, e);
		},
		[startTabDrag, paneId],
	);

	const handleTabDragOver = useCallback(
		(tabId: string, e: React.DragEvent) => {
			e.preventDefault();
			e.dataTransfer.dropEffect = "move";

			if (!dragPayload || dragPayload.type !== "tab") return;
			if (dragPayload.sourcePaneId !== paneId) return;

			const position = computeTabPosition(
				e.currentTarget as HTMLElement,
				e.clientX,
			);
			setReorderPreview(paneId, tabId, position);
		},
		[dragPayload, paneId, setReorderPreview],
	);

	const handleTabDragLeave = useCallback(() => {
		// Only clear if we're not entering a child element
		// This is handled by the individual tab components
	}, []);

	const handleContainerDragLeave = useCallback(
		(e: React.DragEvent) => {
			// Only clear preview if actually leaving the container (not moving to child)
			const relatedTarget = e.relatedTarget as Node | null;
			if (relatedTarget && e.currentTarget.contains(relatedTarget)) {
				return;
			}
			clearReorderPreview();
		},
		[clearReorderPreview],
	);

	const handleTabDrop = useCallback(
		(tabId: string, e: React.DragEvent) => {
			// Only prevent/stop if this is a same-pane tab reorder
			// Otherwise, let the event bubble for cross-pane drops
			if (
				!dragPayload ||
				dragPayload.type !== "tab" ||
				dragPayload.sourcePaneId !== paneId
			) {
				return;
			}

			e.preventDefault();
			e.stopPropagation();

			const position = computeTabPosition(
				e.currentTarget as HTMLElement,
				e.clientX,
			);
			handleTabReorder(paneId, tabId, position);
		},
		[dragPayload, paneId, handleTabReorder],
	);

	const isFullscreenPane = fullscreenPaneId === paneId;

	// Check if this tab is being dragged
	const isTabDragging = (tabId: string): boolean =>
		dragPayload?.type === "tab" && dragPayload.tabId === tabId;

	// Check if this tab is a drop target
	const isTabDropTarget = (
		tabId: string,
	): { isTarget: boolean; position: TabReorderPosition | null } => {
		if (!reorderPreview || reorderPreview.paneId !== paneId) {
			return { isTarget: false, position: null };
		}
		if (reorderPreview.targetTabId === tabId) {
			return { isTarget: true, position: reorderPreview.position };
		}
		return { isTarget: false, position: null };
	};

	return (
		<div
			className="h-9 bg-card border-b border-border flex items-center"
			onDragOver={(e) => {
				e.preventDefault();
				e.dataTransfer.dropEffect = "move";
			}}
		>
			<div className="relative flex items-center h-full min-w-0 flex-1 overflow-hidden">
				<div
					ref={tabsContainerRef}
					onWheel={handleWheel}
					onDragLeave={handleContainerDragLeave}
					className="overflow-x-auto scrollbar-hide flex items-center h-full min-w-0 flex-1"
				>
					<div className="flex items-center h-full min-w-max">
						{tabs.map((tab) => {
							const dragging = isTabDragging(tab.id);
							const { isTarget, position } = isTabDropTarget(tab.id);

							return (
								<div key={tab.id} className="list-none h-full">
									{tab.type === "editor" ? (
										<EditorTabWrapper
											tab={tab}
											isActive={tab.id === activeTabId}
											isDragging={dragging}
											isDropTarget={isTarget}
											dropPosition={position}
											onSelect={() => {
												setActiveTab(paneId, tab.id);
												setActivePane(paneId);
											}}
											onClose={() => handleCloseEditorTab(tab.filePath)}
											onCloseOthers={() =>
												handleCloseOtherEditorTabs(tab.filePath)
											}
											onCloseAll={handleCloseAllEditorTabs}
											onCopyPath={() =>
												void clipboardApi.writeText(tab.filePath)
											}
											onDragStart={(e) => handleTabDragStart(tab.id, e)}
											onDragOver={(e) => handleTabDragOver(tab.id, e)}
											onDragLeave={handleTabDragLeave}
											onDrop={(e) => handleTabDrop(tab.id, e)}
										/>
									) : tab.type === "diff" ? (
										<SimpleTab
											icon={
												<GitCompare
													size={12}
													className={cn("mr-2", tab.id === activeTabId && "text-primary")}
												/>
											}
											label={fileName(tab.filePath)}
											title={`${tab.filePath} (${tab.staged ? "staged" : "working tree"})`}
											isPreview={tab.preview}
											isActive={tab.id === activeTabId}
											isDragging={dragging}
											isDropTarget={isTarget}
											dropPosition={position}
											onSelect={() => {
												setActiveTab(paneId, tab.id);
												setActivePane(paneId);
											}}
											onClose={() =>
												useWorkspaceStore.getState().closeTab(paneId, tab.id)
											}
											onDragStart={(e) => handleTabDragStart(tab.id, e)}
											onDragOver={(e) => handleTabDragOver(tab.id, e)}
											onDragLeave={handleTabDragLeave}
											onDrop={(e) => handleTabDrop(tab.id, e)}
										/>
									) : tab.type === "filer" ? (
										<SimpleTab
											icon={
												<Columns2
													size={12}
													className={cn("mr-2", tab.id === activeTabId && "text-primary")}
												/>
											}
											label="Filer"
											title="Dual-pane filer"
											isActive={tab.id === activeTabId}
											isDragging={dragging}
											isDropTarget={isTarget}
											dropPosition={position}
											onSelect={() => {
												setActiveTab(paneId, tab.id);
												setActivePane(paneId);
											}}
											onClose={() =>
												useWorkspaceStore.getState().closeTab(paneId, tab.id)
											}
											onDragStart={(e) => handleTabDragStart(tab.id, e)}
											onDragOver={(e) => handleTabDragOver(tab.id, e)}
											onDragLeave={handleTabDragLeave}
											onDrop={(e) => handleTabDrop(tab.id, e)}
										/>
									) : (
										<BrowserTabInline
											tab={tab}
											isActive={tab.id === activeTabId}
											isDragging={dragging}
											isDropTarget={isTarget}
											dropPosition={position}
											onSelect={() => {
												setActiveTab(paneId, tab.id);
												setActivePane(paneId);
											}}
											onClose={() => {
												useBrowserSessionStore.getState().removeTab(tab.browserTabId)
												useAnnotationStore.getState().clearAnnotationsForTab(tab.browserTabId)
												useWorkspaceStore.getState().closeTab(paneId, tab.id)
											}}
											onDragStart={(e) => handleTabDragStart(tab.id, e)}
											onDragOver={(e) => handleTabDragOver(tab.id, e)}
											onDragLeave={handleTabDragLeave}
											onDrop={(e) => handleTabDrop(tab.id, e)}
										/>
									)}
								</div>
							);
						})}
					</div>
				</div>

				{hasOverflow && (
					<div className="absolute right-0 top-0 h-full w-8 bg-gradient-to-l from-card to-transparent pointer-events-none" />
				)}
			</div>

			<div className="ml-auto flex items-center gap-1 px-2 shrink-0 h-full border-l border-border/60">
				{leafCount > 1 && (
					<button
						onClick={() => togglePaneFullscreen(paneId)}
						className="h-7 w-7 flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
						title={isFullscreenPane ? "Restore pane layout" : "Focus pane"}
						aria-label={isFullscreenPane ? "Restore pane layout" : "Focus pane"}
					>
						{isFullscreenPane ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
					</button>
				)}
				{onAddBrowserTab && (
					<button
						onClick={onAddBrowserTab}
						className="h-7 w-7 flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
						title="New Browser Tab"
					>
						<Globe size={12} />
					</button>
				)}
			</div>
		</div>
	);
}
