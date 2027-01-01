// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * The automation editor hook: what a stored automation becomes in the form, and what the form sends back.
 * Only the API and the signed-in user are faked; the schema, the mutations and the form are the real ones.
 */

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { name: 'Ada', email: 'ada@example.com' } }) }))
vi.mock('../../api/automations.api', () => ({ automationsApi: { create: vi.fn(), update: vi.fn() } }))

import { automationsApi, type Automation } from '../../api/automations.api'
import { useAutomationEditor } from '../../components/automation-editor/use-automation-editor'
import { DEFAULT_ACTION_ITEM } from '../../schema/automation.schema'

type StoredAction = Automation['actions'][number]

const EDIT_STATUS: StoredAction = { type: 'edit_field', field: 'status', value: 'done' }

function stored(overrides: Partial<Automation> = {}): Automation {
  return {
    id: '3f0c2b7e-9a51-4d1e-8c3a-1b2d4e5f6a7b',
    seed_slug: 'posts',
    name: 'Notify',
    enabled: true,
    triggers: [{ event: 'update' }],
    trigger_conditions: null,
    actions: [EDIT_STATUS],
    concealed_access: false,
    created_at: 0,
    updated_at: 0,
    ...overrides,
  }
}

const onSuccess = vi.fn()

function renderEditor(automation?: Automation, open = true) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(
    (props: { open: boolean }) =>
      useAutomationEditor({ seedSlug: 'posts', seedDisplayName: 'Posts', automation, open: props.open, onSuccess }),
    { wrapper, initialProps: { open } },
  )
}

/** Opens a stored automation and saves it without touching anything; returns the update request body. */
async function saveUntouched(automation: Automation) {
  const { result } = renderEditor(automation)
  await act(() => result.current.onSubmit())
  return vi.mocked(automationsApi.update).mock.calls[0]?.[1]
}

describe('useAutomationEditor', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each<[string, StoredAction]>([
    ['a webhook', { type: 'webhook', url: 'https://example.com/hook', method: 'PUT', body_template: '{"id":"{{this.id}}"}' }],
    ['a mail', { type: 'send_mail', to: 'team@example.com', subject_template: 'New', body_template: '{{this.title}}' }],
    ['a field edit', { type: 'edit_field', field: 'status', value: 'done' }],
    ['a field edit with a list value', { type: 'edit_field', field: 'labels', value: ['a', 'b'] }],
    ['a field edit with an object value', { type: 'edit_field', field: 'meta', value: { pinned: true } }],
    ['a field edit with a number value', { type: 'edit_field', field: 'rank', value: 3 }],
    ['an entry creation', { type: 'create_entry', seed_slug: 'logs', field_map: { message: 'title', author: 'owner' } }],
    ['a variable read by id', { type: 'set_variable', name: 'post', fixed_id: '{{this.post_id}}', column: 'title', filters: [] }],
    ['a sorted variable', {
      type: 'set_variable', name: 'latest', seed_slug: 'posts', order_by: 'rank', order: 'asc',
      filters: [{ field: 'rank', op: 'gt', value: 5 }],
    }],
    ['a variable filtered on the entry id', {
      type: 'set_variable', name: 'self', seed_slug: 'posts', filters: [{ field: 'id', op: 'eq', value: '{{this.id}}' }],
    }],
  ])('saving %s without changes sends it back as it was stored', async (_label, action) => {
    const automation = stored({ actions: [action] })

    const body = await saveUntouched(automation)

    expect(body?.actions).toEqual([action])
  })

  it('saving a nested, negated condition without changes sends it back as it was stored', async () => {
    const conditions: Automation['trigger_conditions'] = {
      kind: 'group',
      op: 'OR',
      negate: true,
      children: [
        { kind: 'predicate', left: { kind: 'ref', key: 'this.rank' }, op: 'gt', right: { kind: 'literal', value: 10 } },
        {
          kind: 'group',
          op: 'AND',
          children: [
            { kind: 'predicate', left: { kind: 'ref', key: 'this.owner' }, op: 'eq', right: { kind: 'ref', key: 'this.author' } },
            { kind: 'predicate', left: { kind: 'literal', value: 'x' }, op: 'isnotempty' },
          ],
        },
      ],
    }

    const body = await saveUntouched(stored({ trigger_conditions: conditions }))

    expect(body?.trigger_conditions).toEqual(conditions)
  })

  it('wraps a single stored predicate in an AND group, which the editor can add rows to', async () => {
    const predicate = { kind: 'predicate', left: { kind: 'ref', key: 'this.title' }, op: 'isempty' } as const

    const body = await saveUntouched(stored({ trigger_conditions: predicate }))

    expect(body?.trigger_conditions).toEqual({ kind: 'group', op: 'AND', children: [predicate] })
  })

  it('upgrades a stored read by id from the old load type to a fixed id', async () => {
    const action: StoredAction = {
      type: 'set_variable', name: 'post', load_type: 'fruit', filters: [{ field: 'id', op: 'eq', value: 'abc' }],
    }

    const body = await saveUntouched(stored({ actions: [action] }))

    expect(body?.actions).toEqual([{ type: 'set_variable', name: 'post', fixed_id: 'abc', filters: [] }])
  })

  it('keeps the cron expression of a scheduled trigger and sends none for an event trigger', async () => {
    const automation = stored({ triggers: [{ event: 'cron', cron: '0 6 * * 1' }, { event: 'create' }] })

    const body = await saveUntouched(automation)

    expect(body?.triggers).toEqual([{ event: 'cron', cron: '0 6 * * 1' }, { event: 'create' }])
  })

  it('drops the stored sort when the variable now reads another content type', async () => {
    const action: StoredAction = {
      type: 'set_variable', name: 'latest', seed_slug: 'posts', order_by: 'rank', order: 'asc', filters: [],
    }
    const { result } = renderEditor(stored({ actions: [action] }))
    act(() => result.current.form.setValue('actions.0.seed_slug', 'authors'))

    await act(() => result.current.onSubmit())

    // The editor has no sort control, so a column of the previous type could never be removed by hand.
    expect(vi.mocked(automationsApi.update).mock.calls[0]?.[1].actions).toEqual([
      { type: 'set_variable', name: 'latest', seed_slug: 'authors', filters: [] },
    ])
  })

  it('sends the typed text once a stored non-text value has been edited', async () => {
    const { result } = renderEditor(stored({ actions: [{ type: 'edit_field', field: 'rank', value: 3 }] }))
    act(() => result.current.form.setValue('actions.0.value', '4'))

    await act(() => result.current.onSubmit())

    expect(vi.mocked(automationsApi.update).mock.calls[0]?.[1].actions).toEqual([
      { type: 'edit_field', field: 'rank', value: '4' },
    ])
  })

  it('creates a new automation named after the user, for the content type being edited', async () => {
    const { result } = renderEditor()
    act(() => {
      result.current.form.setValue('triggers.0.event', 'create')
      result.current.form.setValue('actions', [
        { ...DEFAULT_ACTION_ITEM, type: 'edit_field', field: 'status', value: 'new' },
      ])
    })

    await act(() => result.current.onSubmit())

    expect(automationsApi.create).toHaveBeenCalledWith({
      seed_slug: 'posts',
      name: expect.stringContaining('Ada'),
      triggers: [{ event: 'create' }],
      trigger_conditions: null,
      actions: [{ type: 'edit_field', field: 'status', value: 'new' }],
    })
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  it('sends nothing while the form is invalid', async () => {
    const { result } = renderEditor()

    await act(() => result.current.onSubmit())

    expect(automationsApi.create).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('does not report success when the API refuses the save', async () => {
    vi.mocked(automationsApi.update).mockRejectedValueOnce(new Error('refused'))
    const { result } = renderEditor(stored())

    await expect(act(() => result.current.onSubmit())).rejects.toThrow('refused')

    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('discards unsaved edits when the editor is opened again', () => {
    const { result, rerender } = renderEditor(stored())
    act(() => result.current.form.setValue('name', 'Half typed'))
    rerender({ open: false })

    rerender({ open: true })

    expect(result.current.form.getValues('name')).toBe('Notify')
  })
})

