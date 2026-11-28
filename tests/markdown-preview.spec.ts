import { EditorView } from '@codemirror/view'
import { mount } from '@vue/test-utils'
import { openUrl } from '@tauri-apps/plugin-opener'
import { describe, expect, it, vi } from 'vitest'
import MarkdownPreview from '@/features/editor/MarkdownPreview.vue'
import NoteEditor from '@/features/editor/NoteEditor.vue'
import { getNoteAssetReferences } from '@/features/editor/assetReferences'

vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => undefined) }))

describe('Markdown 阅读模式', () => {
  it('渲染当前草稿并按层级跳转重复标题，切回源码可撤销先前的编辑', async () => {
    const note = {
      id: 'note-1',
      title: '项目笔记',
      content: [
        '# **项目** &amp; 进度',
        '',
        '## 计划',
        '',
        '### 细节',
        '',
        '## 计划',
        '',
        '```markdown',
        '# 代码示例',
        '```',
        '',
        '附录',
        '----',
        '',
        '- [x] 起草',
        '',
        '| 阶段 | 状态 |',
        '| --- | --- |',
        '| 发布 | 待完成 |',
      ].join('\n'),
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
        saveImage: async () => '',
        categories: [],
        tags: [],
        selectedTagIds: [],
        searchQuery: '起草',
      },
      global: {
        stubs: {
          ElButton: { template: '<button><slot /></button>' },
          ElInput: true,
          ElPopover: true,
          ElIcon: true,
          EditorStatusBar: true,
        },
      },
    })

    const editor = EditorView.findFromDOM(wrapper.get('.cm-editor').element)
    if (editor === null) throw new Error('找不到 CodeMirror 编辑器')
    const draft = `${note.content}\n\n未落盘的编辑`
    editor.dispatch({
      changes: { from: note.content.length, insert: '\n\n未落盘的编辑' },
      selection: { anchor: draft.length },
    })
    await wrapper.setProps({ note: { ...note, content: draft } })
    await wrapper.get('button[aria-label="切换到 Markdown 阅读模式"]').trigger('click')

    const preview = wrapper.get('.markdown-preview-content')
    const outline = wrapper.get('nav[aria-label="目录"]')
    expect(wrapper.get('.markdown-editor-source').isVisible()).toBe(false)
    expect(preview.get('h1 strong').text()).toBe('项目')
    expect(preview.get('pre code').text()).toBe('# 代码示例')
    expect(preview.get('table td').text()).toBe('发布')
    expect(preview.get('input[type="checkbox"]').attributes()).toHaveProperty('disabled')
    expect(preview.get('mark').text()).toBe('起草')
    expect(preview.text()).toContain('未落盘的编辑')
    expect(outline.findAll('button').map((button) => button.text())).toEqual([
      '项目 & 进度',
      '计划',
      '细节',
      '计划',
      '附录',
    ])
    const duplicateHeadings = preview.findAll('h2').slice(0, 2)
    expect(new Set(duplicateHeadings.map((heading) => heading.attributes('id'))).size).toBe(2)
    await outline.get('li:nth-child(4) button').trigger('click')
    expect(document.activeElement).toBe(preview.get('h2:nth-of-type(2)').element)

    await wrapper.get('button[aria-label="切换到源码模式"]').trigger('click')
    expect(wrapper.find('.markdown-preview').exists()).toBe(false)
    expect(wrapper.get('.cm-editor').element).toBe(editor.dom)
    expect(editor.state.selection.main.anchor).toBe(draft.length)
    expect(wrapper.emitted('update')).toEqual([[{ title: note.title, content: draft }]])
    await wrapper.get('.cm-content').trigger('keydown', { key: 'z', ctrlKey: true })
    expect(editor.state.doc.toString()).toBe(note.content)

    await wrapper.get('button[aria-label="切换到 Markdown 阅读模式"]').trigger('click')
    await wrapper.setProps({ note: { ...note, id: 'note-2', content: '第二条笔记' } })
    expect(wrapper.find('.markdown-preview').exists()).toBe(false)
    expect(wrapper.get('.cm-content').text()).toBe('第二条笔记')
    wrapper.unmount()
  })

  it('通过现有入口打开笔记资源和网页，按纯文本显示原始 HTML', async () => {
    const content = [
      '![截图](./assets/note/image.png)',
      '',
      '[讲义](./assets/note/handout.pdf)',
      '',
      '[网页](https://example.com/notex)',
      '',
      '![远程图片](https://example.com/image.png)',
      '',
      '[本地路径](file:///tmp/example.txt)',
      '',
      '<h2>原始 HTML</h2>',
    ].join('\n')
    const openAttachment = vi.fn(async () => undefined)
    const wrapper = mount(MarkdownPreview, {
      props: {
        content,
        images: [{ relativePath: 'assets/note/image.png', url: 'blob:local-image', failed: false }],
        attachmentReferences: getNoteAssetReferences(content),
        openAttachment,
      },
    })

    expect(wrapper.get('nav[aria-label="目录"]').text()).toContain('暂无标题')
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.get('article').text()).toContain('<h2>原始 HTML</h2>')
    expect(wrapper.findAll('img').map((img) => img.attributes('src'))).toEqual(['blob:local-image'])
    await wrapper.get('button[aria-label="查看截图"]').trigger('click')
    expect(wrapper.emitted('openImage')).toEqual([['assets/note/image.png']])
    await wrapper.get('button[title="./assets/note/handout.pdf"]').trigger('click')
    expect(openAttachment).toHaveBeenCalledWith('assets/note/handout.pdf')
    await wrapper.get('button[title="https://example.com/notex"]').trigger('click')
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/notex')
    expect(wrapper.find('button[title^="file:"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
