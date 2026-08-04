import type { FolderColor } from '@/types/folder'

export const folderColors: Record<FolderColor, { bg: string; text: string; shadow: string; border: string; borderMuted: string }> = {
  blue: { bg: 'bg-folder-blue', text: 'text-folder-blue', shadow: 'shadow-blue-500/50', border: 'border-folder-blue', borderMuted: 'border-folder-blue/40' },
  purple: { bg: 'bg-folder-purple', text: 'text-folder-purple', shadow: 'shadow-purple-500/50', border: 'border-folder-purple', borderMuted: 'border-folder-purple/40' },
  green: { bg: 'bg-folder-green', text: 'text-folder-green', shadow: 'shadow-green-500/50', border: 'border-folder-green', borderMuted: 'border-folder-green/40' },
  yellow: { bg: 'bg-folder-yellow', text: 'text-folder-yellow', shadow: 'shadow-yellow-500/50', border: 'border-folder-yellow', borderMuted: 'border-folder-yellow/40' },
  red: { bg: 'bg-folder-red', text: 'text-folder-red', shadow: 'shadow-red-500/50', border: 'border-folder-red', borderMuted: 'border-folder-red/40' },
  cyan: { bg: 'bg-folder-cyan', text: 'text-folder-cyan', shadow: 'shadow-cyan-500/50', border: 'border-folder-cyan', borderMuted: 'border-folder-cyan/40' },
  pink: { bg: 'bg-folder-pink', text: 'text-folder-pink', shadow: 'shadow-pink-500/50', border: 'border-folder-pink', borderMuted: 'border-folder-pink/40' },
  orange: { bg: 'bg-folder-orange', text: 'text-folder-orange', shadow: 'shadow-orange-500/50', border: 'border-folder-orange', borderMuted: 'border-folder-orange/40' },
  gray: { bg: 'bg-gray-500', text: 'text-gray-500', shadow: 'shadow-gray-500/50', border: 'border-gray-500', borderMuted: 'border-gray-500/40' }
}

export const statusBarColors: Record<FolderColor, string> = {
  blue: 'bg-blue-600',
  purple: 'bg-purple-600',
  green: 'bg-green-600',
  yellow: 'bg-yellow-600',
  red: 'bg-red-600',
  cyan: 'bg-cyan-600',
  pink: 'bg-pink-600',
  orange: 'bg-orange-600',
  gray: 'bg-gray-600'
}

export const availableColors: FolderColor[] = [
  'blue',
  'purple',
  'pink',
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'gray'
]

export function getColorClasses(color: FolderColor) {
  return folderColors[color] || folderColors.blue
}
