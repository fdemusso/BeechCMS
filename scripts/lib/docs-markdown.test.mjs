// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { linkToPath, pageMeta, renderLlmsFull, renderLlmsTxt, toPlainMarkdown } from './docs-markdown.mjs'

const BASE_URL = 'https://docs.example.com/'
const components = { Install: ({ name }) => `\`\`\`bash\nnpm install ${name}\n\`\`\`` }
const plain = (source, path = 'build/deploy.md') => toPlainMarkdown(source, { path, baseUrl: BASE_URL, components })

describe('toPlainMarkdown', () => {
  it('drops the frontmatter and heading ids', () => {
    assert.equal(plain('---\ntitle: Deploy\n---\n\n## Login {#login}\n'), '## Login\n')
  })

  it('replaces a component with its Markdown version', () => {
    assert.equal(plain('Before\n\n<Install name="@beechcms/client" />\n'), 'Before\n\n```bash\nnpm install @beechcms/client\n```\n')
  })

  it('fails on a component without a Markdown version', () => {
    assert.throws(() => plain('<Unknown />'), /build\/deploy\.md: <Unknown>/)
  })

  it('leaves components, links and containers in code untouched', () => {
    const code = '```vue\n<Unknown />\n::: tip\n[a](/b) &lt;\n```\n\nUse `<Unknown />` and `&lt;`.\n'
    assert.equal(plain(code), code)
  })

  it('keeps a longer fence open until its own closing marks', () => {
    const code = '````md\n```js\n<Unknown />\n```\n````\n'
    assert.equal(plain(code), code)
  })

  it('links to the Markdown version of pages, and leaves files and other sites alone', () => {
    const source = '[a](/build/) [b](/start/mcp#x) [c](upgrade) [d](/images/a.webp) [e](https://example.org/x) [f](#here) [g](/)'
    assert.equal(
      plain(source),
      '[a](https://docs.example.com/build/index.md) [b](https://docs.example.com/start/mcp.md#x) ' +
        '[c](https://docs.example.com/build/upgrade.md) [d](https://docs.example.com/images/a.webp) ' +
        '[e](https://example.org/x) [f](#here) [g](https://docs.example.com/index.md)\n'
    )
  })

  it('turns containers and code group labels into text', () => {
    const source = '::: code-group\n\n```bash [macOS and Linux]\nls\n```\n\n:::\n\n::: warning\nCareful.\n:::\n'
    assert.equal(plain(source), 'macOS and Linux:\n\n```bash\nls\n```\n\n**Warning**\nCareful.\n')
  })

  it('decodes the brackets that TypeDoc encodes or escapes', () => {
    assert.equal(plain('\\{ `Promise`&lt;`T`&gt; \\}'), '{ `Promise`<`T`> }\n')
  })
})

describe('index files', () => {
  it('reads the title and description, and falls back to the first heading', () => {
    assert.deepEqual(pageMeta("---\ntitle: 'Deploy'\ndescription: Ship it.\n---\n# Other", 'a.md'), { title: 'Deploy', description: 'Ship it.' })
    assert.deepEqual(pageMeta('# Licence\n', 'a.md'), { title: 'Licence', description: undefined })
  })

  it('maps links to source paths', () => {
    assert.deepEqual(['/', '/build/', '/testing'].map(linkToPath), ['index.md', 'build/index.md', 'testing.md'])
  })

  it('lists pages by section in llms.txt', () => {
    const sections = [{ title: 'Build', pages: [{ path: 'build/index.md', title: 'Build', description: 'All.' }, { path: 'x.md', title: 'X' }] }]
    assert.equal(
      renderLlmsTxt({ title: 'Docs', summary: 'About.', notes: ['Note.'], sections, baseUrl: BASE_URL }),
      '# Docs\n\n> About.\n\nNote.\n\n## Build\n\n- [Build](https://docs.example.com/build/index.md): All.\n- [X](https://docs.example.com/x.md)\n'
    )
  })

  it('names the source of every page in llms-full.txt', () => {
    const full = renderLlmsFull({ title: 'Docs', summary: 'About.', pages: [{ path: 'x.md', markdown: '# X\n' }], baseUrl: BASE_URL })
    assert.equal(full, '# Docs\n\n> About.\n\n---\n\nSource: https://docs.example.com/x.md\n\n# X\n')
  })
})
