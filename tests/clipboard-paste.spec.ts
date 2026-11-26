import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useClipboardPaste } from '@/features/editor/useClipboardPaste'
import { readClipboardBitmap, readClipboardText } from '@/services/clipboard'

vi.mock('@/services/clipboard', () => ({
  readClipboardBitmap: vi.fn(),
  readClipboardText: vi.fn(),
}))

describe('右键粘贴', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('优先粘贴原生文件，保留附件的块级插入方式', async () => {
    const insertText = vi.fn()
    const markdown = '[报告.pdf](./assets/note/report.pdf)'
    const { pasteFromClipboard } = useClipboardPaste({
      insertText,
      onError: vi.fn(),
      saveImage: vi.fn(),
      pasteFiles: async () => [markdown],
    })

    await pasteFromClipboard()

    expect(insertText).toHaveBeenCalledWith(markdown, true)
    expect(readClipboardText).not.toHaveBeenCalled()
    expect(readClipboardBitmap).not.toHaveBeenCalled()
  })

  it('剪贴板没有文件或文本时尝试读取位图，剪贴板为空时不报错', async () => {
    vi.mocked(readClipboardText).mockRejectedValue(new Error('No text'))
    vi.mocked(readClipboardBitmap).mockRejectedValue(new Error('No image'))
    const insert = vi.fn()
    const onError = vi.fn()
    const { pasteFromClipboard } = useClipboardPaste({
      insertText: vi.fn(),
      createInserter: () => insert,
      onError,
      saveImage: vi.fn(),
      pasteFiles: async () => undefined,
    })

    await pasteFromClipboard()

    expect(readClipboardBitmap).toHaveBeenCalledOnce()
    expect(insert).toHaveBeenCalledWith('', true)
    expect(onError).not.toHaveBeenCalled()
  })
})
