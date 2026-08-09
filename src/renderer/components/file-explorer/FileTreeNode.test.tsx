import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { DirectoryEntry } from '@shared/types/filesystem.types'
import { FileTreeNode } from './FileTreeNode'

vi.mock('@/hooks/use-pane-dnd', () => ({
  usePaneDnd: () => ({ startFileDrag: vi.fn() })
}))

function entry(path: string, type: 'file' | 'directory'): DirectoryEntry {
  return {
    name: path.slice(path.lastIndexOf('/') + 1),
    path,
    type,
    extension: null,
    size: 0,
    modifiedAt: 0
  }
}

function renderNode(target: DirectoryEntry): HTMLElement {
  const { container } = render(
    <FileTreeNode
      entry={target}
      depth={0}
      isExpanded={false}
      isSelected={false}
      isLoading={false}
      onToggle={vi.fn()}
      onSelect={vi.fn()}
      onContextMenu={vi.fn()}
    />
  )
  return container
}

describe('FileTreeNode', () => {
  it('tags a file row with its path so navigation can find it in the DOM', () => {
    const container = renderNode(entry('/folder/readme.md', 'file'))

    expect(container.querySelector('[data-tree-path="/folder/readme.md"]')).not.toBeNull()
  })

  it('tags a directory row with its path', () => {
    const container = renderNode(entry('/folder/src', 'directory'))

    expect(container.querySelector('[data-tree-path="/folder/src"]')).not.toBeNull()
  })
})
