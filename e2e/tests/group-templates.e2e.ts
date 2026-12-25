// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * e2e tier — ready-made groups, from the seed builder to the Public API.
 * The image, SEO and button groups are built by clicking, filled in the entry editor and read back
 * as named objects. Images are external URLs answered by Playwright: nothing is written to MinIO.
 */

import { expect, test, type Locator } from '@playwright/test'
import { ADMIN_STATE, API_PORT } from '../playwright.config'

const API = `http://127.0.0.1:${API_PORT}`
const IMAGE_HOST = 'https://images.example.test'
const MAIN_IMAGE_URL = `${IMAGE_HOST}/main.png`
const SHARING_IMAGE_URL = `${IMAGE_HOST}/sharing.png`

// A 1x1 transparent PNG: the editor only accepts an image URL that actually renders.
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

// The refresh token single-use-rotates on restore (see auth.e2e.ts), so every test's rotated cookie
// is written back to the shared state file in afterEach: it runs even when an assertion failed, so
// one failing test cannot starve the restore of every test after it.
test.afterEach(async ({ page }) => {
  await page.context().storageState({ path: ADMIN_STATE })
})

/** Sub-field labels are not linked to their inputs: the innermost label row holding the text is the field. */
function fieldRow(scope: Locator, label: string): Locator {
  return scope.locator('div.space-y-2').filter({ has: scope.page().getByText(label, { exact: true }) }).last()
}

async function setImageUrl(row: Locator, url: string): Promise<void> {
  const input = row.getByPlaceholder('Image link')
  await input.fill(url)
  await input.press('Enter')
  await expect(row.getByRole('img', { name: 'Preview' })).toBeVisible()
}

test('image, SEO and button groups built in the seed builder reach the Public API as named objects', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000)
  await page.route(`${IMAGE_HOST}/**`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL_PNG }))
  const contentTypeName = `Landing ${Date.now()}`
  const dialog = page.getByRole('dialog')
  let slug = ''

  await test.step('build the content type from the ready-made groups', async () => {
    await page.goto('/admin/schema?seed=new')
    await dialog.locator('#sf-label').fill(contentTypeName)
    slug = await dialog.locator('#sf-slug').inputValue()
    await dialog.locator('#sf-allow_public_read').click()
    await expect(dialog.locator('#sf-allow_drafts')).not.toBeChecked()
    await dialog.getByRole('button', { name: 'Next' }).click()

    const fieldName = dialog.getByPlaceholder('Field name, then Enter')
    await fieldName.fill('Title')
    await fieldName.press('Enter')
    for (const preset of [/Image with alt text/, /^SEO/, /^Button/]) {
      await dialog.getByRole('button', { name: 'Ready-made groups' }).click()
      await page.getByRole('menuitem', { name: preset }).click()
    }
    await dialog.getByRole('button', { name: 'Next' }).click()
    await dialog.getByRole('button', { name: 'Create' }).click()
    await expect(dialog).toBeHidden()
  })

  await test.step('refuse an image without alt text, then save it with one', async () => {
    // Through the sidebar, not a reload: a reload right after the save can restore the schema persisted before it.
    await page.getByRole('link', { name: contentTypeName }).click()
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await dialog.locator('#title').fill('Spring landing')
    await setImageUrl(fieldRow(dialog, 'Image'), MAIN_IMAGE_URL)
    await fieldRow(dialog, 'Label').locator('input').fill('Read more')
    await fieldRow(dialog, 'URL').locator('input').fill('https://example.com/more')
    await dialog.getByRole('tab', { name: 'SEO' }).click()
    await fieldRow(dialog, 'Title').locator('input').fill('Spring offers')
    await fieldRow(dialog, 'Description').locator('input').fill('Everything new this spring')
    await setImageUrl(fieldRow(dialog, 'Sharing image'), SHARING_IMAGE_URL)
    await dialog.getByRole('tab', { name: 'Data' }).click()

    const save = dialog.locator('button[type="submit"]')
    await save.click()

    const altRow = fieldRow(dialog, 'Alt text')
    await expect(altRow.locator('p.text-status-danger-foreground')).toBeVisible()

    await altRow.locator('input').fill('A blooming cherry tree')
    await save.click()
    await expect(dialog).toBeHidden()
  })

  await test.step('read the three groups back as named objects', async () => {
    const response = await request.get(`${API}/api/v1/public/${slug}`, { headers: { 'X-API-Key': 'beech_pk_dev' } })

    expect(response.status()).toBe(200)
    const { data } = await response.json() as { data: Array<Record<string, unknown>> }
    expect(data).toHaveLength(1)
    for (const alias of ['main_image', 'seo', 'cta']) expect(Array.isArray(data[0]![alias])).toBe(false)
    expect(data[0]).toMatchObject({
      main_image: { image: MAIN_IMAGE_URL, alt: 'A blooming cherry tree' },
      seo: { title: 'Spring offers', description: 'Everything new this spring', image: SHARING_IMAGE_URL },
      cta: { label: 'Read more', url: 'https://example.com/more' },
    })
  })
})
