// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// One entry per screenshot: bring the page to the state the documentation describes, then return what to keep.
// `name` is what a page writes in <Shot name="...">.

const PADDING = 16

/** The smallest rectangle around every locator, plus a margin. */
export async function around(locators, padding = PADDING) {
  const boxes = []
  for (const locator of locators) {
    const box = await locator.boundingBox()
    if (!box) throw new Error(`Nothing to crop at ${locator}`)
    boxes.push(box)
  }
  const left = Math.min(...boxes.map((box) => box.x)) - padding
  const top = Math.min(...boxes.map((box) => box.y)) - padding
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + padding
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + padding
  return { x: left, y: top, width: right - left, height: bottom - top }
}

const button = (page, name) => page.getByRole('button', { name, exact: true })
const dialog = (page) => page.getByRole('dialog').last()
const popover = (page) => page.locator('[role="menu"], [data-slot="popover-content"]').last()
const heading = (page) => page.locator('main h1').first()
const table = (page) => page.locator('main table').first()
// An open menu hides the rest of the page from assistive technology, and so from role queries.
const newButton = (page) => page.getByRole('button', { name: 'New', exact: true, includeHidden: true }).first()
const viewTab = (page, name) => page.locator('main').getByText(name, { exact: true }).first()

async function openView(page, slug, view) {
  await page.goto(`content/${slug}`)
  await viewTab(page, view).click()
  await page.waitForTimeout(500)
}

/** A settings tab, on one of its sections. */
const settings = (tab, section) => async (page) => {
  await page.goto(`?settings=${tab}`)
  await dialog(page).waitFor()
  await page.waitForTimeout(700)
  if (section) await button(dialog(page), section).first().click()
  await page.waitForTimeout(700)
  return around([dialog(page)], 0)
}

async function openEntry(page, slug, title) {
  await openView(page, slug, 'Table')
  await table(page).getByRole('row').filter({ hasText: title }).first().getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('menuitem', { name: /^Edit/ }).click()
  await dialog(page).waitFor()
  await page.waitForTimeout(700)
}

/**
 * Only the top of a settings tab. The recent activity further down names the city of whoever takes the screenshots,
 * and the list of sessions grows from one theme to the next.
 */
const settingsTop = (tab, section, height) => async (page) => ({ ...(await settings(tab, section)(page)), height })

export const SHOTS = {
  home: async (page) => {
    await page.goto('')
    await page.getByText('Plan Distribution').waitFor()
    return null
  },
  'home-builder': async (page) => {
    await page.goto('')
    await button(page, 'Customize').click()
    await page.waitForTimeout(700)
    return null
  },
  sidebar: async (page) => {
    await page.goto('')
    return around([page.locator('[data-sidebar="sidebar"]').first()], 0)
  },
  'content-kanban': async (page) => {
    await openView(page, 'ticket', 'Kanban')
    return around([heading(page), button(page, 'Trash'), page.locator('main')], 0)
  },
  'content-gallery': async (page) => {
    await openView(page, 'articoli', 'Gallery')
    return around([viewTab(page, 'Table'), newButton(page), page.locator('main')], 0)
  },
  'entry-editor': async (page) => {
    await openEntry(page, 'articoli', 'What changed in the autumn release')
    return around([dialog(page)], 0)
  },
  'drafts-hub': async (page) => {
    await page.goto('drafts')
    return around([heading(page), newButton(page), table(page)])
  },
  'draft-compare': async (page) => {
    await page.goto('drafts')
    await button(page, 'Open menu').nth(1).click()
    await page.getByRole('menuitem', { name: /compare/i }).click()
    await page.waitForTimeout(700)
    return around([dialog(page)], 0)
  },
  'template-menu': async (page) => {
    await openView(page, 'articoli', 'Table')
    await button(page, 'Templates').click()
    await page.waitForTimeout(500)
    return around([newButton(page), popover(page)])
  },
  'template-editor': async (page) => {
    await openView(page, 'articoli', 'Table')
    await button(page, 'Templates').click()
    await page.getByRole('menuitem', { name: 'Actions for Release announcement' }).click()
    await page.getByRole('menuitem', { name: 'Edit template' }).click()
    await page.waitForTimeout(700)
    return around([dialog(page)], 0)
  },
  trash: async (page) => {
    await page.goto('content/ticket/trash')
    return around([button(page, 'Back to list'), heading(page), table(page)])
  },
  'media-library': async (page) => {
    await page.goto('media-library')
    await page.getByText('autumn-release.png').waitFor()
    return around([heading(page), button(page, 'Upload'), page.getByText('autumn-release.png'), page.getByText('42.2 KB')])
  },
  'media-details': async (page) => {
    await page.goto('media-library')
    await page.getByText('autumn-release.png').click()
    await page.waitForTimeout(700)
    return around([dialog(page)], 0)
  },
  'media-picker': async (page) => {
    await openEntry(page, 'articoli', 'What changed in the autumn release')
    await dialog(page).getByRole('button', { name: /library/i }).first().click()
    await page.waitForTimeout(800)
    return around([dialog(page)], 0)
  },
  'export-dialog': async (page) => {
    await openView(page, 'ticket', 'Table')
    await button(page, 'Export / Import').click()
    await page.getByRole('menuitem', { name: /export/i }).first().click()
    await page.waitForTimeout(600)
    return around([dialog(page)], 0)
  },
  'import-wizard': async (page) => {
    await openView(page, 'ticket', 'Table')
    await button(page, 'Export / Import').click()
    await page.getByRole('menuitem', { name: /import/i }).first().click()
    await page.waitForTimeout(600)
    return around([dialog(page)], 0)
  },
  'automations-panel': async (page) => {
    await openView(page, 'ticket', 'Table')
    await button(page, 'Automation').click()
    await page.getByText('Notify support about new tickets').waitFor()
    await page.waitForTimeout(500)
    return around([dialog(page)], 0)
  },
  'automation-editor': async (page) => {
    await openView(page, 'ticket', 'Table')
    await button(page, 'Automation').click()
    await dialog(page).getByRole('button', { name: /edit/i }).first().click()
    await page.waitForTimeout(800)
    return around([dialog(page)], 0)
  },
  'content-types': async (page) => {
    await page.goto('schema')
    return around([heading(page), button(page, 'New content type'), table(page)])
  },
  'content-type-new': async (page) => {
    await page.goto('schema?seed=new')
    await page.waitForTimeout(700)
    return null
  },
  'content-type-fields': async (page) => {
    await page.goto('schema?seed=ticket')
    await dialog(page).getByRole('tab', { name: 'Fields' }).click()
    await page.waitForTimeout(700)
    return null
  },
  users: settings('people', 'Users'),
  roles: settings('people', 'Roles'),
  invitations: settings('people', 'Invitations'),
  'account-profile': settings('account'),
  'two-factor': settingsTop('account', 'Two-factor authentication', 230),
  sessions: settingsTop('account', 'Active sessions', 306),
  'site-settings': settings('site'),
  storage: settings('storage'),
  'connected-apps': settings('connected-apps'),
}

/** Taken last: a view saves its filters for everyone, so this one would show up in the other screenshots. */
export const FILTER_SHOTS = {
  'content-filters': async (page) => {
    await openView(page, 'ticket', 'Table')
    await button(page, 'Filters').click()
    await popover(page).getByText('Status').click()
    await page.getByText('Tag...').click()
    await page.getByRole('option', { name: 'open' }).or(page.getByRole('menuitemcheckbox', { name: 'open' })).or(popover(page).getByText('open', { exact: true })).first().click()
    await page.waitForTimeout(700)
    return around([viewTab(page, 'Table'), newButton(page), table(page)])
  },
}

/** Taken before the first admin exists. */
export const SETUP_SHOTS = {
  setup: async (page) => {
    await page.goto('setup')
    await page.getByText('Welcome to Beech CMS').waitFor()
    await page.waitForTimeout(500)
    return around([page.locator('[data-slot="card"]').first()], 32)
  },
}
