import { createPinia, setActivePinia } from 'pinia'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { applyLanguage, locale } from '@/i18n'
import { type AppBootstrapState, useAppStore } from '@/stores/app'
import { useNotesStore } from '@/stores/notes'
import { useSettingsStore } from '@/stores/settings'

const { onNewNoteRequested, onOpenNoteRequested, takeNewNoteRequest, takeOpenNoteRequest, setStatusMenuLanguage } =
  vi.hoisted(() => ({
    onNewNoteRequested: vi.fn(),
    onOpenNoteRequested: vi.fn(),
    takeNewNoteRequest: vi.fn(),
    takeOpenNoteRequest: vi.fn(),
    setStatusMenuLanguage: vi.fn(),
  }))

vi.mock('@/services/window', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/window')>()),
  onNewNoteRequested,
  onOpenNoteRequested,
  takeNewNoteRequest,
  takeOpenNoteRequest,
  setStatusMenuLanguage,
}))

async function mountApp({ path = '/', status = 'ready' }: { path?: string; status?: AppBootstrapState } = {}) {
  const pinia = createPinia()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'workbench', component: { template: '<div data-test="router-view" />' } },
      { path: '/settings', name: 'settings', component: { template: '<div data-test="settings-view" />' } },
    ],
  })
  setActivePinia(pinia)
  const app = useAppStore()
  app.status = status
  await router.push(path)
  await router.isReady()

  const wrapper = mount(App, {
    global: {
      plugins: [pinia, router],
      stubs: {
        AppBootstrap: '<div data-test="app-bootstrap" />',
      },
    },
  })
  await flushPromises()
  const requestNewNote: () => Promise<void> = onNewNoteRequested.mock.calls[0][0]
  const requestOpenNote: () => Promise<void> = onOpenNoteRequested.mock.calls[0][0]
  return { app, pinia, requestNewNote, requestOpenNote, router, wrapper }
}

describe('应用壳', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    onNewNoteRequested.mockResolvedValue(vi.fn())
    onOpenNoteRequested.mockResolvedValue(vi.fn())
    takeNewNoteRequest.mockResolvedValue(false)
    takeOpenNoteRequest.mockResolvedValue(null)
    setStatusMenuLanguage.mockResolvedValue(undefined)
  })

  it('设置页加载时保持已就绪路由，不回退到启动遮罩', async () => {
    const { wrapper } = await mountApp()
    useSettingsStore().isLoading = true
    await flushPromises()

    expect(wrapper.find('[data-test="router-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-test="app-bootstrap"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('在设置页响应状态栏新建，进入已有的新建笔记路由', async () => {
    const { requestNewNote, router, wrapper } = await mountApp({ path: '/settings' })
    takeNewNoteRequest.mockResolvedValueOnce(true)

    await requestNewNote()

    expect(router.currentRoute.value.name).toBe('workbench')
    expect(router.currentRoute.value.query).toEqual({ create: '1' })
    wrapper.unmount()
  })

  it('应用解锁后消费启动期间排入的状态栏新建请求', async () => {
    const { app, requestNewNote, router, wrapper } = await mountApp({ path: '/settings', status: 'locked' })
    takeNewNoteRequest.mockResolvedValueOnce(true)

    await requestNewNote()
    expect(takeNewNoteRequest).not.toHaveBeenCalled()
    expect(router.currentRoute.value.name).toBe('settings')

    app.status = 'ready'
    await flushPromises()

    expect(takeNewNoteRequest).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.query).toEqual({ create: '1' })
    expect(router.currentRoute.value.name).toBe('workbench')
    wrapper.unmount()
  })

  it('在工作台响应状态栏新建时保留当前分类', async () => {
    const { requestNewNote, router, wrapper } = await mountApp({ path: '/?category=work' })
    takeNewNoteRequest.mockResolvedValueOnce(true)

    await requestNewNote()

    expect(router.currentRoute.value.query).toEqual({ category: 'work', create: '1' })
    wrapper.unmount()
  })

  it('从程序坞打开笔记时退出当前分类和标签筛选', async () => {
    const { requestOpenNote, router, wrapper } = await mountApp({ path: '/?category=work&tags=urgent' })
    takeOpenNoteRequest.mockResolvedValueOnce('recent-note')

    await requestOpenNote()

    expect(router.currentRoute.value.query).toEqual({ note: 'recent-note' })
    wrapper.unmount()
  })

  it('同一路由下再次点击程序坞笔记会重新选中该笔记', async () => {
    const { pinia, requestOpenNote, wrapper } = await mountApp({ path: '/?note=recent-note' })
    const selectNote = vi.spyOn(useNotesStore(pinia), 'selectNote').mockResolvedValue(undefined)
    takeOpenNoteRequest.mockResolvedValueOnce('recent-note')

    await requestOpenNote()

    expect(selectNote).toHaveBeenCalledExactlyOnceWith('recent-note')
    wrapper.unmount()
  })

  it('工作区就绪后才消费程序坞打开笔记的请求', async () => {
    const { app, requestOpenNote, router, wrapper } = await mountApp({ path: '/settings', status: 'locked' })
    takeOpenNoteRequest.mockResolvedValueOnce('recent-note')

    await requestOpenNote()
    expect(takeOpenNoteRequest).not.toHaveBeenCalled()

    app.status = 'ready'
    await flushPromises()

    expect(takeOpenNoteRequest).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.name).toBe('workbench')
    expect(router.currentRoute.value.query).toEqual({ note: 'recent-note' })
    wrapper.unmount()
  })

  it('将初始语言及随后更改同步至状态栏', async () => {
    const { wrapper } = await mountApp({ status: 'locked' })
    expect(setStatusMenuLanguage).toHaveBeenCalledWith(locale.value)

    const language = locale.value === 'zh-TW' ? 'en' : 'zh-TW'
    applyLanguage(language)
    await flushPromises()

    expect(setStatusMenuLanguage).toHaveBeenLastCalledWith(language)
    wrapper.unmount()
    applyLanguage(null)
  })
})
