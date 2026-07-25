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

interface PaneRendererProps {
	node: PaneNode;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
}

export function PaneRenderer({
	node,
	onAddBrowserTab,
	onCloseEditorTab,
}: PaneRendererProps): React.JSX.Element {
	if (node.type === "leaf") {
		return (
			<PaneLeafRenderer
				pane={node}
				onAddBrowserTab={onAddBrowserTab}
				onCloseEditorTab={onCloseEditorTab}
			/>
		);
	}
	return (
		<PaneSplitRenderer
			node={node}
			onAddBrowserTab={onAddBrowserTab}
			onCloseEditorTab={onCloseEditorTab}
		/>
	);
}

interface PaneLeafRendererProps {
	pane: LeafNode;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
}

const PaneLeafRenderer = memo(
	({
		pane,
		onAddBrowserTab,
		onCloseEditorTab,
	}: PaneLeafRendererProps): React.JSX.Element => {
		return (
			<ErrorBoundary context="Workspace Pane">
				<PaneContent
					pane={pane}
					onAddBrowserTab={onAddBrowserTab}
					onCloseEditorTab={onCloseEditorTab}
				/>
			</ErrorBoundary>
		);
	},
);

interface PaneSplitRendererProps {
	node: SplitNode;
	onAddBrowserTab?: (paneId: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
}

const PaneSplitRenderer = memo(
	({
		node,
		onAddBrowserTab,
		onCloseEditorTab,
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
						onAddBrowserTab={onAddBrowserTab}
						onCloseEditorTab={onCloseEditorTab}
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
	onAddBrowserTab?: (paneId: string) => void;
	onCloseEditorTab?: (filePath: string) => void;
}

const PaneRendererPanel = memo(
	({
		child,
		defaultSize,
		orientation,
		isLast,
		onAddBrowserTab,
		onCloseEditorTab,
	}: PaneRendererPanelProps): React.JSX.Element => {
		return (
			<>
				{/* v4 orders panels by DOM order (the old `order` prop is gone) and
				    interprets bare numbers as pixels, so sizes are percentage strings. */}
				<ResizablePanel id={child.id} defaultSize={`${defaultSize}%`} minSize="10%">
					<PaneRenderer
						node={child}
						onAddBrowserTab={onAddBrowserTab}
						onCloseEditorTab={onCloseEditorTab}
					/>
				</ResizablePanel>
				{!isLast && <ResizableHandle orientation={orientation} />}
			</>
		);
	},
);
