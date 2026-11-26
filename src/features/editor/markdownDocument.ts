import { Marked } from 'marked'

export interface MarkdownHeading {
  id: string
  fragment: string
  label: string
  level: number
}

const markdown = new Marked({
  gfm: true,
  renderer: {
    html: ({ raw }) => raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  },
})

function headingText(node: Node): string {
  if (node instanceof HTMLImageElement) return node.alt
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  return Array.from(node.childNodes, headingText).join('')
}

export function parseMarkdown(
  content: string,
  prefix: string,
): { body: NodeListOf<ChildNode>; headings: MarkdownHeading[] } {
  // A template keeps parsed nodes inert. The preview only mounts the elements and attributes it supports.
  const template = document.createElement('template')
  try {
    template.innerHTML = markdown.parse(content, { async: false })
  } catch {
    const source = document.createElement('pre')
    source.textContent = content
    template.content.append(source)
  }

  const fragments = new Set<string>()
  const nextSuffix = new Map<string, number>()
  const headings = Array.from(template.content.querySelectorAll('h1, h2, h3, h4, h5, h6'), (heading, index) => {
    const label = headingText(heading).trim()
    const level = Number(heading.localName.slice(1))
    const base =
      label
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
        .replace(/\s+/gu, '-') || 'section'
    let fragment = base
    while (fragments.has(fragment)) {
      const suffix = nextSuffix.get(base) ?? 1
      fragment = `${base}-${suffix}`
      nextSuffix.set(base, suffix + 1)
    }
    fragments.add(fragment)
    const id = `${prefix}-${index}`
    heading.id = id
    return { id, fragment, label, level }
  })

  return { body: template.content.childNodes, headings }
}
