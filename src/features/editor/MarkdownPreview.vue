<script setup lang="ts">
import { computed, h, useId, useTemplateRef, watch } from 'vue'
import type { VNodeChild } from 'vue'
import { ElMessage } from 'element-plus'
import HighlightedText from '@/components/HighlightedText.vue'
import type { NoteImage } from '@/composables/useNoteImages'
import { t } from '@/i18n'
import { getWebUrl, openWebUrl } from '@/services/links'
import type { NoteAssetReference } from './assetReferences'
import { parseMarkdown } from './markdownDocument'

const props = defineProps<{
  content: string
  images: readonly NoteImage[]
  attachmentReferences: readonly NoteAssetReference[]
  openAttachment?: (path: string) => Promise<void>
  searchQuery?: string
}>()
const emit = defineEmits<{
  openImage: [path: string]
  imageError: [path: string]
  error: [error: unknown]
  visibleImages: [paths: readonly string[]]
}>()

const scrollArea = useTemplateRef<HTMLElement>('scrollArea')
const prefix = `markdown-${useId()}`
const documentPreview = computed(() => parseMarkdown(props.content, prefix))
const headings = computed(() => documentPreview.value.headings)
const firstLevel = computed(() => headings.value.reduce((level, heading) => Math.min(level, heading.level), 6))
const imagesByPath = computed(() => new Map(props.images.map((image) => [image.relativePath, image])))
const imagePaths = computed(() => props.images.map((image) => image.relativePath).join('\n'))
const attachmentPaths = computed(() => new Set(props.attachmentReferences.map((reference) => reference.relativePath)))
const textTags = new Set([
  'blockquote',
  'br',
  'code',
  'del',
  'em',
  'hr',
  'li',
  'p',
  'pre',
  'strong',
  'tbody',
  'thead',
  'tr',
  'ul',
])

function goToHeading(id: string): void {
  const scroller = scrollArea.value
  if (scroller === null) return
  const heading = scroller.ownerDocument.getElementById(id)
  if (heading === null || !scroller.contains(heading)) return
  scroller.scrollTop += heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16
  heading.focus({ preventScroll: true })
}

function linkAction(href: string): (() => void) | undefined {
  if (href.startsWith('#')) {
    try {
      const fragment = decodeURIComponent(href.slice(1)).toLowerCase()
      const target = headings.value.find((heading) => heading.fragment === fragment)
      if (target !== undefined) return () => goToHeading(target.id)
    } catch {
      return undefined
    }
  }
  const path = href.replace(/^\.\//, '')
  const openAttachment = props.openAttachment
  if (openAttachment !== undefined && attachmentPaths.value.has(path)) {
    return () => void openAttachment(path).catch((error: unknown) => emit('error', error))
  }
  const url = getWebUrl(href)
  if (url !== undefined) return () => void openWebUrl(url).catch(() => ElMessage.error(t('无法打开链接，请重试。')))
}

function renderImage(element: HTMLElement): VNodeChild {
  const path = (element.getAttribute('src') ?? '').replace(/^\.\//, '')
  const alt = element.getAttribute('alt') || t('图片')
  const image = imagesByPath.value.get(path)
  if (image === undefined) return h('span', { title: t('图片无法读取') }, alt)

  const child =
    image.url !== undefined && !image.failed
      ? h('img', { src: image.url, alt, loading: 'lazy', onError: () => emit('imageError', path) })
      : `${alt} · ${image.failed ? t('图片无法读取') : t('图片加载中…')}`
  const attributes = { class: 'markdown-preview-image', 'data-preview-image': path }
  if (element.closest('a') !== null) return h('span', attributes, child)
  return h(
    'button',
    {
      ...attributes,
      type: 'button',
      disabled: image.url === undefined || image.failed,
      'aria-label': t('查看{value1}', { value1: alt }),
      onClick: () => emit('openImage', path),
    },
    [child],
  )
}

function renderNode(node: Node): VNodeChild {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? ''
    return props.searchQuery?.trim() && text.trim() ? h(HighlightedText, { text, query: props.searchQuery }) : text
  }
  if (!(node instanceof HTMLElement)) return null

  const tag = node.localName
  if (tag === 'img') return renderImage(node)
  const children = Array.from(node.childNodes, renderNode)
  if (/^h[1-6]$/.test(tag)) return h(tag, { id: node.id, tabindex: -1 }, children)
  if (tag === 'a') {
    const href = node.getAttribute('href') ?? ''
    const action = linkAction(href)
    return action === undefined
      ? h('span', children)
      : h(
          'button',
          { type: 'button', class: 'markdown-preview-link', title: node.title || href, onClick: action },
          children,
        )
  }
  if (tag === 'input') return h('input', { type: 'checkbox', checked: node.hasAttribute('checked'), disabled: true })
  if (tag === 'ol') return h('ol', { start: node.getAttribute('start') }, children)
  if (tag === 'table') return h('div', { class: 'markdown-preview-table' }, [h('table', children)])
  if (tag === 'th' || tag === 'td') {
    const align = node.getAttribute('align')
    return h(tag, { align: align === 'left' || align === 'center' || align === 'right' ? align : undefined }, children)
  }
  return textTags.has(tag) ? h(tag, children) : children
}

function PreviewContent(): VNodeChild {
  return Array.from(documentPreview.value.body, renderNode)
}

watch(
  [scrollArea, documentPreview, imagePaths],
  ([area], _, onCleanup) => {
    if (area === null) return
    const images = area.querySelectorAll<HTMLElement>('[data-preview-image]')
    if (typeof IntersectionObserver === 'undefined') {
      emit(
        'visibleImages',
        Array.from(images, (image) => image.dataset.previewImage ?? ''),
      )
      return
    }
    const visible = new Map<Element, string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const path = entry.target.getAttribute('data-preview-image')
          if (entry.isIntersecting && path !== null) visible.set(entry.target, path)
          else visible.delete(entry.target)
        }
        emit('visibleImages', [...new Set(visible.values())])
      },
      { root: area, rootMargin: '240px 0px' },
    )
    images.forEach((image) => observer.observe(image))
    onCleanup(() => observer.disconnect())
  },
  { flush: 'post' },
)

defineExpose({ focus: () => scrollArea.value?.focus() })
</script>

<template>
  <div class="markdown-preview">
    <div class="markdown-preview-layout">
      <nav class="markdown-preview-outline" :aria-label="t('目录')">
        <p class="markdown-preview-outline-title">{{ t('目录') }}</p>
        <ul v-if="headings.length > 0">
          <li v-for="heading in headings" :key="heading.id" :style="{ '--heading-indent': heading.level - firstLevel }">
            <button type="button" :title="heading.label" @click="goToHeading(heading.id)">
              {{ heading.label || t('未命名标题') }}
            </button>
          </li>
        </ul>
        <p v-else class="markdown-preview-outline-empty">{{ t('暂无标题') }}</p>
      </nav>
      <div ref="scrollArea" class="markdown-preview-scroll" tabindex="0" role="region" :aria-label="t('笔记正文')">
        <article class="markdown-preview-content">
          <PreviewContent />
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.markdown-preview {
  container-type: size;
  block-size: 100%;
  min-inline-size: 0;
}

.markdown-preview-layout {
  display: grid;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr) clamp(136px, 25%, 192px);
  block-size: 100%;
}

.markdown-preview-scroll,
.markdown-preview-outline ul {
  overflow: auto;
  scrollbar-color: rgb(144 147 153 / 35%) transparent;
  scrollbar-width: thin;
}

.markdown-preview-scroll {
  grid-area: 1 / 1;
}

.markdown-preview-outline {
  display: flex;
  grid-area: 1 / 2;
  flex-direction: column;
  min-block-size: 0;
  overflow: hidden;
  padding: var(--space-20) 0 var(--space-16) var(--space-12);
  border-inline-start: 1px solid var(--color-divider);
  color: var(--color-text-secondary);
  font-size: var(--font-size-sm);
}

.markdown-preview-outline-title {
  flex: 0 0 auto;
  margin: 0 0 var(--space-8);
  padding-inline-start: var(--space-8);
  color: var(--color-text-primary);
  font-weight: 600;
}

.markdown-preview-outline-empty {
  margin: 0;
  padding-inline-start: var(--space-8);
}

.markdown-preview-outline ul {
  min-block-size: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}

.markdown-preview-outline button {
  display: block;
  inline-size: 100%;
  min-block-size: 28px;
  overflow: hidden;
  padding: var(--space-4) var(--space-8);
  padding-inline-start: calc(var(--space-8) + var(--heading-indent) * 8px);
  border: 0;
  border-radius: var(--radius-8);
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: inherit;
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.markdown-preview-outline button:hover {
  background: var(--color-accent-soft);
  color: var(--color-text-primary);
}

.markdown-preview-scroll:focus-visible,
.markdown-preview-outline button:focus-visible,
.markdown-preview-content :deep(button:focus-visible) {
  outline: 2px solid var(--color-accent);
  outline-offset: -2px;
}

.markdown-preview-content {
  max-inline-size: 78ch;
  padding: var(--space-20) var(--space-20) var(--space-32) 0;
  font-size: var(--editor-font-size);
  line-height: 1.75;
  overflow-wrap: anywhere;
}

.markdown-preview-content :deep(:is(h1, h2, h3, h4, h5, h6)) {
  margin-block: 1.35em 0.45em;
  font-weight: 650;
  line-height: 1.35;
}

.markdown-preview-content :deep(h1) {
  font-size: 1.65em;
}

.markdown-preview-content :deep(h2) {
  font-size: 1.4em;
}

.markdown-preview-content :deep(h3) {
  font-size: 1.2em;
}

.markdown-preview-content :deep(:is(h4, h5, h6)) {
  font-size: 1em;
}

.markdown-preview-content > :deep(:first-child) {
  margin-block-start: 0;
}

.markdown-preview-content :deep(:is(ul, ol)) {
  padding-inline-start: 1.65em;
}

.markdown-preview-content :deep(blockquote) {
  margin-inline: 0;
  padding-inline-start: var(--space-12);
  border-inline-start: 3px solid var(--color-border);
  color: var(--color-text-secondary);
}

.markdown-preview-content :deep(hr) {
  margin-block: var(--space-24);
  border: 0;
  border-block-start: 1px solid var(--color-divider);
}

.markdown-preview-content :deep(pre) {
  overflow: auto;
  padding: var(--space-12) var(--space-16);
  border: 1px solid var(--color-divider);
  border-radius: var(--radius-8);
  background: var(--color-surface);
}

.markdown-preview-content :deep(:not(pre) > code) {
  padding: 0.12em 0.35em;
  border-radius: 4px;
  background: var(--color-accent-soft);
}

.markdown-preview-content :deep(.markdown-preview-table) {
  overflow: auto;
  margin-block: var(--space-16);
}

.markdown-preview-content :deep(table) {
  border-collapse: collapse;
}

.markdown-preview-content :deep(:is(th, td)) {
  padding: var(--space-4) var(--space-12);
  border: 1px solid var(--color-border);
}

.markdown-preview-content :deep(th) {
  background: var(--color-surface);
}

.markdown-preview-content :deep(button.markdown-preview-link),
.markdown-preview-content :deep(button.markdown-preview-image) {
  max-inline-size: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: inherit;
}

.markdown-preview-content :deep(button.markdown-preview-link) {
  color: color-mix(in srgb, var(--color-accent) 65%, var(--color-text-primary));
  cursor: pointer;
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-underline-offset: 0.18em;
}

.markdown-preview-content :deep(.markdown-preview-image) {
  vertical-align: middle;
}

.markdown-preview-content :deep(.markdown-preview-image:not(:disabled) img) {
  cursor: zoom-in;
}

.markdown-preview-content :deep(.markdown-preview-image img) {
  display: block;
  max-inline-size: 100%;
  max-block-size: 54vh;
  border-radius: var(--radius-8);
  object-fit: contain;
}

@container (max-width: 560px) {
  .markdown-preview-layout {
    grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
  }

  .markdown-preview-scroll {
    grid-area: 2 / 1;
  }

  .markdown-preview-outline {
    grid-area: 1 / 1;
    max-block-size: min(126px, 40cqh);
    padding: var(--space-8) 0;
    border-inline-start: 0;
    border-block-end: 1px solid var(--color-divider);
  }

  .markdown-preview-outline ul {
    max-block-size: 84px;
  }

  .markdown-preview-content {
    padding-inline-end: var(--space-8);
  }
}
</style>
