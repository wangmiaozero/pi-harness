import type { InjectionKey } from 'vue'
import type { FileTreeEntry } from '@shared/types/workspace'

export interface FileTreeApi {
  isExpanded(path: string): boolean
  childrenOf(path: string): FileTreeEntry[]
  isSelected?(path: string): boolean
  openEntry(entry: FileTreeEntry): void
  copyPath?(path: string): Promise<void> | void
  isCopied?(path: string): boolean
  copyPathLabel?: string
  copiedLabel?: string
}

export const FILE_TREE_API: InjectionKey<FileTreeApi> = Symbol('file-tree')
