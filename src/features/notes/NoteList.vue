<script setup lang="ts">
import { t, localizeMessage } from '@/i18n'
import { Search } from '@element-plus/icons-vue'
import type { ScrollbarInstance } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import NoteListItem from './NoteListItem.vue'
import NoteContextMenu from './NoteContextMenu.vue'
import { getNoteShortcut, type NoteAction, type NoteMetadataKind } from './noteActions'
import type { NoteSummary } from '@/types/notes'

const props = defineProps<{
  notes: NoteSummary[]
  categoryName?: string
  selectedId?: string
  loading: boolean
  error?: string
  searchQuery?: string
  total?: number
  hasMore?: boolean
  loadingMore?: boolean
  remoteSearch?: boolean
}>()

const emit = defineEmits<{
  create: []
  retry: []
  select: [id: string]
  search: [query: string]
  loadMore: []
  split: [id: string, direction: 'right' | 'down']
  editMetadata: [note: NoteSummary, kind: NoteMetadataKind]
  togglePin: [id: string]
  trash: [id: string]
}>()

const query = shallowRef('')
const contextMenu = shallowRef<{ id: string; x: number; y: number; trigger?: HTMLElement }>()
const contextNote = computed(() => props.notes.find((note) => note.id === contextMenu.value?.id))
const list = useTemplateRef<HTMLElement>('list')
const listItems = useTemplateRef<ScrollbarInstance>('listItems')
const scrollTop = shallowRef(0)
const viewportHeight = shallowRef(600)
const itemHeight = 96
const renderBuffer = 6
const visibleNotes = computed(() => {
  if (props.remoteSearch) return props.notes
  const keyword = query.value.trim().toLocaleLowerCase()
  if (keyword === '') {
    return props.notes
  }
  return props.notes.filter((note) => `${note.title}\n${note.contentPreview}`.toLocaleLowerCase().includes(keyword))
})
const visibleRange = computed(() => {
  const maximumStart = Math.max(0, visibleNotes.value.length - 1)
  const start = Math.min(maximumStart, Math.floor(scrollTop.value / itemHeight))
  const visibleCount = Math.ceil(viewportHeight.value / itemHeight) + renderBuffer * 2
  return {
    start: Math.max(0, start - renderBuffer),
    end: Math.min(visibleNotes.value.length, start + visibleCount),
  }
})
const renderedNotes = computed(() => visibleNotes.value.slice(visibleRange.value.start, visibleRange.value.end))
const noteListTitle = computed(() => (props.categoryName === undefined ? t('全部笔记') : props.categoryName))
const virtualHeight = computed(() => visibleNotes.value.length * itemHeight)
const virtualOffset = computed(() => visibleRange.value.start * itemHeight)

function openContextMenu(id: string, event: MouseEvent | KeyboardEvent): void {
  const trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined
  const bounds = trigger?.getBoundingClientRect()
  const usePointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)
  contextMenu.value = {
    id,
    x: usePointer ? event.clientX : (bounds?.left ?? 0),
    y: usePointer ? event.clientY : (bounds?.bottom ?? 0),
    trigger,
  }
}

function closeContextMenu(restoreFocus = false): void {
  const trigger = contextMenu.value?.trigger
  contextMenu.value = undefined
  if (restoreFocus) void nextTick(() => trigger?.focus())
}

function focusNote(id: string): void {
  const rows = Array.from(list.value?.querySelectorAll<HTMLElement>('[data-note-id]') ?? [])
  const row =
    rows.find((item) => item.dataset.noteId === id) ?? rows.find((item) => item.dataset.noteId === props.selectedId)
  row?.focus({ preventScroll: true })
}

function runAction(action: NoteAction, id = contextMenu.value?.id): void {
  const note = id === undefined ? undefined : props.notes.find((item) => item.id === id)
  if (note === undefined) return
  closeContextMenu(action === 'togglePin' || action === 'trash')
  switch (action) {
    case 'splitRight':
    case 'splitDown':
      emit('split', note.id, action === 'splitRight' ? 'right' : 'down')
      break
    case 'tags':
    case 'category':
      emit('editMetadata', note, action)
      break
    case 'togglePin':
      emit('togglePin', note.id)
      break
    case 'trash':
      emit('trash', note.id)
      break
  }
}

function handleShortcut(event: KeyboardEvent): void {
  if (event.defaultPrevented || props.loading || list.value?.inert) return
  const action = getNoteShortcut(event)
  if (action === undefined) return
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-note-id]') : null
  const id = contextMenu.value?.id ?? (row !== null && list.value?.contains(row) ? row.dataset.noteId : undefined)
  if (id === undefined) return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) runAction(action, id)
}

watch([() => props.loading, () => props.notes, query], () => closeContextMenu())

function updateVisibleRange(): void {
  closeContextMenu()
  const container = listItems.value?.wrapRef
  if (container === undefined) {
    return
  }
  scrollTop.value = container.scrollTop
  viewportHeight.value = Math.max(container.clientHeight, itemHeight)
  if (
    props.hasMore &&
    !props.loadingMore &&
    container.scrollTop + container.clientHeight >= container.scrollHeight - itemHeight * 3
  ) {
    emit('loadMore')
  }
}

onMounted(() => {
  updateVisibleRange()
  window.addEventListener('resize', updateVisibleRange)
  window.addEventListener('keydown', handleShortcut, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateVisibleRange)
  window.removeEventListener('keydown', handleShortcut, true)
})

defineExpose({ focusNote })
</script>

<template>
  <section ref="list" class="note-list">
    <header class="note-list-header">
      <div class="note-list-heading">
        <h1 class="note-list-title">{{ noteListTitle }}</h1>
        <span class="note-list-count">{{ total ?? notes.length }}</span>
      </div>
      <el-input
        v-model="query"
        class="note-list-search"
        :placeholder="t('搜索笔记')"
        clearable
        @update:model-value="emit('search', $event)"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </header>

    <div v-if="loading" class="note-list-empty">{{ t('正在加载笔记…') }}</div>
    <div v-else-if="error" class="note-list-empty" role="alert">
      <p class="note-list-empty-title">{{ t('无法读取笔记') }}</p>
      <p class="note-list-empty-copy">{{ localizeMessage(error) }}</p>
      <el-button type="primary" @click="emit('retry')">{{ t('重试') }}</el-button>
    </div>
    <div v-else-if="notes.length === 0 && query.trim() === ''" class="note-list-empty">
      <p class="note-list-empty-title">{{ t('从一条笔记开始') }}</p>
      <p class="note-list-empty-copy">{{ t('点击“新建笔记”，内容会自动保存在本机。') }}</p>
      <el-button type="primary" @click="emit('create')">{{ t('新建第一条笔记') }}</el-button>
    </div>
    <div v-else-if="visibleNotes.length === 0" class="note-list-empty">
      <p class="note-list-empty-title">{{ t('没有匹配的笔记') }}</p>
      <p class="note-list-empty-copy">{{ t('换一个关键词，或清空当前搜索。') }}</p>
    </div>
    <el-scrollbar v-else ref="listItems" class="note-list-items" @scroll="updateVisibleRange">
      <div class="note-list-virtual-spacer" :style="{ height: `${virtualHeight}px` }">
        <div class="note-list-virtual-window" :style="{ transform: `translateY(${virtualOffset}px)` }">
          <NoteListItem
            v-for="note in renderedNotes"
            :key="note.id"
            :note="note"
            :selected="note.id === selectedId"
            :search-query="searchQuery ?? query"
            @select="emit('select', $event)"
            @context-menu="openContextMenu"
          />
        </div>
      </div>
      <el-button v-if="hasMore" class="note-list-load-more" text :loading="loadingMore" @click="emit('loadMore')">
        {{ t('加载更多') }}
      </el-button>
    </el-scrollbar>
    <NoteContextMenu
      v-if="contextMenu !== undefined && contextNote !== undefined"
      :key="`${contextMenu.id}:${contextMenu.x}:${contextMenu.y}`"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :note="contextNote"
      @action="runAction"
      @close="closeContextMenu"
    />
  </section>
</template>

<style scoped lang="scss">
.note-list {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-block-size: 0;
}

.note-list-header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-12);
  padding: var(--space-16) var(--space-16) var(--space-12);
  border-block-end: 1px solid var(--color-divider);
  background: var(--color-surface);
}

.note-list-title,
.note-list-empty-title,
.note-list-empty-copy {
  margin: 0;
}

.note-list-heading {
  display: flex;
  align-items: center;
}

.note-list-title {
  color: var(--color-text-primary);
  font-size: 1.0625rem;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.note-list-count {
  margin-inline-start: 7px;
  color: var(--color-text-muted);
  font-family: 'Geist Mono', 'SFMono-Regular', Consolas, monospace;
  font-size: 0.6875rem;
}

.note-list-search {
  grid-column: 1 / -1;
}

.note-list-search :deep(.el-input__wrapper) {
  min-block-size: 38px;
  background: var(--color-surface);
}

.note-list-items {
  min-block-size: 0;
}

.note-list-load-more {
  inline-size: 100%;
}

.note-list-items :deep(.el-scrollbar__view) {
  min-block-size: 100%;
  padding: var(--space-8);
}

.note-list-virtual-spacer {
  position: relative;
  min-block-size: 100%;
}

.note-list-virtual-window {
  position: absolute;
  inset-inline: 0;
  display: grid;
  gap: var(--space-4);
  will-change: transform;
}

.note-list-empty {
  display: grid;
  align-content: center;
  justify-items: start;
  gap: var(--space-12);
  padding: var(--space-24);
}

.note-list-empty-title {
  color: var(--color-text-primary);
  font-weight: 600;
}

.note-list-empty-copy {
  color: var(--color-text-secondary);
  line-height: 1.6;
}
</style>
