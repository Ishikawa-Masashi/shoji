import { Suspense, lazy, useCallback, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { WorkspaceTabBar } from "./WorkspaceTabBar";
import { DropZoneOverlay } from "./DropZoneOverlay";
import { BrowserPanel } from "@/components/browser/BrowserPanel";
import { useWorkspaceStore, getAllLeafPanes } from "@/stores/workspace-store";
import { usePaneDnd } from "@/hooks/use-pane-dnd";
import { useFocusRegion } from "@/hooks/use-focus-region";
import { paneRegionId } from "@/lib/focus-regions";
import { focusFirstTarget } from "@/lib/focus-navigation";
import type { LeafNode } from "@/types/workspace.types";
import type { WorkspaceTab } from "@/stores/workspace-store";

// Import useShallow for selective re-rendering
import { useShallow } from "zustand/shallow";

// The editor surfaces pull in Monaco (and BlockNote), which together dominate
// the bundle. This is a terminal app first, so they load when a file or diff is
// actually opened rather than on every launch.
const EditorPanel = lazy(() =>
	import("@/components/editor/EditorPanel").then((m) => ({ default: m.EditorPanel })),
);
const GitDiffPanel = lazy(() =>
	import("@/components/git/GitDiffPanel").then((m) => ({ default: m.GitDiffPanel })),
);
const FilerWorkspacePanel = lazy(() =>
	import("@/components/filer/FilerWorkspacePanel").then((m) => ({
		default: m.FilerWorkspacePanel,
	})),
);
const AgentPanel = lazy(() =>
	import("@/components/agent/AgentPanel").then((m) => ({ default: m.AgentPanel })),
);

function EditorFallback(): React.JSX.Element {
	return <div className="w-full h-full bg-background" />;
}

/**
 * The surface a tab renders. Every kind is kept mounted while its pane is open —
 * only the active one is visible — so switching tabs preserves scroll position,
 * editor state and the filer's cursor.
 */
function TabSurface({
	tab,
	isVisible,
}: {
	tab: WorkspaceTab;
	isVisible: boolean;
}): React.JSX.Element {
	switch (tab.type) {
		case "editor":
			return (
				<Suspense fallback={<EditorFallback />}>
					<EditorPanel
						filePath={tab.filePath}
						isVisible={isVisible}
						// A preview leaves focus in the explorer or filer;
						// pinning it (double click) moves focus here
						autoFocus={!tab.preview}
					/>
				</Suspense>
			);
		case "diff":
			return (
				<Suspense fallback={<EditorFallback />}>
					<GitDiffPanel
						repoPath={tab.repoPath}
						filePath={tab.filePath}
						staged={tab.staged}
						isVisible={isVisible}
					/>
				</Suspense>
			);
		case "filer":
			return (
				<Suspense fallback={<EditorFallback />}>
					<FilerWorkspacePanel filerId={tab.filerId} isVisible={isVisible} />
				</Suspense>
			);
		case "agent":
			return (
				<Suspense fallback={<EditorFallback />}>
					<AgentPanel sessionId={tab.sessionId} isVisible={isVisible} />
				</Suspense>
			);
		case "browser":
			return <BrowserPanel browserTabId={tab.browserTabId} isVisible={isVisible} />;
	}
}

interface PaneContentProps {
	pane: LeafNode;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
}

export function PaneContent({
	pane,
	onAddBrowserTab,
	onCloseEditorTab,
}: PaneContentProps): React.JSX.Element {
	// FIX: Batch workspace store subscriptions with useShallow to prevent cascading re-renders
	const { activePaneId, fullscreenPaneId, setActivePane } = useWorkspaceStore(
		useShallow((state) => ({
			activePaneId: state.activePaneId,
			fullscreenPaneId: state.fullscreenPaneId,
			setActivePane: state.setActivePane,
		})),
	);

	const hasMultiplePanes = useWorkspaceStore(
		(state) => getAllLeafPanes(state.root).length > 1,
	);

	const { isDragging, previewTarget } = usePaneDnd();

	const isFullscreenPane = fullscreenPaneId === pane.id;
	const isActivePane = activePaneId === pane.id;
	const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId);
	const panePreviewPosition =
		previewTarget?.paneId === pane.id && !isFullscreenPane
			? previewTarget.position
			: null;

	const handleFocus = useCallback(() => {
		if (!isActivePane) {
			setActivePane(pane.id);
		}
	}, [isActivePane, setActivePane, pane.id]);

	const paneRef = useRef<HTMLDivElement | null>(null);

	// Arriving by keyboard has to do what a click does — make this the pane new
	// tabs and splits act on — as well as put the caret somewhere useful.
	const focusPane = useCallback((): boolean => {
		setActivePane(pane.id);
		const element = paneRef.current;
		return element ? focusFirstTarget(element) : false;
	}, [setActivePane, pane.id]);

	const registerRegion = useFocusRegion(paneRegionId(pane.id), focusPane);

	const attachPane = useCallback(
		(element: HTMLDivElement | null): void => {
			paneRef.current = element;
			registerRegion(element);
		},
		[registerRegion],
	);

	const previewSpaceClass =
		panePreviewPosition === "left"
			? "pl-6"
			: panePreviewPosition === "right"
				? "pr-6"
				: panePreviewPosition === "top"
					? "pt-6"
					: panePreviewPosition === "bottom"
						? "pb-6"
						: "";

	const previewTranslateClass =
		panePreviewPosition === "left"
			? "translate-x-2"
			: panePreviewPosition === "right"
				? "-translate-x-2"
				: panePreviewPosition === "top"
					? "translate-y-2"
					: panePreviewPosition === "bottom"
						? "-translate-y-2"
						: "";

	return (
		<div
			ref={attachPane}
			tabIndex={-1}
			className={cn(
				"flex flex-col h-full relative",
				isActivePane && hasMultiplePanes && !isFullscreenPane && "ring-1 ring-primary/30",
				isFullscreenPane && "ring-1 ring-primary/30 rounded-xl overflow-hidden",
			)}
			onMouseDown={handleFocus}
		>
			<WorkspaceTabBar
				paneId={pane.id}
				tabs={pane.tabs}
				activeTabId={pane.activeTabId}
				onAddBrowserTab={useMemo(
					() => (onAddBrowserTab ? () => onAddBrowserTab(pane.id) : undefined),
					[onAddBrowserTab, pane.id],
				)}
				onCloseEditorTab={onCloseEditorTab}
			/>

			<div className="flex-1 overflow-hidden bg-terminal-bg relative h-full">
				<div
					className={cn(
						"w-full h-full relative transition-all duration-150 ease-out",
						previewSpaceClass,
					)}
				>
					{(panePreviewPosition === "left" ||
						panePreviewPosition === "right") && (
						<div
							className={cn(
								"absolute top-0 bottom-0 w-5 rounded-sm border border-primary/40 bg-primary/10 pointer-events-none",
								panePreviewPosition === "left" ? "left-0" : "right-0",
							)}
						/>
					)}
					{(panePreviewPosition === "top" ||
						panePreviewPosition === "bottom") && (
						<div
							className={cn(
								"absolute left-0 right-0 h-5 rounded-sm border border-primary/40 bg-primary/10 pointer-events-none",
								panePreviewPosition === "top" ? "top-0" : "bottom-0",
							)}
						/>
					)}

					<div
						className={cn(
							"w-full h-full relative transition-transform duration-150 ease-out",
							previewTranslateClass,
						)}
					>
						{pane.tabs.map((tab) => {
							const isVisible = activeTab?.id === tab.id;
							return (
								<div
									key={tab.id}
									{...(isVisible ? { "data-active-surface": "" } : {})}
									className={
										isVisible
											? "w-full h-full"
											: "w-full h-full absolute inset-0 invisible"
									}
								>
									<TabSurface tab={tab} isVisible={isVisible} />
								</div>
							);
						})}

						{pane.tabs.length === 0 && (
							<div className="absolute inset-0 flex items-center justify-center">
								<span className="text-muted-foreground text-sm">
									Drag a tab or file here
								</span>
							</div>
						)}
					</div>
				</div>

				{isDragging && !isFullscreenPane && <DropZoneOverlay paneId={pane.id} />}
			</div>
		</div>
	);
}
