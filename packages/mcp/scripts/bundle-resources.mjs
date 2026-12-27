#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Copyright (c) 2024-2026 Flavio De Musso

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DASHBOARD_ICON_NAMES, DEFAULT_DASHBOARD_ICON, WIDGET_ONLY_ICON_NAMES } from '@beechcms/core'

const __dirname = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = join(__dirname, '..', '..', '..')
const DOCS_ROOT = join(REPO_ROOT, 'docs')
const OUT_DIR = join(__dirname, '..', 'resources')

/** Curated allowlist. Directories are copied recursively (.md only); single files copied as-is. */
const INCLUDE = [
  { type: 'dir', src: 'api', dest: 'api' },
  { type: 'dir', src: 'build', dest: 'build' },
  { type: 'dir', src: 'features', dest: 'features' },
  { type: 'dir', src: 'manage', dest: 'manage' },
  { type: 'dir', src: 'reference', dest: 'reference' },
  { type: 'file', src: 'start/first-project.md', dest: 'start/first-project.md' },
]

function walkMarkdown(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkMarkdown(full))
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full)
  }
  return out
}

function parseKeywords(raw) {
  if (!raw) return []
  const cleaned = raw.trim().replace(/^\[|\]$/g, '')
  return cleaned
    .split(',')
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
}

function extractMetadata(absPath, fallbackRelPath) {
  const raw = readFileSync(absPath, 'utf8')
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (fm) {
    const title = fm[1].match(/^title:\s*(.+)$/m)?.[1]?.trim()
    const description = fm[1].match(/^description:\s*(.+)$/m)?.[1]?.trim()
    const keywords = parseKeywords(fm[1].match(/^keywords:\s*(.+)$/m)?.[1])
    if (title) return { title, description: description ?? '', keywords }
  }
  const heading = raw.match(/^#{1,2}\s+(.+)$/m)?.[1]?.trim()
  return { title: heading ?? fallbackRelPath, description: '', keywords: [] }
}

rmSync(OUT_DIR, { recursive: true, force: true })
mkdirSync(OUT_DIR, { recursive: true })

const manifest = []

for (const item of INCLUDE) {
  const srcAbs = join(DOCS_ROOT, item.src)
  if (!existsSync(srcAbs)) continue
  if (item.type === 'file') {
    const destAbs = join(OUT_DIR, item.dest)
    mkdirSync(dirname(destAbs), { recursive: true })
    cpSync(srcAbs, destAbs)
    const { title, description, keywords } = extractMetadata(srcAbs, item.dest)
    manifest.push({
      uri: `beechcms-docs://${item.dest}`,
      title,
      description,
      ...(keywords.length > 0 ? { keywords } : {}),
      file: item.dest,
    })
    continue
  }
  const files = walkMarkdown(srcAbs)
  for (const absFile of files) {
    const rel = relative(srcAbs, absFile)
    const destRel = join(item.dest, rel)
    const destAbs = join(OUT_DIR, destRel)
    mkdirSync(dirname(destAbs), { recursive: true })
    cpSync(absFile, destAbs)
    const { title, description, keywords } = extractMetadata(absFile, destRel)
    manifest.push({
      uri: `beechcms-docs://${destRel.split('\\').join('/')}`,
      title,
      description,
      ...(keywords.length > 0 ? { keywords } : {}),
      file: destRel.split('\\').join('/'),
    })
  }
}

// Generated from core's DASHBOARD_ICON_NAMES so the list agents read can never drift from the one the control plane checks.
const ICONS_DOC = 'reference/icons.md'
const ICONS_TITLE = 'Dashboard icon names'
const ICONS_DESCRIPTION = 'The icon names accepted by dashboard.icon and a role icon; any other name renders the default Folder icon.'
writeFileSync(join(OUT_DIR, ICONS_DOC), [
  `# ${ICONS_TITLE}`,
  '',
  '`dashboard.icon` on a seed and `icon` on a role take one of the names below. They are icons from the `reicon-react` kit, not Lucide.',
  `Any other name renders the default \`${DEFAULT_DASHBOARD_ICON}\` icon. \`beech_schema_validate\` and \`beech_schema_plan\` return a warning for an unknown seed \`dashboard.icon\` and name the closest valid icons; creating or updating a role returns the same warning in \`warnings\`.`,
  '',
  ...DASHBOARD_ICON_NAMES.map((name) => `- \`${name}\``),
  '',
  '## Widget icons',
  '',
  "A custom widget's `icon` takes any name above, or one of these. They are not valid on a seed or a role.",
  '',
  ...WIDGET_ONLY_ICON_NAMES.map((name) => `- \`${name}\``),
  '',
].join('\n'))
manifest.push({ uri: `beechcms-docs://${ICONS_DOC}`, title: ICONS_TITLE, description: ICONS_DESCRIPTION, file: ICONS_DOC })

manifest.sort((a, b) => a.uri.localeCompare(b.uri))
writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2))

console.log(`bundle-resources: wrote ${manifest.length} resources to ${OUT_DIR}`)
