import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.hoisted(() => vi.fn())
const listen = vi.hoisted(() => vi.fn())

vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen }))

import {
  exitApplication,
  hideMainWindow,
  onExitRequested,
  onHideWindowRequested,
  onNewNoteRequested,
  onOpenNoteRequested,
  setStatusMenuLanguage,
  showMainWindow,
  takeNewNoteRequest,
  takeOpenNoteRequest,
} from '@/services/window'

describe('window service', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each([
    [onExitRequested, 'notex-exit-requested'],
    [onHideWindowRequested, 'notex-hide-window-requested'],
    [onNewNoteRequested, 'notex-new-note-requested'],
    [onOpenNoteRequested, 'notex-open-note-requested'],
  ])('转发原生事件 %s，并返回注销函数', async (subscribe, event) => {
    const stop = vi.fn()
    listen.mockResolvedValueOnce(stop)
    const handler = vi.fn().mockResolvedValue(undefined)

    expect(await subscribe(handler)).toBe(stop)
    expect(listen).toHaveBeenCalledWith(event, expect.any(Function))
    listen.mock.calls[0][1]()
    expect(handler).toHaveBeenCalledOnce()
  })
  it('只请求受控的主窗口显示命令', async () => {
    invoke.mockResolvedValue(undefined)

    await showMainWindow()

    expect(invoke).toHaveBeenCalledWith('show_main_window')
  })

  it('静态预览缺少原生 IPC 时保持页面可用', async () => {
    invoke.mockRejectedValue(new Error('Tauri IPC unavailable'))

    await expect(showMainWindow()).resolves.toBeUndefined()
  })

  it('通过受控原生命令退出应用', async () => {
    invoke.mockResolvedValue(undefined)

    await exitApplication()

    expect(invoke).toHaveBeenCalledWith('exit_application')
  })

  it('通过受控原生命令隐藏主窗口', async () => {
    await hideMainWindow()

    expect(invoke).toHaveBeenCalledWith('hide_main_window')
  })

  it('取出待处理的状态栏新建请求', async () => {
    invoke.mockResolvedValue(true)

    await expect(takeNewNoteRequest()).resolves.toBe(true)
    expect(invoke).toHaveBeenCalledWith('take_new_note_request')
  })

  it('取出程序坞待打开的笔记 ID', async () => {
    invoke.mockResolvedValue('recent-note')

    await expect(takeOpenNoteRequest()).resolves.toBe('recent-note')
    expect(invoke).toHaveBeenCalledWith('take_open_note_request')
  })

  it('将应用语言传给原生状态栏，并允许在静态预览中缺少原生命令', async () => {
    invoke.mockRejectedValue(new Error('Tauri IPC unavailable'))

    await expect(setStatusMenuLanguage('zh-TW')).resolves.toBeUndefined()
    expect(invoke).toHaveBeenCalledWith('set_status_menu_language', { language: 'zh-TW' })
  })
})
