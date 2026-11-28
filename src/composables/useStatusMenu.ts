import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { locale } from '@/i18n'
import {
  onNewNoteRequested,
  onOpenNoteRequested,
  setStatusMenuLanguage,
  takeNewNoteRequest,
  takeOpenNoteRequest,
} from '@/services/window'
import { useAppStore } from '@/stores/app'
import { useNotesStore } from '@/stores/notes'

export function useStatusMenu(): void {
  const router = useRouter()
  const app = useAppStore()
  const notes = useNotesStore()
  const unlisteners: (() => void)[] = []
  let disposed = false

  function listenForRequest<T>(
    listen: (handler: () => Promise<void>) => Promise<() => void>,
    take: () => Promise<T>,
    navigate: (request: T) => Promise<void>,
  ): void {
    const listening = shallowRef(false)

    async function receive(): Promise<void> {
      if (app.status !== 'ready') return
      try {
        await router.isReady()
        if (disposed) return
        const request = await take()
        if (!disposed) await navigate(request)
      } catch {}
    }

    watch(
      () => listening.value && app.status === 'ready',
      (ready) => {
        if (ready) void receive()
      },
    )

    onMounted(async () => {
      try {
        const stop = await listen(receive)
        if (disposed) {
          stop()
        } else {
          unlisteners.push(stop)
          listening.value = true
        }
      } catch {}
    })
  }

  listenForRequest(onNewNoteRequested, takeNewNoteRequest, async (requested) => {
    if (!requested) return
    const route = router.currentRoute.value
    if (route.name === 'workbench') {
      await router.replace({ name: 'workbench', query: { ...route.query, create: '1' }, hash: route.hash })
    } else {
      await router.push({ name: 'workbench', query: { create: '1' } })
    }
  })

  listenForRequest(onOpenNoteRequested, takeOpenNoteRequest, async (noteId) => {
    if (!noteId) return
    const destination = { name: 'workbench', query: { note: noteId } }
    if (router.resolve(destination).fullPath === router.currentRoute.value.fullPath) {
      await notes.selectNote(noteId)
    } else {
      await router.push(destination)
    }
  })

  watch(locale, (language) => void setStatusMenuLanguage(language), { immediate: true })

  onBeforeUnmount(() => {
    disposed = true
    unlisteners.forEach((stop) => stop())
  })
}
