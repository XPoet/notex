import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { AppLanguage } from '@/i18n/locale'

/** 所有页面共用退出入口，先保存草稿再退出。 */
export function onExitRequested(handler: () => Promise<void>): Promise<UnlistenFn> {
  return listen('notex-exit-requested', () => {
    void handler()
  })
}

export function onHideWindowRequested(handler: () => Promise<void>): Promise<UnlistenFn> {
  return listen('notex-hide-window-requested', () => {
    void handler()
  })
}

export function onNewNoteRequested(handler: () => Promise<void>): Promise<UnlistenFn> {
  return listen('notex-new-note-requested', () => {
    void handler()
  })
}

export function takeNewNoteRequest(): Promise<boolean> {
  return invoke<boolean>('take_new_note_request')
}

export function onOpenNoteRequested(handler: () => Promise<void>): Promise<UnlistenFn> {
  return listen('notex-open-note-requested', () => {
    void handler()
  })
}

export function takeOpenNoteRequest(): Promise<string | null> {
  return invoke<string | null>('take_open_note_request')
}

export async function setStatusMenuLanguage(language: AppLanguage): Promise<void> {
  try {
    await invoke<void>('set_status_menu_language', { language })
  } catch {}
}

/** 在首屏绘制完成后显示原生主窗口，避免暴露 WebView 的空白初始帧。 */
export async function showMainWindow(): Promise<void> {
  try {
    await invoke<void>('show_main_window')
  } catch {}
}

export function hideMainWindow(): Promise<void> {
  return invoke<void>('hide_main_window')
}

/** 草稿落盘后隐藏窗口，由 Rust 完成静默压缩备份再退出进程。 */
export async function exitApplication(): Promise<void> {
  await invoke<void>('exit_application')
}
