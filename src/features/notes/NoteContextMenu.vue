<script setup lang="ts">
import { Delete, Folder, PriceTag, Star, StarFilled } from '@element-plus/icons-vue'
import { ElDropdownItem } from 'element-plus'
import { computed } from 'vue'
import ContextMenu from '@/components/ContextMenu.vue'
import { t } from '@/i18n'
import type { NoteSummary } from '@/types/notes'
import { isMac, noteActions, noteMetadataTitle, type NoteAction } from './noteActions'

const props = defineProps<{ x: number; y: number; note: NoteSummary }>()
const emit = defineEmits<{
  action: [action: NoteAction]
  close: [restoreFocus?: boolean]
}>()

const items = computed(() => ({
  splitRight: { label: t('向右拆分'), icon: undefined },
  splitDown: { label: t('向下拆分'), icon: undefined },
  tags: { label: noteMetadataTitle(props.note, 'tags'), icon: PriceTag },
  category: { label: noteMetadataTitle(props.note, 'category'), icon: Folder },
  togglePin: {
    label: props.note.isPinned ? t('取消收藏') : t('收藏笔记'),
    icon: props.note.isPinned ? StarFilled : Star,
  },
  trash: { label: t('删除笔记'), icon: Delete },
}))
const shortcutModifier = isMac ? '⌘ ⇧ ' : 'Ctrl + Shift + '
const ariaModifier = isMac ? 'Meta+Shift+' : 'Control+Shift+'
</script>

<template>
  <ContextMenu :x="x" :y="y" :label="t('笔记操作')" @close="emit('close', $event)">
    <ElDropdownItem
      v-for="{ id, key, keyLabel } in noteActions"
      :key="id"
      :class="{ 'context-menu-item--danger': id === 'trash' }"
      :icon="items[id].icon"
      :aria-keyshortcuts="ariaModifier + key"
      @click="emit('action', id)"
    >
      <svg
        v-if="id === 'splitRight' || id === 'splitDown'"
        class="context-menu-split-icon"
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <rect x="2.5" y="3.5" width="15" height="13" rx="1.5" />
        <path v-if="id === 'splitRight'" d="M10 3.5v13M13 8l2 2-2 2m-1-2h3" />
        <path v-else d="M2.5 10h15M8 13l2 2 2-2m-2-1v3" />
      </svg>
      <span>{{ items[id].label }}</span>
      <kbd class="note-context-shortcut" aria-hidden="true">{{ shortcutModifier + keyLabel }}</kbd>
    </ElDropdownItem>
  </ContextMenu>
</template>

<style scoped lang="scss">
.note-context-shortcut {
  margin-inline-start: auto;
  padding-inline-start: var(--space-12);
  opacity: 0.8;
  font-family: inherit;
  font-size: 0.75rem;
  white-space: nowrap;
}
</style>
