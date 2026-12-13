import { EditorView } from '@codemirror/view'
import { DOMWrapper, flushPromises, mount } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MarkdownEditor from '@/features/editor/MarkdownEditor.vue'
import NoteEditor from '@/features/editor/NoteEditor.vue'
import { assetMarkdown, getNoteAssetReferences } from '@/features/editor/assetReferences'
import type { AttachmentHandlers, SavedAsset } from '@/types/assets'

const { readText, writeText } = vi.hoisted(() => ({ readText: vi.fn(), writeText: vi.fn() }))
vi.mock('@/services/assets', () => ({ loadNoteImage: vi.fn(async () => 'blob:image') }))
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readImage: vi.fn(), readText, writeText }))

const asset: SavedAsset = {
  id: 'file',
  relativePath: 'assets/note/file.pdf',
  originalName: '报告 [终稿].pdf',
  mimeType: 'application/pdf',
  width: null,
  height: null,
  size: 2048,
  modifiedAt: '1',
}

function actions(): AttachmentHandlers {
  return {
    saveFile: vi.fn(async () => assetMarkdown(asset)),
    chooseFiles: vi.fn(async () => [assetMarkdown(asset)]),
    pasteFiles: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    reveal: vi.fn(async () => undefined),
    copy: vi.fn(async () => undefined),
    saveAs: vi.fn(async () => undefined),
  }
}

function editor(content = assetMarkdown(asset), attachments = actions()) {
  return mount(MarkdownEditor, {
    attachTo: document.body,
    props: { noteId: 'note', modelValue: content, saveImage: vi.fn(), attachments, assets: [asset] },
    global: {
      stubs: {
        Transition: false,
        ElPopover: { props: ['visible'], template: '<div v-if="visible"><slot /></div>' },
        ElButton: { template: '<button><slot /></button>' },
        ElImageViewer: true,
      },
    },
  })
}

function pasteEvent(items: { kind: string; type: string; getAsFile: () => File }[] = [], text = ''): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { items, getData: () => text } })
  return event
}

async function getEditorMenuItems(target: Element) {
  const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 100, clientY: 100 })
  target.dispatchEvent(menu)
  expect(menu.defaultPrevented).toBe(true)
  const body = new DOMWrapper(document.body)
  return await vi.waitFor(() => {
    const items = body.findAll('[role="menuitem"]')
    expect(items).toHaveLength(5)
    return items
  })
}

describe('笔记附件', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = new Range()
      range.getBoundingClientRect = () => new DOMRect()
      range.getClientRects = () => Object.assign([], { item: () => null })
      return range
    })
    vi.stubGlobal('URL', Object.assign(URL, { revokeObjectURL: vi.fn() }))
  })
  afterEach(() => vi.restoreAllMocks())

  it('保留带括号的原始文件名，并忽略代码、转义链接和越界路径', () => {
    const markdown = assetMarkdown(asset)
    expect(markdown).toBe('[报告 \\[终稿\\].pdf](./assets/note/file.pdf)')
    const references = getNoteAssetReferences(
      [
        markdown,
        '`[示例](./assets/code.pdf)`',
        '````md\n[示例](./assets/fenced.pdf)\n````',
        '\\[转义](./assets/escaped.pdf)',
        '[越界](./assets/../secret.pdf)',
      ].join('\n'),
    )
    expect(references).toHaveLength(1)
    expect(references[0]).toMatchObject({ relativePath: asset.relativePath, label: asset.originalName, kind: 'file' })
  })

  it('显示图标、文件名和大小，点击通过受控操作打开附件', async () => {
    const attachments = actions()
    const wrapper = editor(undefined, attachments)
    expect(wrapper.get('.cm-attachment-preview svg').exists()).toBe(true)
    expect(wrapper.get('.cm-attachment-name').text()).toBe(asset.originalName)
    expect(wrapper.get('.cm-attachment-detail').text()).toBe('PDF · 2 KB')
    await wrapper.get('.cm-attachment-preview button').trigger('click')
    expect(attachments.open).toHaveBeenCalledWith(asset.relativePath)
    wrapper.unmount()
  })

  it('正文右键菜单可以选择附件并插入链接，工具栏不再提供附件按钮', async () => {
    const attachments = actions()
    const note = {
      id: 'note',
      title: '标题',
      content: '',
      isPinned: false,
      createdAt: '2026-10-26T00:00:00Z',
      updatedAt: '2026-10-26T00:00:00Z',
    }
    const wrapper = mount(NoteEditor, {
      attachTo: document.body,
      props: {
        note,
        saveStatus: 'saved',
        missingAssetCount: 0,
        saveImage: vi.fn(),
        categories: [],
        tags: [],
        selectedTagIds: [],
        attachments,
        assets: [asset],
      },
      global: {
        stubs: {
          Transition: false,
          ElInput: true,
          ElIcon: true,
          ElImageViewer: true,
          ElPopover: { template: '<div><slot name="reference" /></div>' },
          ElButton: { template: '<button><slot /></button>' },
        },
      },
    })

    const toolbar = wrapper.get('.note-editor-actions')
    expect(toolbar.find('[aria-label="添加附件"], [aria-label="选择附件"]').exists()).toBe(false)

    const items = await getEditorMenuItems(wrapper.get('.cm-content').element)
    expect(items.map((item) => item.text())).toEqual(['剪切', '复制', '粘贴', '全选', '选择附件'])
    await vi.waitFor(() => expect(document.activeElement).toBe(items[2]?.element))
    await items.find((item) => item.text() === '选择附件')?.trigger('click')
    await flushPromises()
    expect(attachments.chooseFiles).toHaveBeenCalledOnce()
    expect(wrapper.emitted('update')).toEqual([[{ title: note.title, content: assetMarkdown(asset) }]])
    expect(wrapper.find('.cm-attachment-preview').exists()).toBe(true)
    wrapper.unmount()
  })

  it('将安装包页面的样式 nonce 传给 CodeMirror 的选区样式', () => {
    const style = document.createElement('style')
    style.nonce = 'test-style-nonce'
    document.head.append(style)
    const wrapper = editor('正文')
    try {
      const view = EditorView.findFromDOM(wrapper.get('.cm-editor').element)
      expect(view?.state.facet(EditorView.cspNonce)).toBe(style.nonce)
    } finally {
      wrapper.unmount()
      style.remove()
    }
  })

  it('正文复制事件与右键复制使用同一剪贴板服务，保留多行缩进和选区', () => {
    const wrapper = editor('前文\n甲\n  乙\n后文')
    const view = EditorView.findFromDOM(wrapper.get('.cm-editor').element)
    if (view === null) throw new Error('正文编辑器尚未挂载')
    view.dispatch({ selection: { anchor: 8, head: 3 } })
    const event = new Event('copy', { bubbles: true, cancelable: true })
    view.contentDOM.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(writeText).toHaveBeenCalledExactlyOnceWith('甲\n  乙')
    expect(view.state.selection.main).toMatchObject({ anchor: 8, head: 3 })
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })

  it('在选区外右键时保留选区，菜单获得焦点后仍绘制选区', async () => {
    const wrapper = editor('甲乙丙丁')
    const content = wrapper.get('.cm-content').element
    const view = EditorView.findFromDOM(wrapper.get('.cm-editor').element)
    if (view === null) throw new Error('正文编辑器尚未挂载')
    vi.spyOn(view, 'coordsAtPos').mockImplementation((position) => ({
      left: position * 10,
      right: position * 10,
      top: 0,
      bottom: 20,
    }))
    vi.spyOn(view, 'posAtCoords').mockReturnValue(4)
    view.focus()
    view.dispatch({ selection: { anchor: 1, head: 3 } })

    const [cut] = await getEditorMenuItems(content)
    await vi.waitFor(() => expect(document.activeElement).toBe(cut?.element))
    expect(view.state.selection.main).toMatchObject({ from: 1, to: 3 })
    expect(wrapper.find('.cm-selectionBackground').exists()).toBe(true)

    await cut?.trigger('keydown', { key: 'Escape' })
    expect(document.activeElement).toBe(content)
    expect(view.state.selection.main).toMatchObject({ from: 1, to: 3 })
    wrapper.unmount()
  })

  it('正文右键菜单可以全选、复制、粘贴替换和剪切', async () => {
    const wrapper = editor('原始正文')
    const content = wrapper.get('.cm-content').element
    const view = EditorView.findFromDOM(wrapper.get('.cm-editor').element)
    if (view === null) throw new Error('正文编辑器尚未挂载')
    vi.spyOn(view, 'posAtCoords').mockReturnValue(1)
    const pastedText = '粘贴正文\n第二行'
    readText.mockResolvedValueOnce('粘贴正文\r\n第二行')

    async function selectAction(label: string): Promise<void> {
      const item = (await getEditorMenuItems(content)).find((item) => item.text() === label)
      expect(item).toBeDefined()
      await item?.trigger('click')
      await flushPromises()
    }

    await selectAction('全选')
    await selectAction('复制')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('原始正文')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    await selectAction('粘贴')
    expect(wrapper.emitted('update:modelValue')).toEqual([[pastedText]])
    expect(view.state.selection.main.anchor).toBe(pastedText.length)

    await selectAction('全选')
    await selectAction('剪切')
    expect(writeText).toHaveBeenLastCalledWith(pastedText)
    expect(wrapper.emitted('update:modelValue')).toEqual([[pastedText], ['']])
    wrapper.unmount()
  })

  it('右键菜单可以定位、另存为和移除当前引用，撤销后恢复附件', async () => {
    const attachments = actions()
    const wrapper = editor(undefined, attachments)
    for (const [label, handler] of [
      ['用默认应用打开', attachments.open],
      ['在文件管理器中显示', attachments.reveal],
      ['另存为', attachments.saveAs],
    ] as const) {
      await wrapper.get('.cm-attachment-preview').trigger('contextmenu', { clientX: 100, clientY: 100 })
      await vi.waitFor(() => expect(new DOMWrapper(document.body).findAll('[role="menuitem"]')).toHaveLength(5))
      expect(
        new DOMWrapper(document.body).findAll('[role="menuitem"]').every((item) => item.find('svg').exists()),
      ).toBe(true)
      const button = new DOMWrapper(document.body).findAll('[role="menuitem"]').find((item) => item.text() === label)
      expect(button).toBeDefined()
      await button?.trigger('click')
      expect(handler).toHaveBeenCalledWith(asset.relativePath)
    }
    await wrapper.get('.cm-attachment-preview').trigger('contextmenu')
    await vi.waitFor(() => expect(new DOMWrapper(document.body).findAll('[role="menuitem"]')).toHaveLength(5))
    await new DOMWrapper(document.body)
      .findAll('[role="menuitem"]')
      .find((item) => item.text() === '从笔记中移除')
      ?.trigger('click')
    await flushPromises()
    expect(wrapper.find('.cm-attachment-preview').exists()).toBe(false)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([''])
    await wrapper.get('.cm-content').trigger('keydown', { key: 'z', ctrlKey: true })
    await flushPromises()
    expect(wrapper.find('.cm-attachment-preview').exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(['file', 'image'])('右键或 Control 单击 %s 预览时阻止默认选词，普通左键和菜单继续工作', async (kind) => {
    const attachments = actions()
    const path = kind === 'file' ? asset.relativePath : 'assets/note/image.png'
    const content = kind === 'file' ? assetMarkdown(asset) : `![图片说明.png](./${path})`
    const success = vi.spyOn(ElMessage, 'success').mockReturnValue({ close: vi.fn() })
    const wrapper = editor(content, attachments)
    const editorContent = wrapper.get<HTMLElement>('.cm-content').element
    editorContent.tabIndex = 0
    await flushPromises()
    const target = wrapper.get(kind === 'file' ? '.cm-attachment-name' : '.cm-image-caption')
    for (const options of [{ button: 2 }, { button: 0, ctrlKey: true }]) {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...options })
      target.element.dispatchEvent(down)
      expect(down.defaultPrevented).toBe(true)
    }
    const left = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    target.element.dispatchEvent(left)
    expect(left.defaultPrevented).toBe(false)
    await target.trigger('contextmenu', { button: 2 })
    const body = new DOMWrapper(document.body)
    await vi.waitFor(() => expect(body.findAll('[role="menuitem"]')).toHaveLength(5))
    const copy = body.findAll('[role="menuitem"]').find((item) => item.text() === '复制')
    expect(copy).toBeDefined()
    await copy?.trigger('click')
    await flushPromises()
    expect(attachments.copy).toHaveBeenCalledExactlyOnceWith(path)
    expect(success).toHaveBeenCalledWith('附件已复制到剪贴板。')
    expect(body.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(editorContent)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })

  it('系统剪贴板写入失败时显示实际错误，并保留附件引用', async () => {
    const attachments = actions()
    const message = '无法将附件复制到剪贴板。'
    vi.mocked(attachments.copy).mockRejectedValue({ code: 'ASSET_CLIPBOARD_WRITE_FAILED', message })
    const success = vi.spyOn(ElMessage, 'success').mockReturnValue({ close: vi.fn() })
    const wrapper = editor(undefined, attachments)
    await wrapper.get('.cm-attachment-preview').trigger('contextmenu')
    const body = new DOMWrapper(document.body)
    await vi.waitFor(() => expect(body.findAll('[role="menuitem"]')).toHaveLength(5))
    await body
      .findAll('[role="menuitem"]')
      .find((item) => item.text() === '复制')
      ?.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('pasteError')).toEqual([[message]])
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(success).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('资源菜单支持键盘导航，Escape 关闭并返回编辑器', async () => {
    const wrapper = editor()
    wrapper.get<HTMLElement>('.cm-content').element.tabIndex = 0
    await wrapper.get('.cm-attachment-preview').trigger('contextmenu')
    const body = new DOMWrapper(document.body)
    await vi.waitFor(() => expect(body.findAll('[role="menuitem"]')).toHaveLength(5))
    expect(wrapper.find('.el-dropdown').exists()).toBe(false)
    const items = body.findAll('[role="menuitem"]')
    await vi.waitFor(() => expect(document.activeElement).toBe(items[0]?.element))
    await items[0]?.trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' })
    await flushPromises()
    expect(document.activeElement).toBe(items[1]?.element)
    await items[1]?.trigger('keydown', { key: 'Escape', code: 'Escape' })
    expect(body.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(wrapper.get('.cm-content').element)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })

  it('一次粘贴多个文件时保留顺序，正文使用标准 Markdown 链接', async () => {
    const attachments = actions()
    vi.mocked(attachments.saveFile).mockImplementation(async (file) => `[${file.name}](./assets/note/file.pdf)`)
    const wrapper = editor('', attachments)
    const files = ['甲.pdf', '乙.docx'].map((name) => new File(['data'], name))
    const event = pasteEvent(files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })))
    wrapper.get('.cm-content').element.dispatchEvent(event)
    await flushPromises()
    expect(event.defaultPrevented).toBe(true)
    expect(attachments.saveFile).toHaveBeenCalledTimes(2)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([
      '[甲.pdf](./assets/note/file.pdf)\n[乙.docx](./assets/note/file.pdf)',
    ])
    expect(attachments.pasteFiles).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('在异步查询 Finder 文件前保留剪贴板图片，并保存为内嵌图片', async () => {
    const attachments = actions()
    const wrapper = editor('正文', attachments)
    const imageMarkdown = '![图片](./assets/note/clipboard.png)'
    const saveImage = vi.mocked(wrapper.props('saveImage')).mockResolvedValue(imageMarkdown)
    const bytes = new Uint8Array([1, 2, 3])
    const file = new File([bytes], 'clipboard.png', { type: 'image/png' })
    Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer })
    let readable = true
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: {
        get files() {
          return readable ? [file] : []
        },
        items: [],
        getData: () => '',
      },
    })

    wrapper.get('.cm-content').element.dispatchEvent(event)
    readable = false
    await flushPromises()

    expect(event.defaultPrevented).toBe(true)
    expect(attachments.pasteFiles).toHaveBeenCalledOnce()
    expect(attachments.saveFile).not.toHaveBeenCalled()
    expect(saveImage).toHaveBeenCalledWith(bytes)
    expect(wrapper.emitted('update:modelValue')).toEqual([[`${imageMarkdown}\n正文`]])
    expect(wrapper.find('.cm-image-preview img').exists()).toBe(true)
    wrapper.unmount()
  })

  it('Finder 文件粘贴走原生入口，普通文本粘贴保留文本', async () => {
    const attachments = actions()
    vi.mocked(attachments.pasteFiles).mockResolvedValueOnce([assetMarkdown(asset)])
    const wrapper = editor('', attachments)
    wrapper.get('.cm-content').element.dispatchEvent(pasteEvent())
    await flushPromises()
    expect(wrapper.find('.cm-attachment-preview').exists()).toBe(true)
    const event = new Event('paste', { bubbles: true, cancelable: true })
    let text = '正文'
    Object.defineProperty(event, 'clipboardData', { value: { items: [], getData: () => text } })
    wrapper.get('.cm-content').element.dispatchEvent(event)
    text = ''
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toContain('正文')
    wrapper.unmount()
  })

  it('编辑器卸载后丢弃迟到的附件插入，避免写入另一篇笔记', async () => {
    let complete: ((value: string[]) => void) | undefined
    const attachments = actions()
    vi.mocked(attachments.pasteFiles).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    const wrapper = editor('', attachments)
    wrapper.get('.cm-content').element.dispatchEvent(pasteEvent())
    wrapper.unmount()
    complete?.([assetMarkdown(asset)])
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('取消大附件时不保存文件，也不插入引用', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const attachments = actions()
    const wrapper = editor('', attachments)
    const file = new File(['data'], 'large.pdf')
    Object.defineProperty(file, 'size', { value: 11 * 1024 * 1024 })
    wrapper.get('.cm-content').element.dispatchEvent(pasteEvent([{ kind: 'file', type: '', getAsFile: () => file }]))
    await flushPromises()
    expect(attachments.saveFile).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    wrapper.unmount()
  })
  it('在正文中插入附件时添加换行，不把文件链接与原段落拼接', async () => {
    const attachments = actions()
    const wrapper = editor('已有正文', attachments)
    const file = new File(['data'], '报告.pdf')
    wrapper.get('.cm-content').element.dispatchEvent(pasteEvent([{ kind: 'file', type: '', getAsFile: () => file }]))
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([`${assetMarkdown(asset)}\n已有正文`])
    wrapper.unmount()
  })

  it('Finder 文件 URL 优先于 WebView 生成的位图，保留原文件名和原字节', async () => {
    const attachments = actions()
    vi.mocked(attachments.pasteFiles).mockResolvedValue([assetMarkdown(asset)])
    const wrapper = editor('', attachments)
    const bitmap = new File(['data'], 'image.tiff', { type: 'image/tiff' })
    wrapper
      .get('.cm-content')
      .element.dispatchEvent(pasteEvent([{ kind: 'file', type: 'image/tiff', getAsFile: () => bitmap }]))
    await flushPromises()
    expect(attachments.saveFile).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([assetMarkdown(asset)])
    wrapper.unmount()
  })
  it('同一行多次引用同一附件时，右键移除精确作用于被点击的那一处', async () => {
    const first = `[甲](./${asset.relativePath})`
    const second = `[乙](./${asset.relativePath})`
    const wrapper = editor(`${first} 和 ${second}`)
    await wrapper.findAll('.cm-attachment-preview')[0]?.trigger('contextmenu')
    await vi.waitFor(() => expect(new DOMWrapper(document.body).findAll('[role="menuitem"]')).toHaveLength(5))
    await new DOMWrapper(document.body)
      .findAll('[role="menuitem"]')
      .find((item) => item.text() === '从笔记中移除')
      ?.trigger('click')
    await flushPromises()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([` 和 ${second}`])
    expect(wrapper.findAll('.cm-attachment-preview')).toHaveLength(1)
    wrapper.unmount()
  })
})
