import { t } from '@/i18n'
import type { NoteSummary } from '@/types/notes'

export const isMac = navigator.userAgent.includes('Mac')

export const noteActions = [
  { id: 'splitRight', key: 'ArrowRight', keyLabel: '→' },
  { id: 'splitDown', key: 'ArrowDown', keyLabel: '↓' },
  { id: 'tags', key: 'T', keyLabel: 'T' },
  { id: 'category', key: 'M', keyLabel: 'M' },
  { id: 'togglePin', key: 'F', keyLabel: 'F' },
  { id: 'trash', key: 'Backspace', keyLabel: isMac ? '⌫' : 'Backspace' },
] as const

export type NoteAction = (typeof noteActions)[number]['id']
export type NoteMetadataKind = 'tags' | 'category'

export function getNoteShortcut(event: KeyboardEvent): NoteAction | undefined {
  if (event.isComposing || !event.shiftKey || event.altKey || event.metaKey === event.ctrlKey) return
  const key = event.key.length === 1 ? event.key.toUpperCase() : event.key
  return noteActions.find((action) => action.key === key)?.id
}

export function noteMetadataTitle(note: NoteSummary, kind: NoteMetadataKind): string {
  if (kind === 'tags') return note.tagNames.length > 0 ? t('修改标签') : t('添加标签')
  return note.categoryId ? t('修改分类') : t('添加分类')
}
