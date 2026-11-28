<script setup lang="ts">
import { t, localizeMessage } from '@/i18n'
import { computed, onMounted, shallowRef } from 'vue'
import { useCategoriesStore } from '@/stores/categories'
import { useNotesStore } from '@/stores/notes'
import { useTagsStore } from '@/stores/tags'
import { toTagError } from '@/services/tags'
import { UNCATEGORIZED_CATEGORY_ID } from '@/types/categories'
import type { CategoryNode } from '@/types/categories'
import type { NoteSummary } from '@/types/notes'
import { noteMetadataTitle, type NoteMetadataKind } from '@/features/notes/noteActions'

const props = defineProps<{
  note: NoteSummary
  kind: NoteMetadataKind
  saveCategory: (id: string, categoryId: string | undefined) => Promise<boolean>
}>()

const emit = defineEmits<{ close: [] }>()

const categoriesStore = useCategoriesStore()
const notesStore = useNotesStore()
const tagsStore = useTagsStore()
const visible = shallowRef(true)
const isLoading = shallowRef(true)
const isSaving = shallowRef(false)
const loadError = shallowRef<string>()
const saveError = shallowRef<string>()
const initialCategoryId = props.note.categoryId ?? UNCATEGORIZED_CATEGORY_ID
const categoryId = shallowRef(initialCategoryId)
const tagIds = shallowRef<string[]>([])
let initialTagIds: string[] = []
const categoryOptions = computed(() => flattenCategories(categoriesStore.categories))
const hasChanges = computed(() =>
  props.kind === 'category'
    ? categoryId.value !== initialCategoryId
    : tagIds.value.length !== initialTagIds.length || tagIds.value.some((id) => !initialTagIds.includes(id)),
)
const fieldsDisabled = computed(() => isLoading.value || isSaving.value || loadError.value !== undefined)
const canSave = computed(() => visible.value && !fieldsDisabled.value && hasChanges.value)

async function loadOptions(): Promise<void> {
  isLoading.value = true
  loadError.value = undefined
  try {
    if (props.kind === 'category') {
      await categoriesStore.load()
      loadError.value = categoriesStore.error?.message
    } else {
      const [assignedTags] = await Promise.all([tagsStore.listNoteTags(props.note.id), tagsStore.load()])
      loadError.value = tagsStore.error?.message
      initialTagIds = assignedTags.map((tag) => tag.id)
      tagIds.value = initialTagIds
    }
  } catch (failure: unknown) {
    loadError.value = toTagError(failure).message
  } finally {
    isLoading.value = false
  }
}

async function save(): Promise<void> {
  if (!canSave.value) return
  isSaving.value = true
  saveError.value = undefined
  try {
    if (props.kind === 'category') {
      const destination = categoryId.value === UNCATEGORIZED_CATEGORY_ID ? undefined : categoryId.value
      if (!(await props.saveCategory(props.note.id, destination))) return
    } else {
      await notesStore.flush()
      await tagsStore.updateNoteTags(props.note.id, tagIds.value)
      await notesStore.refreshList()
    }
    visible.value = false
  } catch (failure: unknown) {
    saveError.value = notesStore.error?.message ?? toTagError(failure).message
  } finally {
    isSaving.value = false
  }
}

function flattenCategories(categories: CategoryNode[]): CategoryNode[] {
  return categories.flatMap((category) => [category, ...flattenCategories(category.children)])
}

onMounted(loadOptions)
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="noteMetadataTitle(note, kind)"
    width="min(420px, calc(100vw - 32px))"
    append-to-body
    :close-on-click-modal="!isSaving"
    :close-on-press-escape="!isSaving"
    :show-close="!isSaving"
    @closed="emit('close')"
  >
    <div class="note-metadata">
      <p class="note-metadata-title" :title="note.title">{{ note.title.trim() || t('无标题笔记') }}</p>
      <p v-if="isLoading" class="note-metadata-title" role="status">{{ t('正在加载…') }}</p>
      <el-select
        v-else-if="kind === 'category'"
        v-model="categoryId"
        filterable
        :disabled="fieldsDisabled"
        :aria-label="t('分类')"
        :placeholder="t('选择分类')"
      >
        <el-option :label="t('未分类')" :value="UNCATEGORIZED_CATEGORY_ID" />
        <el-option v-for="category in categoryOptions" :key="category.id" :label="category.path" :value="category.id" />
      </el-select>
      <el-select
        v-else
        v-model="tagIds"
        multiple
        filterable
        :disabled="fieldsDisabled"
        :aria-label="t('笔记标签')"
        :placeholder="t('选择标签')"
        :no-data-text="t('还没有标签')"
      >
        <el-option v-for="tag in tagsStore.tags" :key="tag.id" :label="tag.name" :value="tag.id" />
      </el-select>
      <p v-if="loadError || saveError" class="note-metadata-error" role="alert">
        {{ localizeMessage(loadError ?? saveError ?? '') }}
      </p>
    </div>
    <template #footer>
      <el-button :disabled="isSaving" @click="visible = false">{{ t('取消') }}</el-button>
      <el-button v-if="loadError" type="primary" :disabled="isLoading" @click="loadOptions">{{ t('重试') }}</el-button>
      <el-button v-else type="primary" :disabled="!canSave" :loading="isSaving" @click="save">{{
        t('保存')
      }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.note-metadata {
  display: grid;
  gap: var(--space-8);
}

.note-metadata-title,
.note-metadata-error {
  margin: 0;
}

.note-metadata-title {
  overflow: hidden;
  color: var(--color-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-metadata-error {
  color: var(--color-danger);
}
</style>
