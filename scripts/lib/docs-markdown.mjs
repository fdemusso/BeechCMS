// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Turns the VitePress sources into plain Markdown for AI assistants: one `.md` per page, `llms.txt` (the index) and
// `llms-full.txt` (every guide in one file). `docs/.vitepress/config.mts` calls it at the end of a build.

const FENCE = /^\s*(`{3,}|~{3,})(.*)$/
const INLINE_CODE = /(`+[^`]+`+)/
const SILENT_CONTAINERS = new Set(['v-pre', 'code-group', 'raw'])

/** Splits Markdown into fenced code blocks, which stay as they are, and prose. */
function splitFences(markdown) {
  const blocks = []
  let fence = null
  for (const line of markdown.split('\n')) {
    const match = line.match(FENCE)
    if (fence) {
      blocks.at(-1).lines.push(line)
      const closes = match && match[1][0] === fence[0] && match[1].length >= fence.length && match[2].trim() === ''
      if (closes) fence = null
    } else if (match) {
      fence = match[1]
      blocks.push({ code: true, lines: [line] })
    } else if (blocks.at(-1)?.code === false) {
      blocks.at(-1).lines.push(line)
    } else {
      blocks.push({ code: false, lines: [line] })
    }
  }
  return blocks
}

/** ```` ```bash [macOS] ```` is VitePress syntax: the label becomes a line of text, and only the language stays. */
function plainFence(lines) {
  const [, indent, marks, info] = lines[0].match(/^(\s*)(`{3,}|~{3,})(.*)$/)
  const language = info.trim().match(/^[\w+-]*/)[0]
  const label = info.match(/\[([^\]]+)\]/)?.[1]
  return [...(label ? [`${indent}${label}:`, ''] : []), `${indent}${marks}${language}`, ...lines.slice(1)].join('\n')
}

/** `::: warning Title` becomes a bold line; containers that only change the rendering disappear. */
function plainContainer(line) {
  const match = line.match(/^\s*:::+\s*([\w-]*)\s*(.*)$/)
  if (!match) return line
  const [, kind, title] = match
  if (kind === '' || SILENT_CONTAINERS.has(kind)) return ''
  return `**${title || kind[0].toUpperCase() + kind.slice(1)}**`
}

function parseAttributes(source) {
  return Object.fromEntries([...source.matchAll(/([:\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]))
}

function renderComponents(text, components, path) {
  const render = (part) =>
    part.replace(/<([A-Z]\w*)((?:[^>"]|"[^"]*")*)>/g, (_, name, attributes) => {
      if (!components[name]) throw new Error(`${path}: <${name}> has no plain Markdown version (docs/.vitepress/llms.ts)`)
      return components[name](parseAttributes(attributes))
    })
  return text
    .split(INLINE_CODE)
    .map((part, index) => (index % 2 === 1 ? part : render(part)))
    .join('')
}

/** URL of the Markdown version of a page, from its source path (`build/index.md`). */
export function markdownUrl(path, baseUrl) {
  return new URL(path, baseUrl).href
}

/** Points a link of the site at the Markdown version of its target. Files and other sites keep their address. */
function markdownLink(target, path, baseUrl) {
  if (/^(#|[a-z][a-z\d+.-]*:)/i.test(target)) return target
  const url = new URL(target, markdownUrl(path, baseUrl))
  if (url.pathname.endsWith('/')) url.pathname += 'index.md'
  else if (url.pathname.endsWith('.html')) url.pathname = url.pathname.replace(/\.html$/, '.md')
  else if (!/\.[a-z]\w*$/i.test(url.pathname)) url.pathname += '.md'
  return url.href
}

function plainProse(text, { path, baseUrl }) {
  return text
    .replace(/<!--[^]*?-->/g, '')
    .split(INLINE_CODE)
    .map((part, index) => {
      if (index % 2 === 1) return part
      return part
        .replace(/\]\(([^)\s]+)\)/g, (_, target) => `](${markdownLink(target, path, baseUrl)})`)
        .replace(/[ \t]*\{#[\w-]+\}/g, '')
        .replace(/^\s*<\/?main>\s*$/gm, '')
        .replace(/\\([{}<>])/g, '$1')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&')
    })
    .join('')
}

/**
 * Plain Markdown of one page, without frontmatter, Vue components or VitePress syntax.
 *
 * @param {string} source
 * @param {{ path: string, baseUrl: string, components: Record<string, (props: Record<string, string>) => string> }} options
 * `path` is the source path relative to `docs/`. A component missing from `components` is an error.
 */
export function toPlainMarkdown(source, options) {
  const body = source.replaceAll('\r\n', '\n').replace(/^---\n[^]*?\n---\n/, '')
  // Components come first: they can produce code blocks and links, which the next steps treat like any other.
  const expanded = splitFences(body)
    .map(({ code, lines }) => (code ? lines.join('\n') : renderComponents(lines.join('\n'), options.components, options.path)))
    .join('\n')
  const plain = splitFences(expanded).map(({ code, lines }) =>
    code
      ? plainFence(lines)
      : plainProse(lines.map(plainContainer).join('\n'), options).replace(/\n{3,}/g, '\n\n').replace(/^\n\n|\n\n$/g, '\n')
  )
  return `${plain.join('\n').trim()}\n`
}

/** Title and description of a page: the frontmatter, or the first heading. */
export function pageMeta(source, path) {
  const frontmatter = source.match(/^---\r?\n([^]*?)\r?\n---/)?.[1] ?? ''
  const field = (name) =>
    frontmatter
      .match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1]
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
  const title = field('title') ?? source.match(/^#\s+(.+)$/m)?.[1].trim()
  if (!title) throw new Error(`${path}: no title in the frontmatter and no first-level heading`)
  return { title, description: field('description') }
}

/** Source path of a site link: `/build/` is `build/index.md`, `/testing` is `testing.md`. */
export function linkToPath(link) {
  const path = link.replace(/^\//, '')
  return path === '' || path.endsWith('/') ? `${path}index.md` : `${path}.md`
}

/**
 * @param {{ title: string, summary: string, notes: string[], sections: { title: string, intro?: string, pages: { path: string, title: string, description?: string }[] }[], baseUrl: string }} index
 */
export function renderLlmsTxt({ title, summary, notes, sections, baseUrl }) {
  const entry = (page) =>
    `- [${page.title}](${markdownUrl(page.path, baseUrl)})${page.description ? `: ${page.description}` : ''}`
  const blocks = sections.map(({ title: heading, intro, pages }) =>
    [`## ${heading}`, ...(intro ? [intro] : []), pages.map(entry).join('\n')].join('\n\n')
  )
  return `${[`# ${title}`, `> ${summary}`, ...notes, ...blocks].join('\n\n')}\n`
}

/** @param {{ title: string, summary: string, pages: { path: string, markdown: string }[], baseUrl: string }} input */
export function renderLlmsFull({ title, summary, pages, baseUrl }) {
  const blocks = pages.map(({ path, markdown }) => `Source: ${markdownUrl(path, baseUrl)}\n\n${markdown.trim()}`)
  return `${[`# ${title}\n\n> ${summary}`, ...blocks].join('\n\n---\n\n')}\n`
}
