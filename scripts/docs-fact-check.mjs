#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import pc from 'picocolors'
import { findLegacyKeyMentions } from './lib/legacy-key-names.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = resolve(__dirname, '..')
const DOCS_DIR = resolve(ROOT_DIR, 'docs')

let failureCount = 0

function error(msg) {
  console.error(pc.red(`  ✖ ${msg}`))
  failureCount++
}

function success(msg) {
  console.log(pc.green(`  ✓ ${msg}`))
}

function header(title) {
  console.log(`\n${pc.bold(pc.cyan(`▶ ${title}`))}`)
}

// -------------------------------------------------------------
// 1. Check Internal Links Integrity
// -------------------------------------------------------------
header('1. Checking Documentation Links Integrity')

function getMarkdownFiles(dir) {
  const results = []
  const entries = readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['.vitepress', 'Sprints', 'personal', 'examples', 'node_modules', 'dist', 'cache'].includes(entry.name)) {
        continue
      }
      results.push(...getMarkdownFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(fullPath)
    }
  }
  return results
}

const mdFiles = getMarkdownFiles(DOCS_DIR)
let linkErrors = 0
let totalLinksChecked = 0

const LINK_REGEX = /\[([^\]]+)\]\(([^)#\s]+)(?:#[^)]*)?\)/g

for (const filePath of mdFiles) {
  const relPath = relative(DOCS_DIR, filePath)
  const content = readFileSync(filePath, 'utf-8')
  let match

  while ((match = LINK_REGEX.exec(content)) !== null) {
    const target = match[2]
    if (target.startsWith('http://') || target.startsWith('https://') || target.startsWith('mailto:') || target.startsWith('tel:')) {
      continue
    }

    totalLinksChecked++
    let candidatePaths

    if (target.startsWith('/')) {
      const clean = target.replace(/^\//, '')
      candidatePaths = [
        join(DOCS_DIR, clean),
        join(DOCS_DIR, `${clean}.md`),
        join(DOCS_DIR, clean, 'index.md'),
        join(DOCS_DIR, 'public', clean)
      ]
    } else {
      const dir = dirname(filePath)
      candidatePaths = [
        join(dir, target),
        join(dir, `${target}.md`),
        join(dir, target, 'index.md')
      ]
    }

    const exists = candidatePaths.some((p) => existsSync(p))
    if (!exists) {
      error(`${relPath}: broken link to "${target}"`)
      linkErrors++
    }
  }
}

if (linkErrors === 0) {
  success(`All ${totalLinksChecked} internal links are valid and resolve to existing pages or assets.`)
}

// -------------------------------------------------------------
// 2. Fact-Checking SDK Imports in Framework Guides
// -------------------------------------------------------------
header('2. Fact-Checking @beechcms/client SDK Imports in Documentation')

// Dynamically import compiled client submodules
let clientBrowser, clientServer, clientRichtext, clientRoot

try {
  clientRoot = await import('../packages/client/dist/index.js')
  clientBrowser = await import('../packages/client/dist/browser/index.js')
  clientServer = await import('../packages/client/dist/server/index.js')
  clientRichtext = await import('../packages/client/dist/richtext/index.js')
} catch (err) {
  console.warn(pc.yellow(`  ⚠ Could not load compiled @beechcms/client modules: ${err.message}`))
}

if (clientRoot && clientBrowser && clientServer && clientRichtext) {
  const packageExports = {
    '@beechcms/client': Object.keys(clientRoot),
    '@beechcms/client/browser': Object.keys(clientBrowser),
    '@beechcms/client/server': Object.keys(clientServer),
    '@beechcms/client/richtext': Object.keys(clientRichtext),
  }

  const frameworkFiles = getMarkdownFiles(join(DOCS_DIR, 'start', 'frameworks'))
  const IMPORT_REGEX = /import\s+\{([^}]+)\}\s+from\s+['"](@beechcms\/client(?:\/[a-z]+)?)['"]/g
  let importsChecked = 0
  let importErrors = 0

  for (const filePath of frameworkFiles) {
    const relPath = relative(DOCS_DIR, filePath)
    const content = readFileSync(filePath, 'utf-8')
    let match

    while ((match = IMPORT_REGEX.exec(content)) !== null) {
      const rawImports = match[1]
      const pkgName = match[2]
      const exportedSymbols = packageExports[pkgName]

      if (!exportedSymbols) {
        error(`${relPath}: Unknown package import path "${pkgName}"`)
        importErrors++
        continue
      }

      const importedSymbols = rawImports
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)

      for (const symbol of importedSymbols) {
        // Skip type imports like `type Post`
        if (symbol.startsWith('type ')) continue
        const cleanSymbol = symbol.split(/\s+as\s+/)[0].trim()

        importsChecked++
        if (!exportedSymbols.includes(cleanSymbol)) {
          error(`${relPath}: Imported symbol "${cleanSymbol}" is NOT exported by "${pkgName}"`)
          importErrors++
        }
      }
    }
  }

  if (importErrors === 0) {
    success(`Verified ${importsChecked} SDK imports across framework guides against actual compiled exports.`)
  }
}

// -------------------------------------------------------------
// 3. Fact-Checking CLI Command Matrix Parity
// -------------------------------------------------------------
header('3. Fact-Checking CLI commands vs the pages that document them')

// The published bin is documented for project owners, the monorepo router (scripts/beech.mjs) for contributors.
const cliDocs = [
  { source: resolve(ROOT_DIR, 'packages/cli/bin/beech.mjs'), page: 'build/cli-workflows.md' },
  { source: resolve(ROOT_DIR, 'scripts/beech.mjs'), page: 'resources/development.md' },
]

for (const { source, page } of cliDocs) {
  const cliDocsPath = resolve(DOCS_DIR, page)
  if (!existsSync(source) || !existsSync(cliDocsPath)) continue
  const docsContent = readFileSync(cliDocsPath, 'utf-8')

  const registeredCommands = []
  const commandsMatch = readFileSync(source, 'utf-8').match(/const COMMANDS = \{([\s\S]*?)\n\}/)
  if (!commandsMatch) {
    error(`No COMMANDS table found in ${source}`)
    continue
  }
  for (const line of commandsMatch[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'))) {
    const match = line.match(/^['"]?([a-zA-Z0-9_:-]+)['"]?\s*:/)
    if (match) registeredCommands.push(match[1])
  }

  {
    const aliasGroups = {
      forms: ['forms', 'form', 'forms:add'],
      'gen-types': ['gen-types', 'gen:types', 'generate:types', 'gen types typescript'],
      'setup:cloudflare': ['setup:cloudflare', 'setup:cf'],
      dev: ['dev', 'start'],
    }

    const checked = new Set()
    let missingDocs = 0

    for (const cmd of registeredCommands) {
      let group = null
      for (const aliases of Object.values(aliasGroups)) {
        if (aliases.includes(cmd)) {
          group = aliases
          break
        }
      }

      if (group) {
        const key = group.join('|')
        if (checked.has(key)) continue
        checked.add(key)
        const documented = group.some((alias) => docsContent.includes(`beech ${alias}`))
        if (!documented) {
          error(`CLI command group [${group.join(', ')}] is missing from ${page}`)
          missingDocs++
        }
      } else {
        if (!docsContent.includes(`beech ${cmd}`)) {
          error(`CLI command "beech ${cmd}" is registered but missing from ${page}`)
          missingDocs++
        }
      }
    }

    if (missingDocs === 0) {
      success(`All ${registeredCommands.length} CLI command aliases of ${relative(ROOT_DIR, source)} are documented in ${page}.`)
    }
  }
}

// -------------------------------------------------------------
// 4. Fact-Checking VitePress Sidebar Links
// -------------------------------------------------------------
header('4. Fact-Checking VitePress Sidebar Navigation Links')

const vitepressConfigPath = resolve(DOCS_DIR, '.vitepress/config.mts')
if (existsSync(vitepressConfigPath)) {
  const configSource = readFileSync(vitepressConfigPath, 'utf-8')
  const LINK_MATCH = /link:\s*['"]([^'"]+)['"]/g
  let sidebarMatches
  let checkedSidebarLinks = 0
  let sidebarErrors = 0

  while ((sidebarMatches = LINK_MATCH.exec(configSource)) !== null) {
    const link = sidebarMatches[1]
    if (link.startsWith('http://') || link.startsWith('https://')) continue

    checkedSidebarLinks++
    const clean = link.replace(/^\//, '')
    const candidates = [
      join(DOCS_DIR, clean),
      join(DOCS_DIR, `${clean}.md`),
      join(DOCS_DIR, clean, 'index.md'),
    ]

    const exists = candidates.some((p) => existsSync(p))
    if (!exists) {
      error(`Sidebar link "${link}" in config.mts points to non-existent file`)
      sidebarErrors++
    }
  }

  if (sidebarErrors === 0) {
    success(`All ${checkedSidebarLinks} sidebar navigation links resolve to valid markdown files.`)
  }
}

// -------------------------------------------------------------
// 5. Fact-Checking MCP Tools Parity
// -------------------------------------------------------------
header('5. Fact-Checking MCP Tools vs docs/reference/mcp-server.md')

const mcpToolsPath = resolve(ROOT_DIR, 'packages/mcp/src/tool-definitions.ts')
const mcpReferencePath = resolve(DOCS_DIR, 'reference/mcp-server.md')
const mcpDocPaths = [mcpReferencePath, resolve(DOCS_DIR, 'start/mcp.md'), resolve(DOCS_DIR, 'build/local-agent.md')]

const mcpToolNames = existsSync(mcpToolsPath)
  ? [...readFileSync(mcpToolsPath, 'utf-8').matchAll(/name:\s*'(beech_[a-z_]+)'/g)].map((m) => m[1])
  : []

if (mcpToolNames.length === 0) {
  error('Could not read MCP tool names from packages/mcp/src/tool-definitions.ts')
} else {
  const knownTools = new Set(mcpToolNames)
  const failuresBefore = failureCount

  if (existsSync(mcpReferencePath)) {
    const reference = readFileSync(mcpReferencePath, 'utf-8')
    for (const tool of mcpToolNames) {
      if (!reference.includes(`\`${tool}\``)) {
        error(`MCP tool "${tool}" is registered in tool-definitions.ts but missing from reference/mcp-server.md`)
      }
    }
  }

  for (const docPath of mcpDocPaths) {
    const docLabel = relative(ROOT_DIR, docPath)
    if (!existsSync(docPath)) {
      error(`${docLabel} is required by the MCP docs but does not exist`)
      continue
    }
    const mentioned = new Set(readFileSync(docPath, 'utf-8').match(/\bbeech_[a-z_]*[a-z]\b/g) ?? [])
    for (const token of mentioned) {
      if (!knownTools.has(token)) error(`${docLabel} mentions unknown MCP tool "${token}"`)
    }
  }

  if (failureCount === failuresBefore) {
    success(`All ${mcpToolNames.length} MCP tools are documented; no unknown beech_* tool names in MCP docs.`)
  }
}

// -------------------------------------------------------------
// 6. Fact-Checking key model names (publishable / secret)
// -------------------------------------------------------------
header('6. Fact-Checking key model names (publishable / secret)')

function getSiteSourceFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['dist', 'cache', 'node_modules'].includes(entry.name)) continue
      results.push(...getSiteSourceFiles(fullPath))
    } else if (entry.isFile() && /\.(vue|ts|mts)$/.test(entry.name)) {
      results.push(fullPath)
    }
  }
  return results
}

{
  const vitepressDir = resolve(DOCS_DIR, '.vitepress')
  const keyModelFiles = [
    ...getMarkdownFiles(DOCS_DIR),
    resolve(ROOT_DIR, 'CHANGELOG.md'),
    ...getSiteSourceFiles(resolve(vitepressDir, 'theme')),
    resolve(vitepressDir, 'config.mts'),
  ].filter((file) => existsSync(file))
  const failuresBefore = failureCount

  for (const file of keyModelFiles) {
    const relPath = relative(ROOT_DIR, file).replaceAll('\\', '/')
    for (const { line, match } of findLegacyKeyMentions(relPath, readFileSync(file, 'utf-8'))) {
      error(`${relPath}:${line}: legacy key name "${match}". Use BEECH_PUBLISHABLE_KEY / BEECH_SECRET_KEY (publishableKey / secretKey).`)
    }
  }

  if (failureCount === failuresBefore) {
    success(`No legacy key names in ${keyModelFiles.length} files (migration sections excepted).`)
  }
}

// -------------------------------------------------------------
// 7. Page type, screenshots and design tokens
// -------------------------------------------------------------
header('7. Checking page types, screenshots and design tokens')

{
  const failuresBefore = failureCount
  const themeDir = resolve(DOCS_DIR, '.vitepress/theme')
  const shots = JSON.parse(readFileSync(join(themeDir, 'shots.json'), 'utf-8'))
  const PAGE_TYPE = /^type: (tutorial|how-to|reference|explanation)$/m
  // The home page and the licence texts have no reader task, so they have no type.
  const UNTYPED = /^(index|LICENSE|LICENSING|IP_PROVENANCE)\.md$|^api\//

  for (const filePath of mdFiles) {
    const page = relative(DOCS_DIR, filePath).replaceAll('\\', '/')
    if (page.startsWith('api/')) continue
    const content = readFileSync(filePath, 'utf-8')
    if (!UNTYPED.test(page)) {
      const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1]?.replaceAll('\r', '') ?? ''
      if (!PAGE_TYPE.test(frontmatter)) error(`${page}: frontmatter has no valid "type" (tutorial, how-to, reference, explanation)`)
    }
    if (/^\s*```mermaid/m.test(content)) error(`${page}: mermaid is not rendered by the site, use <Flow>`)
    for (const [, name] of content.matchAll(/<Shot\b[^>]*?\bname="([^"]+)"/g)) {
      const missing = ['light', 'dark'].filter((theme) => !existsSync(join(DOCS_DIR, `public/images/dashboard/${name}-${theme}.webp`)))
      if (!shots[name] || missing.length > 0) error(`${page}: screenshot "${name}" does not exist, add it to e2e/docs-shots and run pnpm docs:shots`)
    }
  }

  // The site theme repeats the Dashboard tokens. The manifest in the design system decides the values.
  const manifest = readFileSync(resolve(ROOT_DIR, '_config/design_system.html'), 'utf-8')
    .match(/<script type="application\/json" id="design-tokens">([\s\S]*?)<\/script>/)
  const css = readFileSync(join(themeDir, 'tokens.css'), 'utf-8')
  const readBlock = (selector) => {
    const start = css.indexOf(`\n${selector} {`)
    const body = css.slice(start, css.indexOf('\n}', start))
    return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]))
  }
  const light = readBlock(':root')
  const dark = readBlock('.dark')
  for (const token of JSON.parse(manifest[1]).tokens) {
    if (light.has(token.name) && light.get(token.name) !== token.light) error(`tokens.css: ${token.name} is ${light.get(token.name)} in light, the design system says ${token.light}`)
    const darkValue = dark.get(token.name) ?? light.get(token.name)
    if (light.has(token.name) && darkValue !== token.dark) error(`tokens.css: ${token.name} is ${darkValue} in dark, the design system says ${token.dark}`)
  }

  if (failureCount === failuresBefore) {
    success(`Page types are declared, ${Object.keys(shots).length} screenshots are available and the tokens match the design system.`)
  }
}

// -------------------------------------------------------------
// Summary
// -------------------------------------------------------------
console.log('\n' + pc.bold('====================================================='))
if (failureCount === 0) {
  console.log(pc.bold(pc.green('✔ DOCUMENTATION FACT-CHECK PASSED: Code and Docs in 100% parity.')))
  console.log(pc.bold('=====================================================\n'))
  process.exit(0)
} else {
  console.log(pc.bold(pc.red(`✖ DOCUMENTATION FACT-CHECK FAILED with ${failureCount} issue(s).`)))
  console.log(pc.bold('=====================================================\n'))
  process.exit(1)
}
