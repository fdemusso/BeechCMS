// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Fills the screenshot database through the HTTP API: the demo dataset of the setup wizard, plus the things it does
// not create (files, drafts, templates, an automation, people, languages, deleted entries).

import sharp from 'sharp'
import { API } from './server.mjs'

/** Exists only in the throwaway database of this run. */
export const ADMIN = { email: 'alex@example.com', password: 'docs-shots-password', name: 'Alex', surname: 'Morgan' }

let token = ''

async function call(method, path, body) {
  const isForm = body instanceof FormData
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !isForm && { 'Content-Type': 'application/json' }) },
    body: isForm ? body : body && JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text.slice(0, 400)}`)
  return text ? JSON.parse(text) : null
}

/** Covers drawn here, in the brand colours, so the run needs no network and no third-party picture. */
const COVERS = {
  'autumn-release.png': `<rect width="1200" height="800" fill="#3f3d56"/><circle cx="860" cy="280" r="210" fill="#ff6584"/><path d="M0 800 L380 330 L700 800Z" fill="#dea684"/><path d="M420 800 L760 430 L1200 800Z" fill="#6b6886"/>`,
  'pricing-guide.png': `<rect width="1200" height="800" fill="#dea684"/><rect x="180" y="420" width="180" height="380" fill="#3f3d56"/><rect x="420" y="300" width="180" height="500" fill="#745949"/><rect x="660" y="180" width="180" height="620" fill="#3f3d56"/><rect x="900" y="340" width="180" height="460" fill="#ff6584"/>`,
  'team-offsite.png': `<rect width="1200" height="800" fill="#f0e4dc"/><circle cx="380" cy="430" r="230" fill="#3f3d56"/><circle cx="640" cy="430" r="230" fill="#dea684" opacity=".9"/><circle cx="880" cy="430" r="170" fill="#ff6584" opacity=".9"/>`,
  'edge-network.png': `<rect width="1200" height="800" fill="#212121"/><g stroke="#6b6886" stroke-width="6"><path d="M200 600 L460 260 L760 520 L1010 210"/><path d="M460 260 L1010 210 M200 600 L760 520"/></g><g fill="#dea684"><circle cx="200" cy="600" r="44"/><circle cx="460" cy="260" r="60"/><circle cx="760" cy="520" r="52"/></g><circle cx="1010" cy="210" r="44" fill="#ff6584"/>`,
  'customer-stories.png': `<rect width="1200" height="800" fill="#745949"/><rect x="170" y="170" width="620" height="320" rx="50" fill="#f0e4dc"/><rect x="430" y="390" width="600" height="260" rx="50" fill="#dea684"/>`,
  'onboarding.png': `<rect width="1200" height="800" fill="#6b6886"/><path d="M0 660 H1200 V800 H0Z" fill="#3f3d56"/><rect x="250" y="250" width="700" height="410" rx="36" fill="#f5f5f7"/><rect x="310" y="320" width="330" height="40" rx="20" fill="#dea684"/><rect x="310" y="400" width="560" height="28" rx="14" fill="#c9c7d6"/><rect x="310" y="460" width="480" height="28" rx="14" fill="#c9c7d6"/>`,
}

async function upload(name, contents, type) {
  const form = new FormData()
  form.append('file', new File([contents], name, { type }))
  return call('POST', '/api/upload', form)
}

const list = async (slug) => (await call('GET', `/api/content/${slug}?limit=50`)).items
const richText = (...paragraphs) => ({ type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })

const NEW_ARTICLES = [
  ['What changed in the autumn release', 'Priya Nair', 'autumn-release.png'],
  ['How to choose a pricing plan', 'Tom Becker', 'pricing-guide.png'],
  ['Notes from the team offsite', 'Alex Morgan', 'team-offsite.png'],
  ['Three customer stories from this year', 'Priya Nair', 'customer-stories.png'],
]

/** Creates the first admin with the demo dataset, and signs in. */
export async function setUp() {
  await call('POST', '/auth/setup', {
    ...ADMIN,
    track: 'developer',
    loadDemoData: true,
    settings: { language: 'en', timezone: 'Europe/Rome', currency: 'EUR' },
  })
  token = (await call('POST', '/auth/login', { email: ADMIN.email, password: ADMIN.password })).token
}

async function addMedia() {
  const covers = await call('POST', '/api/media-library/folders', { name: 'Article covers' })
  await call('POST', '/api/media-library/folders', { name: 'Brand' })
  await call('POST', '/api/media-library/folders', { name: 'Press kit' })

  const files = {}
  for (const [name, shapes] of Object.entries(COVERS)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800">${shapes}</svg>`
    files[name] = await upload(name, await sharp(Buffer.from(svg)).png().toBuffer(), 'image/png')
  }
  const { items } = await call('GET', '/api/media-library/files?limit=50')
  const inFolder = items.filter((file) => ['team-offsite.png', 'onboarding.png'].includes(file.name)).map((file) => file.key)
  await call('POST', '/api/media-library/files/move', { keys: inFolder, folderId: covers.id })
  return files
}

/** An update sends every required field, not only the changed ones. */
const editable = ({ data }) => ({ title: data.title, body: data.body })

async function addArticles(files) {
  // The demo covers are remote pictures and one demo author is a real person: replace both.
  const [encryption, engine] = await list('articoli')
  await call('PUT', `/api/content/articoli/${encryption.id}`, { ...editable(encryption), cover_image: files['onboarding.png'].url, author: 'Tom Becker' })
  await call('PUT', `/api/content/articoli/${engine.id}`, { ...editable(engine), cover_image: files['edge-network.png'].url, author: 'Priya Nair' })
  for (const [title, author, cover] of NEW_ARTICLES) {
    await call('POST', '/api/content/articoli', {
      title,
      author,
      cover_image: files[cover].url,
      body: richText('The new release is out. This article explains what changed, who it affects and what to do before you update.', 'Start with the summary, then read the section for your plan.'),
      status: 'published',
    })
  }

  const articles = await list('articoli')
  const byTitle = (title) => articles.find((article) => article.data.title === title)
  await call('PUT', `/api/content/articoli/${byTitle('How to choose a pricing plan').id}/draft`, { title: 'How to choose the right pricing plan', author: 'Alex Morgan' })
  await call('PUT', `/api/content/articoli/${byTitle('Notes from the team offsite').id}/draft`, { author: 'Tom Becker' })
  const [release] = await list('changelog')
  await call('PUT', `/api/content/changelog/${release.id}/draft`, { version: `${release.data.version}-rc.1` })
}

async function addAutomation() {
  await call('POST', '/api/automations', {
    seed_slug: 'ticket',
    name: 'Notify support about new tickets',
    triggers: [{ event: 'create' }],
    trigger_conditions: null,
    actions: [{ type: 'send_mail', to: 'support@example.com', subject_template: 'New ticket: {{title}}', body_template: 'A customer opened "{{title}}".' }],
  })
}

async function addPeople() {
  const editor = await call('POST', '/api/rbac/roles', {
    name: 'Editor',
    description: 'Writes and publishes content, and manages its files.',
    icon: 'Pencil',
    permissions: ['content:read', 'content:create', 'content:update', 'media:read', 'media:upload'],
  })
  const roleId = editor.id ?? editor.role?.id
  for (const [name, surname] of [['Priya', 'Nair'], ['Tom', 'Becker']]) {
    const created = await call('POST', '/api/rbac/users', { email: `${name.toLowerCase()}@example.com`, password: ADMIN.password, name, surname })
    await call('POST', '/api/rbac/assignments', { userId: created.id ?? created.user?.id, roleId, scope: name === 'Tom' ? 'articoli' : '*' })
  }
}

async function addTemplate() {
  return call('POST', '/api/content/articoli/entry-templates', {
    name: 'Release announcement',
    values: { title: 'Release notes for {{today}}', author: 'Alex Morgan' },
  })
}

async function invite() {
  const { roles } = await call('GET', '/api/rbac/roles')
  const editor = roles.find((role) => role.name === 'Editor')
  await call('POST', '/api/rbac/invitations', { email: 'jordan@example.com', roleId: editor.id, scope: '*' })
}

async function trashSomeTickets() {
  for (const ticket of (await list('ticket')).slice(-3)) await call('DELETE', `/api/content/ticket/${ticket.id}`)
}

/** Also clears the filters saved in the view. Branch IDs of the `ticket` demo Seed: `br_t3` is the priority, `br_t5` the status. */
export async function configureViews() {
  const views = await call('GET', '/api/content/ticket/views')
  const table = views.find((view) => view.type === 'table')
  const kanban = views.find((view) => view.type === 'kanban')
  await call('PATCH', `/api/content/ticket/views/${kanban.id}`, { config: { kanban: { axisBranchId: 'br_t5', sort: null } } })
  const rule = (id, columnRef, value, tone, target, priority) => ({
    id, columnRef, tone, target, priority, enabled: true, label: `${value} tickets`, conditions: [{ op: 'eq', value }], textStyles: [],
  })
  await call('PATCH', `/api/content/ticket/views/${table.id}`, {
    config: {
      conditionalFormats: [
        rule('high-priority', 'br_t3', 'high', 'danger', 'element', 0),
        rule('closed', 'br_t5', 'closed', 'success', 'element', 10),
      ],
    },
  })
}

export async function addContent() {
  const files = await addMedia()
  await addArticles(files)
  await addAutomation()
  await addPeople()
  await invite()
  await addTemplate()
  await trashSomeTickets()
  await configureViews()
}
