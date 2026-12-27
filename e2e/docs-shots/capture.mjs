// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// `pnpm docs:shots [name...]`: takes the documentation screenshots, in the light and dark theme, from the built
// Dashboard. Writes docs/public/images/dashboard/<name>-<theme>.webp and the sizes read by the <Shot> component.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { ADMIN, addContent, configureViews, setUp } from './prepare.mjs'
import { DASHBOARD, startServers } from './server.mjs'
import { FILTER_SHOTS, SETUP_SHOTS, SHOTS } from './shots.mjs'

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), '../../docs')
const OUTPUT = join(DOCS, 'public/images/dashboard')
const SIZES = join(DOCS, '.vitepress/theme/shots.json')
const VIEWPORT = { width: 1280, height: 800 }
const SCALE = 2

const only = process.argv.slice(2)
const sizes = JSON.parse(readFileSync(SIZES, 'utf8'))
const failures = []

async function capture(context, shots, theme) {
  for (const [name, prepare] of Object.entries(shots)) {
    if (only.length > 0 && !only.includes(name)) continue
    const page = await context.newPage()
    try {
      const wanted = await prepare(page)
      await page.waitForLoadState('networkidle')
      await page.mouse.move(0, 0)
      const area = wanted ?? { x: 0, y: 0, ...VIEWPORT }
      const x = Math.max(0, Math.floor(area.x))
      const y = Math.max(0, Math.floor(area.y))
      const clip = {
        x,
        y,
        width: Math.min(VIEWPORT.width, Math.ceil(area.x + area.width)) - x,
        height: Math.min(VIEWPORT.height, Math.ceil(area.y + area.height)) - y,
      }
      const image = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })
      await sharp(image).webp({ quality: 86 }).toFile(join(OUTPUT, `${name}-${theme}.webp`))
      sizes[name] = { width: clip.width, height: clip.height }
      console.log(`${name} (${theme}): ${clip.width}x${clip.height}`)
    } catch (error) {
      failures.push(`${name} (${theme})`)
      console.error(`${name} (${theme}) failed: ${error.message.split('\n').slice(0, 3).join(' ')}`)
      await page.screenshot({ path: join(dirname(fileURLToPath(import.meta.url)), '../test-results', `docs-${name}-${theme}.png`) })
    } finally {
      await page.close()
    }
  }
}

async function signIn(context) {
  const page = await context.newPage()
  await page.goto('login')
  await page.getByLabel('Email').fill(ADMIN.email)
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.password)
  await page.keyboard.press('Enter')
  await page.waitForURL((url) => !url.pathname.includes('login'))
  await page.close()
}

mkdirSync(OUTPUT, { recursive: true })
// DOCS_SHOTS_ATTACH: reuse servers that are already running and filled, while writing a new screenshot.
const attached = Boolean(process.env.DOCS_SHOTS_ATTACH)
const stop = attached ? () => {} : await startServers()
const browser = await chromium.launch()
try {
  const contexts = {}
  for (const theme of ['light', 'dark']) {
    contexts[theme] = await browser.newContext({
      baseURL: `${DASHBOARD}/admin/`,
      viewport: VIEWPORT,
      deviceScaleFactor: SCALE,
      colorScheme: theme,
      locale: 'en-GB',
      timezoneId: 'Europe/Rome',
      reducedMotion: 'reduce',
    })
    contexts[theme].setDefaultTimeout(10_000)
    if (!attached) await capture(contexts[theme], SETUP_SHOTS, theme)
  }
  if (!attached) {
    await setUp()
    await addContent()
  }
  for (const theme of ['light', 'dark']) {
    await signIn(contexts[theme])
    await capture(contexts[theme], SHOTS, theme)
  }
  for (const theme of ['light', 'dark']) {
    await capture(contexts[theme], FILTER_SHOTS, theme)
    if (!attached) await configureViews()
  }
} finally {
  await browser.close()
  stop()
  writeFileSync(SIZES, `${JSON.stringify(Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`)
}
if (failures.length > 0) {
  console.error(`Failed: ${failures.join(', ')}`)
  process.exitCode = 1
}
