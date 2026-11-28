import { t } from '@/i18n'
import { onBeforeUnmount, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import {
  exitApplication,
  hideMainWindow,
  onExitRequested,
  onHideWindowRequested,
  showMainWindow,
} from '@/services/window'
import { useNotesStore } from '@/stores/notes'

export function useApplicationClose(): void {
  const notesStore = useNotesStore()
  const unlisteners: (() => void)[] = []
  let disposed = false
  let closing = false
  let exitRequested = false

  async function flushDrafts(): Promise<void> {
    do {
      await notesStore.flush()
    } while (notesStore.isDirty)
  }

  async function close(exit: boolean): Promise<void> {
    exitRequested ||= exit
    if (closing) return
    closing = true
    try {
      await flushDrafts()
      if (!exitRequested) {
        await hideMainWindow()
        if (!exitRequested) {
          closing = false
          return
        }
        await flushDrafts()
      }
      await exitApplication()
    } catch {
      if (exitRequested) await showMainWindow()
      closing = false
      exitRequested = false
      ElMessage.error(t('无法完成关闭，请检查笔记保存状态后重试。'))
    }
  }

  function rememberUnlistener(stop: () => void): void {
    if (disposed) {
      stop()
    } else {
      unlisteners.push(stop)
    }
  }

  onMounted(() => {
    void Promise.allSettled([
      onExitRequested(() => close(true)).then(rememberUnlistener),
      onHideWindowRequested(() => close(false)).then(rememberUnlistener),
    ])
  })

  onBeforeUnmount(() => {
    disposed = true
    unlisteners.forEach((stop) => stop())
  })
}
