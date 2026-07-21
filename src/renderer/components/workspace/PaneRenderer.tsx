import { useCallback, memo } from "react";
import type { Orientation } from "react-resizable-panels";
import {
	ResizablePanelGroup,
	ResizablePanel,
	ResizableHandle,
} from "@/components/ui/resizable";
import { PaneContent } from "./PaneContent";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useWorkspaceStore } from "@/stores/workspace-store";
import type { PaneNode, SplitNode, LeafNode } from "@/types/workspace.types";
import type { ShellInfo } from "@shared/types/ipc.types";

interface PaneRendererProps {
	node: PaneNode;
	onAddTerminal?: (paneId: string, shell?: ShellInfo) => void;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseTerminal?: (id: string, tabId: string) => void;
	onRenameTerminal?: (id: string, name: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
	closingTerminalIds?: string[];
	defaultShell?: string;
}

export function PaneRenderer({
	node,
	onAddTerminal,
	onAddBrowserTab,
	onCloseTerminal,
	onRenameTerminal,
	onCloseEditorTab,
	closingTerminalIds,
	defaultShell,
}: PaneRendererProps): React.JSX.Element {
	if (node.type === "leaf") {
		return (
			<PaneLeafRenderer
				pane={node}
				onAddTerminal={onAddTerminal}
				onAddBrowserTab={onAddBrowserTab}
				onCloseTerminal={onCloseTerminal}
				onRenameTerminal={onRenameTerminal}
				onCloseEditorTab={onCloseEditorTab}
				closingTerminalIds={closingTerminalIds}
				defaultShell={defaultShell}
			/>
		);
	}
	return (
		<PaneSplitRenderer
			node={node}
			onAddTerminal={onAddTerminal}
			onAddBrowserTab={onAddBrowserTab}
			onCloseTerminal={onCloseTerminal}
			onRenameTerminal={onRenameTerminal}
			onCloseEditorTab={onCloseEditorTab}
			closingTerminalIds={closingTerminalIds}
			defaultShell={defaultShell}
		/>
	);
}

interface PaneLeafRendererProps {
	pane: LeafNode;
	onAddTerminal?: (paneId: string, shell?: ShellInfo) => void;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseTerminal?: (id: string, tabId: string) => void;
	onRenameTerminal?: (id: string, name: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
	closingTerminalIds?: string[];
	defaultShell?: string;
}

const PaneLeafRenderer = memo(
	({
		pane,
		onAddTerminal,
		onAddBrowserTab,
		onCloseTerminal,
		onRenameTerminal,
		onCloseEditorTab,
		closingTerminalIds,
		defaultShell,
	}: PaneLeafRendererProps): React.JSX.Element => {
		return (
			<ErrorBoundary context="Terminal Pane">
				<PaneContent
					pane={pane}
					onAddTerminal={onAddTerminal}
					onAddBrowserTab={onAddBrowserTab}
					onCloseTerminal={onCloseTerminal}
					onRenameTerminal={onRenameTerminal}
					onCloseEditorTab={onCloseEditorTab}
					closingTerminalIds={closingTerminalIds}
					defaultShell={defaultShell}
				/>
			</ErrorBoundary>
		);
	},
);

interface PaneSplitRendererProps {
	node: SplitNode;
	onAddTerminal?: (paneId: string, shell?: ShellInfo) => void;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseTerminal?: (id: string, tabId: string) => void;
	onRenameTerminal?: (id: string, name: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
	closingTerminalIds?: string[];
	defaultShell?: string;
}

const PaneSplitRenderer = memo(
	({
		node,
		onAddTerminal,
		onAddBrowserTab,
		onCloseTerminal,
		onRenameTerminal,
		onCloseEditorTab,
		closingTerminalIds,
		defaultShell,
	}: PaneSplitRendererProps): React.JSX.Element => {
		const updatePaneSizes = useWorkspaceStore((state) => state.updatePaneSizes);

		// v4 reports layout as an id→percentage map and only calls
		// `onLayoutChanged` once a drag settles (the native equivalent of the old
		// onDragging/pending-sizes dance), so we translate the map back to a
		// positional size array in the children's order and persist it.
		const handleLayoutChanged = useCallback(
			(layout: Record<string, number>) => {
				const sizes = node.children.map(
					(child, index) => layout[child.id] ?? node.sizes[index] ?? 50,
				);
				updatePaneSizes(node.id, sizes);
			},
			[node.id, node.children, node.sizes, updatePaneSizes],
		);

		return (
			<ResizablePanelGroup
				id={node.id}
				orientation={node.direction}
				onLayoutChanged={handleLayoutChanged}
			>
				{node.children.map((child, index) => (
					<PaneRendererPanel
						key={child.id}
						child={child}
						defaultSize={node.sizes[index] ?? 50}
						orientation={node.direction}
						isLast={index === node.children.length - 1}
						onAddTerminal={onAddTerminal}
						onAddBrowserTab={onAddBrowserTab}
						onCloseTerminal={onCloseTerminal}
						onRenameTerminal={onRenameTerminal}
						onCloseEditorTab={onCloseEditorTab}
						closingTerminalIds={closingTerminalIds}
						defaultShell={defaultShell}
					/>
				))}
			</ResizablePanelGroup>
		);
	},
);

interface PaneRendererPanelProps {
	child: PaneNode;
	defaultSize: number;
	orientation: Orientation;
	isLast: boolean;
	onAddTerminal?: (paneId: string, shell?: ShellInfo) => void;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseTerminal?: (id: string, tabId: string) => void;
	onRenameTerminal?: (id: string, name: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
	closingTerminalIds?: string[];
	defaultShell?: string;
}

const PaneRendererPanel = memo(
	({
		child,
		defaultSize,
		orientation,
		isLast,
		onAddTerminal,
		onAddBrowserTab,
		onCloseTerminal,
		onRenameTerminal,
		onCloseEditorTab,
		closingTerminalIds,
		defaultShell,
	}: PaneRendererPanelProps): React.JSX.Element => {
		return (
			<>
				{/* v4 orders panels by DOM order (the old `order` prop is gone) and
				    interprets bare numbers as pixels, so sizes are percentage strings. */}
				<ResizablePanel id={child.id} defaultSize={`${defaultSize}%`} minSize="10%">
					<PaneRenderer
						node={child}
						onAddTerminal={onAddTerminal}
						onAddBrowserTab={onAddBrowserTab}
						onCloseTerminal={onCloseTerminal}
						onRenameTerminal={onRenameTerminal}
						onCloseEditorTab={onCloseEditorTab}
						closingTerminalIds={closingTerminalIds}
						defaultShell={defaultShell}
					/>
				</ResizablePanel>
				{!isLast && <ResizableHandle orientation={orientation} />}
			</>
		);
	},
);
