import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { listNoteTags, listTags, setNoteTags, toTagError } from '@/services/tags'
import type { TagError, TagSummary } from '@/types/tags'

export const useTagsStore = defineStore('tags', () => {
  const tags = shallowRef<TagSummary[]>([])
  const noteTagChange = shallowRef<{ noteId: string; tagIds: string[] }>()
  const isLoading = shallowRef(false)
  const error = shallowRef<TagError>()

  async function load(): Promise<void> {
    isLoading.value = true
    try {
      tags.value = await listTags()
      error.value = undefined
    } catch (failure: unknown) {
      error.value = toTagError(failure)
    } finally {
      isLoading.value = false
    }
  }

  async function updateNoteTags(noteId: string, tagIds: string[]): Promise<void> {
    await setNoteTags(noteId, tagIds)
    noteTagChange.value = { noteId, tagIds }
    await load()
  }

  return { tags, noteTagChange, isLoading, error, load, listNoteTags, updateNoteTags }
})
