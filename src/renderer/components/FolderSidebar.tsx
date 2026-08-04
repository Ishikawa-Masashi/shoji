import { useState, useCallback, useRef, useEffect, KeyboardEvent } from "react";
import { Reorder } from "framer-motion";
import {
	Archive,
	Terminal,
	Edit2,
	Palette,
	Trash2,
	RotateCcw,
	ChevronDown,
	ChevronRight,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { Folder, FolderColor } from "@/types/folder";
import type { DetectedShells } from "@shared/types/ipc.types";
import { getColorClasses } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuItem, ContextMenuSubItem } from "./ContextMenu";
import { ConfirmDialog } from "./ConfirmDialog";
import { ColorPickerPopover } from "./ColorPickerPopover";
import { shellApi } from "@/lib/api";

function getFirstLetter(name: string): string {
	if (!name) return "?";
	const match = name.match(/[a-zA-Z]/);
	const first = Array.from(name)[0];
	return match ? match[0].toUpperCase() : first ? first.toUpperCase() : "?";
}

interface ContextMenuState {
	isOpen: boolean;
	x: number;
	y: number;
	folderId: string;
}

interface ColorPickerState {
	isOpen: boolean;
	x: number;
	y: number;
	folderId: string;
}

interface DeleteConfirmState {
	isOpen: boolean;
	folderId: string;
	folderName: string;
}

interface FolderSidebarProps {
	folders: Folder[];
	activeFolderId: string;
	onSelectFolder: (id: string) => void;
	onUpdateFolder: (id: string, updates: Partial<Folder>) => void;
	onDeleteFolder: (id: string) => void;
	onArchiveFolder: (id: string) => void;
	onRestoreFolder: (id: string) => void;
	onReorderFolders: (folderIds: string[]) => void;
}

export function FolderSidebar({
	folders,
	activeFolderId,
	onSelectFolder,
	onUpdateFolder,
	onDeleteFolder,
	onArchiveFolder,
	onRestoreFolder,
	onReorderFolders,
}: FolderSidebarProps): React.JSX.Element {
	const navigate = useNavigate();

	// Show archived toggle state
	const [showArchived, setShowArchived] = useState(false);

	// Context menu state
	const [contextMenu, setContextMenu] = useState<ContextMenuState>({
		isOpen: false,
		x: 0,
		y: 0,
		folderId: "",
	});

	// Inline editing state
	const [editingId, setEditingId] = useState<string | null>(null);
	const [editName, setEditName] = useState("");

	// Color picker state
	const [colorPicker, setColorPicker] = useState<ColorPickerState>({
		isOpen: false,
		x: 0,
		y: 0,
		folderId: "",
	});

	// Delete confirmation state
	const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>({
		isOpen: false,
		folderId: "",
		folderName: "",
	});

	// Available shells state
	const [availableShells, setAvailableShells] = useState<DetectedShells | null>(
		null,
	);

	// Fetch available shells on mount
	useEffect(() => {
		const fetchShells = async () => {
			try {
				const result = await shellApi.getAvailableShells();
				if (result.success) {
					setAvailableShells(result.data);
				}
			} catch {
				// Ignore errors
			}
		};
		void fetchShells();
	}, []);

	const handleContextMenu = useCallback(
		(e: React.MouseEvent, folderId: string): void => {
			e.preventDefault();
			setContextMenu({
				isOpen: true,
				x: e.clientX,
				y: e.clientY,
				folderId,
			});
		},
		[],
	);

	const closeContextMenu = useCallback((): void => {
		setContextMenu((prev) => ({ ...prev, isOpen: false }));
	}, []);

	const handleStartRename = useCallback(
		(folderId: string): void => {
			const folder = folders.find((p) => p.id === folderId);
			if (folder) {
				setEditingId(folderId);
				setEditName(folder.name);
			}
		},
		[folders],
	);

	const handleSaveRename = useCallback(
		(folderId: string): void => {
			if (editName.trim()) {
				onUpdateFolder(folderId, { name: editName.trim() });
			}
			setEditingId(null);
			setEditName("");
		},
		[editName, onUpdateFolder],
	);

	const handleCancelRename = useCallback((): void => {
		setEditingId(null);
		setEditName("");
	}, []);

	const handleOpenColorPicker = useCallback(
		(folderId: string, x: number, y: number): void => {
			setColorPicker({
				isOpen: true,
				x,
				y,
				folderId,
			});
		},
		[],
	);

	const closeColorPicker = useCallback((): void => {
		setColorPicker((prev) => ({ ...prev, isOpen: false }));
	}, []);

	const handleColorChange = useCallback(
		(color: FolderColor): void => {
			if (colorPicker.folderId) {
				onUpdateFolder(colorPicker.folderId, { color });
			}
		},
		[colorPicker.folderId, onUpdateFolder],
	);

	const handleConfirmDelete = useCallback(
		(folderId: string): void => {
			const folder = folders.find((p) => p.id === folderId);
			if (folder) {
				setDeleteConfirm({
					isOpen: true,
					folderId,
					folderName: folder.name,
				});
			}
		},
		[folders],
	);

	const handleDelete = useCallback((): void => {
		if (deleteConfirm.folderId) {
			onDeleteFolder(deleteConfirm.folderId);
		}
		setDeleteConfirm({ isOpen: false, folderId: "", folderName: "" });
	}, [deleteConfirm.folderId, onDeleteFolder]);

	const handleCancelDelete = useCallback((): void => {
		setDeleteConfirm({ isOpen: false, folderId: "", folderName: "" });
	}, []);

	const getContextMenuItems = useCallback(
		(folderId: string): ContextMenuItem[] => {
			const folder = folders.find((p) => p.id === folderId);
			const shellSubmenu: ContextMenuSubItem[] =
				availableShells?.available.map((shell) => ({
					label: shell.displayName,
					value: shell.path,
					isSelected: (() => {
						const folderShell = folder?.defaultShell;
						if (!folderShell) return false;
						// Match by full path
						if (folderShell === shell.path) return true;
						// Match by name
						if (folderShell === shell.name) return true;
						// Match by basename of path
						const pathBasename = shell.path.split(/[\\/]/).pop();
						return folderShell === pathBasename;
					})(),
				})) || [];

			const items: ContextMenuItem[] = [
				{
					label: "Rename",
					icon: <Edit2 size={14} />,
					onClick: () => handleStartRename(folderId),
				},
				{
					label: "Change Color",
					icon: <Palette size={14} />,
					onClick: () =>
						handleOpenColorPicker(folderId, contextMenu.x, contextMenu.y),
				},
			];

			if (shellSubmenu.length > 0) {
				items.push({
					label: "Set Default Shell",
					icon: <Terminal size={14} />,
					submenu: shellSubmenu,
					onSubmenuSelect: (shellPath: string) => {
						onUpdateFolder(folderId, { defaultShell: shellPath });
					},
				});
			}

			items.push(
				{
					label: "Archive",
					icon: <Archive size={14} />,
					onClick: () => onArchiveFolder(folderId),
				},
				{
					label: "Delete",
					icon: <Trash2 size={14} />,
					onClick: () => handleConfirmDelete(folderId),
					variant: "danger",
				},
			);

			return items;
		},
		[
			folders,
			availableShells,
			contextMenu.x,
			contextMenu.y,
			handleStartRename,
			handleOpenColorPicker,
			onUpdateFolder,
			onArchiveFolder,
			handleConfirmDelete,
		],
	);

	const getArchivedContextMenuItems = useCallback(
		(folderId: string): ContextMenuItem[] => {
			return [
				{
					label: "Restore",
					icon: <RotateCcw size={14} />,
					onClick: () => onRestoreFolder(folderId),
				},
				{
					label: "Delete",
					icon: <Trash2 size={14} />,
					onClick: () => handleConfirmDelete(folderId),
					variant: "danger",
				},
			];
		},
		[onRestoreFolder, handleConfirmDelete],
	);

	const colorPickerFolder = folders.find(
		(p) => p.id === colorPicker.folderId,
	);

	// Filter active and archived folders
	const activeFolders = folders.filter((p) => !p.isArchived);
	const archivedFolders = folders.filter((p) => p.isArchived);

	// Determine which menu items to show based on folder archived status
	const getMenuItems = useCallback(
		(folderId: string): ContextMenuItem[] => {
			const folder = folders.find((p) => p.id === folderId);
			if (folder?.isArchived) {
				return getArchivedContextMenuItems(folderId);
			}
			return getContextMenuItems(folderId);
		},
		[folders, getContextMenuItems, getArchivedContextMenuItems],
	);

	return (
		<div className="py-1">
				{activeFolders.length === 0 && archivedFolders.length === 0 ? (
					<div className="flex flex-col items-center justify-center p-6 text-center opacity-60">
						<p className="text-sm text-muted-foreground">No folders yet</p>
						<p className="text-xs text-muted-foreground mt-1">
							Create your first folder to get started
						</p>
					</div>
				) : (
					<>
						<Reorder.Group
							axis="y"
							values={activeFolders}
							onReorder={(reordered) =>
								onReorderFolders(reordered.map((p) => p.id))
							}
							className="flex flex-col"
							data-testid="active-folders-container"
						>
							{activeFolders.map((folder, index) => (
								<Reorder.Item
									key={folder.id}
									value={folder}
									className="list-none"
									whileDrag={{
										scale: 1.02,
										boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
									}}
								>
									<FolderItem
										folder={folder}
										isActive={folder.id === activeFolderId}
										isEditing={editingId === folder.id}
										editName={editName}
										shortcut={index < 9 ? `Ctrl+${index + 1}` : undefined}
										onClick={() => {
											onSelectFolder(folder.id);
											navigate("/");
										}}
										onContextMenu={(e) => handleContextMenu(e, folder.id)}
										onEditNameChange={setEditName}
										onSaveRename={() => handleSaveRename(folder.id)}
										onCancelRename={handleCancelRename}
									/>
								</Reorder.Item>
							))}
						</Reorder.Group>

						{/* Archived Folders Section */}
						{archivedFolders.length > 0 && (
							<div className="mt-2">
								<button
									onClick={() => setShowArchived(!showArchived)}
									className="w-full flex items-center px-3 py-1.5 text-xs tracking-wider text-sidebar-foreground uppercase hover:bg-sidebar-accent/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
									aria-expanded={showArchived}
									aria-label={`Archived folders (${archivedFolders.length})`}
								>
									{showArchived ? (
										<ChevronDown size={14} className="mr-2" />
									) : (
										<ChevronRight size={14} className="mr-2" />
									)}
									Archived ({archivedFolders.length})
								</button>
								{showArchived &&
									archivedFolders.map((folder) => (
										<ArchivedFolderItem
											key={folder.id}
											folder={folder}
											onClick={() => {
												onSelectFolder(folder.id);
												navigate("/");
											}}
											onContextMenu={(e) => handleContextMenu(e, folder.id)}
										/>
									))}
							</div>
						)}
					</>
				)}

			{/* Context Menu */}
			{contextMenu.isOpen && (
				<ContextMenu
					items={getMenuItems(contextMenu.folderId)}
					x={contextMenu.x}
					y={contextMenu.y}
					onClose={closeContextMenu}
				/>
			)}

			{/* Color Picker Popover */}
			{colorPicker.isOpen && colorPickerFolder && (
				<ColorPickerPopover
					x={colorPicker.x}
					y={colorPicker.y}
					currentColor={colorPickerFolder.color}
					onSelectColor={handleColorChange}
					onClose={closeColorPicker}
				/>
			)}

			{/* Delete Confirmation Dialog */}
			<ConfirmDialog
				isOpen={deleteConfirm.isOpen}
				title="Delete Folder"
				message={`Are you sure you want to delete "${deleteConfirm.folderName}"? This action cannot be undone.`}
				confirmLabel="Delete"
				cancelLabel="Cancel"
				variant="danger"
				onConfirm={handleDelete}
				onCancel={handleCancelDelete}
			/>
		</div>
	);
}

interface FolderItemProps {
	folder: Folder;
	isActive: boolean;
	isEditing: boolean;
	editName: string;
	shortcut?: string;
	onClick: () => void;
	onContextMenu: (e: React.MouseEvent) => void;
	onEditNameChange: (name: string) => void;
	onSaveRename: () => void;
	onCancelRename: () => void;
}

function FolderItem({
	folder,
	isActive,
	isEditing,
	editName,
	shortcut,
	onClick,
	onContextMenu,
	onEditNameChange,
	onSaveRename,
	onCancelRename,
}: FolderItemProps): React.JSX.Element {
	const colors = getColorClasses(folder.color);
	const inputRef = useRef<HTMLInputElement>(null);

	// Focus input when editing starts
	useEffect(() => {
		if (isEditing && inputRef.current) {
			inputRef.current.focus();
			inputRef.current.select();
		}
	}, [isEditing]);

	const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
		if (e.key === "Enter") {
			e.preventDefault();
			onSaveRename();
		} else if (e.key === "Escape") {
			e.preventDefault();
			onCancelRename();
		}
	};

	const firstLetter = getFirstLetter(folder.name);

	return (
		<button
			onClick={isEditing ? undefined : onClick}
			onContextMenu={onContextMenu}
			className={cn(
				"w-full flex items-center px-0 py-1 transition-colors group text-left border-l-2",
				isActive
					? `${colors.border} bg-sidebar-accent`
					: `${colors.borderMuted} hover:bg-sidebar-accent/50`,
			)}
			aria-current={isActive ? "page" : undefined}
			aria-label={`Folder: ${folder.name}${isActive ? " (active)" : ""}`}
			data-testid={`folder-item-${folder.id}`}
		>
			{/* Circular avatar with first letter */}
			<div
				className={cn(
					"w-4 h-4 rounded-full flex items-center justify-center ml-2 mr-2 flex-shrink-0",
					colors.bg,
				)}
				aria-hidden="true"
			>
				<span
					className="text-[10px] leading-none text-white"
					data-testid="folder-avatar-letter"
				>
					{firstLetter}
				</span>
			</div>
			{isEditing ? (
				<input
					ref={inputRef}
					type="text"
					value={editName}
					onChange={(e) => onEditNameChange(e.target.value)}
					onKeyDown={handleKeyDown}
					onBlur={onSaveRename}
					className="flex-1 bg-sidebar-accent border border-border rounded-md px-2 py-0.5 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary mr-2"
					onClick={(e) => e.stopPropagation()}
				/>
			) : (
				<span
					className={cn(
						"text-sm transition-colors flex-1 mr-2",
						isActive
							? "text-foreground"
							: "text-muted-foreground group-hover:text-foreground",
					)}
				>
					{folder.name}
				</span>
			)}
			{!isEditing && shortcut && (
				<span
					className={cn(
						"text-xs font-mono text-muted-foreground transition-opacity mr-3",
						isActive ? "opacity-100" : "opacity-0 group-hover:opacity-100",
					)}
				>
					{shortcut}
				</span>
			)}
		</button>
	);
}

interface ArchivedFolderItemProps {
	folder: Folder;
	onClick: () => void;
	onContextMenu: (e: React.MouseEvent) => void;
}

function ArchivedFolderItem({
	folder,
	onClick,
	onContextMenu,
}: ArchivedFolderItemProps): React.JSX.Element {
	const colors = getColorClasses(folder.color);
	const firstLetter = getFirstLetter(folder.name);

	return (
		<button
			onClick={onClick}
			onContextMenu={onContextMenu}
			className={cn(
				"w-full flex items-center px-0 py-1 transition-colors group text-left border-l-2 opacity-60 hover:opacity-100",
				colors.borderMuted,
			)}
			aria-label={`Archived folder: ${folder.name}`}
			data-testid={`archived-folder-item-${folder.id}`}
		>
			{/* Circular avatar with first letter */}
			<div
				className={cn(
					"w-4 h-4 rounded-full flex items-center justify-center ml-2 mr-2 flex-shrink-0",
					colors.bg,
				)}
				aria-hidden="true"
			>
				<span
					className="text-[10px] leading-none text-white"
					data-testid="folder-avatar-letter"
				>
					{firstLetter}
				</span>
			</div>
			<span className="text-sm text-muted-foreground group-hover:text-foreground flex-1">
				{folder.name}
			</span>
			<Archive size={12} className="text-muted-foreground mr-3" />
		</button>
	);
}
