// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// TypeDoc plugin: gives the index of the API reference and the page of each package a title, a description and a link to
// the guide. TypeDoc alone writes a bare list of names.

import { MarkdownPageEvent } from 'typedoc-plugin-markdown'

/** Packages of `typedoc.json`. A package missing here fails the generation. */
const PACKAGES = {
  '@beechcms/cli': {
    description: 'Functions and options behind the commands of the beech CLI, such as migrations, schema changes and deploy.',
    guide: '[CLI commands](/build/cli-workflows)',
  },
  '@beechcms/client': {
    description: 'TypeScript client for the Public API, with typed queries and writes, webhook verification, rich text and media URLs.',
    guide: '[Client SDK](/reference/client-sdk)',
  },
  '@beechcms/core': {
    description: 'The Botanical Engine, with Seed and Branch types, validation, SQL generation, repositories and shared helpers.',
    guide: '[Schema modeling](/build/schema-modeling)',
  },
  '@beechcms/forms-react': {
    description: 'React components and hook that render the form of a Seed and submit it to the Public API.',
    guide: '[Forms React SDK](/reference/forms-react)',
  },
  '@beechcms/search-client': {
    description: 'Browser client that downloads the search index of a Seed and searches it locally.',
    guide: '[Search client](/reference/search-client)',
  },
  '@beechcms/widget-sdk': {
    description: 'Types, data hooks and card components for custom Dashboard widgets.',
    guide: '[Widget SDK](/reference/widget-sdk)',
  },
}

const INDEX_TITLE = 'TypeScript API'
const INDEX_DESCRIPTION = 'Generated reference of the types, functions and classes that the BeechCMS packages export.'

/** Plain YAML values, like in the other pages: no `: ` inside a title or a description. */
function frontmatter(title, description) {
  return `---\ntitle: ${title}\ndescription: ${description}\n---\n\n`
}

function replaceOnce(contents, pattern, replacement, url) {
  if (!pattern.test(contents)) throw new Error(`typedoc-api-pages: ${url} does not match ${pattern}`)
  return contents.replace(pattern, replacement)
}

function describePackage(name) {
  const entry = PACKAGES[name]
  if (!entry) throw new Error(`typedoc-api-pages: describe ${name} in scripts/typedoc-api-pages.mjs`)
  return entry
}

function renderIndex(contents, url) {
  const names = [...contents.matchAll(/^- \[(@beechcms\/[\w-]+)\]/gm)].map((match) => match[1])
  const rows = names.map((name) => {
    const { description, guide } = describePackage(name)
    return `| [${name}](${name}/index.md) | ${description} | ${guide} |`
  })
  const table = ['| Package | Exports | Guide |', '|---|---|---|', ...rows].join('\n')
  const titled = replaceOnce(contents, /^# .+$/m, `# ${INDEX_TITLE}\n\n${INDEX_DESCRIPTION} To learn how to use a package, start from its guide.`, url)
  return frontmatter(INDEX_TITLE, INDEX_DESCRIPTION) + replaceOnce(titled, /(## Packages\n\n)(?:- .+\n?)+/, `$1${table}\n`, url)
}

function renderPackage(contents, name, url) {
  const { description, guide } = describePackage(name)
  return frontmatter(`API of ${name}`, description) + replaceOnce(contents, /^# .+$/m, `$&\n\n${description} Guide: ${guide}.`, url)
}

/** @param {import('typedoc-plugin-markdown').MarkdownApplication} app */
export function load(app) {
  app.renderer.on(MarkdownPageEvent.END, (page) => {
    const name = page.url.match(/^(@beechcms\/[\w-]+)\/index\.md$/)?.[1]
    if (page.url === 'index.md') page.contents = renderIndex(page.contents, page.url)
    else if (name) page.contents = renderPackage(page.contents, name, page.url)
  })
}
