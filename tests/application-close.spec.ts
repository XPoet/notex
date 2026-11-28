import { createPinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useApplicationClose } from '@/composables/useApplicationClose'
import { useNotesStore } from '@/stores/notes'

const { onExitRequested, onHideWindowRequested, hideMainWindow, showMainWindow, exitApplication, messageError } =
  vi.hoisted(() => ({
    onExitRequested: vi.fn(),
    onHideWindowRequested: vi.fn(),
    hideMainWindow: vi.fn(),
    showMainWindow: vi.fn(),
    exitApplication: vi.fn(),
    messageError: vi.fn(),
  }))

vi.mock('@/services/window', () => ({
  onExitRequested,
  onHideWindowRequested,
  hideMainWindow,
  showMainWindow,
  exitApplication,
}))
vi.mock('element-plus', () => ({ ElMessage: { error: messageError } }))

const Host = defineComponent({
  setup() {
    useApplicationClose()
    return () => null
  },
})

async function mountHost() {
  const pinia = createPinia()
  const store = useNotesStore(pinia)
  const flush = vi.spyOn(store, 'flush').mockResolvedValue()
  const wrapper = mount(Host, { global: { plugins: [pinia] } })
  await flushPromises()
  const close: () => Promise<void> = onExitRequested.mock.calls[0][0]
  const hide: () => Promise<void> = onHideWindowRequested.mock.calls[0][0]
  return { wrapper, store, flush, close, hide }
}

describe('应用级静默关闭', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    onExitRequested.mockResolvedValue(vi.fn())
    onHideWindowRequested.mockResolvedValue(vi.fn())
    exitApplication.mockResolvedValue(undefined)
    hideMainWindow.mockResolvedValue(undefined)
    showMainWindow.mockResolvedValue(undefined)
  })

  it('关闭窗口时先保存草稿再隐藏，可以重复关闭窗口', async () => {
    const { wrapper, flush, hide } = await mountHost()
    let finishSave: () => void = () => undefined
    flush.mockImplementationOnce(() => new Promise<void>((resolve) => (finishSave = resolve)))

    const hiding = hide()
    expect(hideMainWindow).not.toHaveBeenCalled()
    finishSave()
    await hiding
    await hide()

    expect(hideMainWindow).toHaveBeenCalledTimes(2)
    expect(exitApplication).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('关闭窗口保存失败时保留窗口，可以重试隐藏', async () => {
    const { wrapper, flush, hide } = await mountHost()
    flush.mockRejectedValueOnce(new Error('save failed'))

    await hide()
    expect(hideMainWindow).not.toHaveBeenCalled()
    expect(messageError).toHaveBeenCalledOnce()

    await hide()
    expect(hideMainWindow).toHaveBeenCalledOnce()
    expect(exitApplication).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('关闭窗口保存期间收到退出请求时只执行退出', async () => {
    const { wrapper, flush, close, hide } = await mountHost()
    let finishSave: () => void = () => undefined
    flush.mockImplementationOnce(() => new Promise<void>((resolve) => (finishSave = resolve)))

    const hiding = hide()
    await close()
    finishSave()
    await hiding

    expect(flush).toHaveBeenCalledOnce()
    expect(hideMainWindow).not.toHaveBeenCalled()
    expect(exitApplication).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('隐藏命令提交后收到退出请求时重新保存草稿并退出', async () => {
    const { wrapper, flush, close, hide } = await mountHost()
    let finishHide: () => void = () => undefined
    hideMainWindow.mockImplementationOnce(() => new Promise<void>((resolve) => (finishHide = resolve)))

    const hiding = hide()
    await flushPromises()
    expect(hideMainWindow).toHaveBeenCalledOnce()
    await close()
    finishHide()
    await hiding

    expect(flush).toHaveBeenCalledTimes(2)
    expect(exitApplication).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('无论处于哪个页面，都在当前草稿保存完成后请求后台备份退出', async () => {
    const { wrapper, flush, close } = await mountHost()
    let finishSave: () => void = () => undefined
    flush.mockImplementationOnce(() => new Promise<void>((resolve) => (finishSave = resolve)))

    const closing = close()
    expect(exitApplication).not.toHaveBeenCalled()
    finishSave()
    await closing

    expect(exitApplication).toHaveBeenCalledOnce()
    expect(messageError).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('保存过程中又有修改时，继续保存最新草稿再退出', async () => {
    const { wrapper, store, flush, close } = await mountHost()
    flush.mockImplementationOnce(async () => {
      store.isDirty = true
    })
    flush.mockImplementationOnce(async () => {
      store.isDirty = false
    })

    await close()

    expect(flush).toHaveBeenCalledTimes(2)
    expect(exitApplication).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('连续关闭请求只触发一次保存和备份', async () => {
    const { wrapper, flush, close } = await mountHost()
    let finishBackup: () => void = () => undefined
    exitApplication.mockImplementationOnce(() => new Promise<void>((resolve) => (finishBackup = resolve)))

    const closing = close()
    await flushPromises()
    await close()
    expect(flush).toHaveBeenCalledOnce()
    expect(exitApplication).toHaveBeenCalledOnce()
    finishBackup()
    await closing
    wrapper.unmount()
  })

  it('退出前保存失败时显示主窗口，允许重试退出', async () => {
    const { wrapper, flush, close } = await mountHost()
    flush.mockRejectedValueOnce(new Error('save failed'))

    await close()
    expect(exitApplication).not.toHaveBeenCalled()
    expect(showMainWindow).toHaveBeenCalledOnce()
    expect(messageError).toHaveBeenCalledOnce()

    await close()
    expect(exitApplication).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('卸载早于监听注册完成时也会注销监听', async () => {
    const stop = vi.fn()
    let finishRegistration: (value: () => void) => void = () => undefined
    onExitRequested.mockImplementationOnce(() => new Promise<() => void>((resolve) => (finishRegistration = resolve)))
    const { wrapper } = await mountHost()
    wrapper.unmount()
    finishRegistration(stop)
    await flushPromises()
    expect(stop).toHaveBeenCalledOnce()
  })
})
