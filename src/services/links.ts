import { openUrl } from '@tauri-apps/plugin-opener'

export function getWebUrl(value: string): string | undefined {
  if (!/^https?:\/\//i.test(value)) return undefined
  try {
    const url = new URL(value)
    if (url.username === '' && url.password === '') return url.href
  } catch {
    return undefined
  }
}

export function openWebUrl(url: string): Promise<void> {
  return openUrl(url)
}
