// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { defineSeed } from '@beechcms/core'
import type { DateExpressionClock } from '../../../shared/template-grammar/date-expressions'
import { ENTRY_TEMPLATE_EXPRESSION_EXPECTED, resolveEntryTemplateExpressions } from './entry-template-expressions'

// Rule 3.5 exception: the canonical seeds have no date branch and no localized branch, so the
// expression matrix needs its own seed (same justification as et_contacts in the entry template suite).
const expressionsSeed = defineSeed({
  slug: 'et_expressions',
  label: 'et_expressions',
  labelPlural: 'et_expressions',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'summary', label: 'Summary', type: 'text', localized: true },
    { id: 'br_03', alias: 'publish_on', label: 'Publish on', type: 'date' },
    { id: 'br_04', alias: 'starts_at', label: 'Starts at', type: 'date', format: 'datetime' },
    { id: 'br_05', alias: 'attendees', label: 'Attendees', type: 'number' },
    { id: 'br_06', alias: 'body', label: 'Body', type: 'richtext' },
    { id: 'br_07', alias: 'meta', label: 'Meta', type: 'json' },
    {
      id: 'br_08',
      alias: 'steps',
      label: 'Steps',
      type: 'repeater',
      fields: [{ id: 'br_09', alias: 'label', label: 'Label', type: 'text' }],
    },
  ],
})

// 2026-03-28 23:30 UTC is 00:30 on 2026-03-29 in Europe/Rome.
const clock: DateExpressionClock = { nowMs: Date.UTC(2026, 2, 28, 23, 30), timeZone: 'Europe/Rome' }

describe('resolveEntryTemplateExpressions', () => {
  it('resolves an embedded today in a text field and marks the alias rewritten', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { title: 'Weekly {{today}}' }, clock)

    expect(resolution.values).toEqual({ title: 'Weekly 2026-03-29' })
    expect(resolution.issues).toEqual([])
    expect(resolution.rewritten).toEqual(['title'])
  })

  it('resolves now in a text field to a UTC instant', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { title: 'At {{now}}' }, clock)

    expect(resolution.values).toEqual({ title: 'At 2026-03-28T23:30:00Z' })
  })

  it('resolves an offset expression as the whole value of a date field', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { publish_on: '{{today+7}}' }, clock)

    expect(resolution.values).toEqual({ publish_on: '2026-04-05' })
    expect(resolution.rewritten).toEqual(['publish_on'])
  })

  it('resolves now to a date in a plain date field and to an instant in a datetime field', () => {
    const resolution = resolveEntryTemplateExpressions(
      expressionsSeed,
      { publish_on: '{{now}}', starts_at: '{{now}}' },
      clock,
    )

    expect(resolution.values).toEqual({ publish_on: '2026-03-29', starts_at: '2026-03-28T23:30:00Z' })
  })

  it('refuses an expression mixed with other text in a date field and leaves the value out', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { publish_on: 'Due {{today}}' }, clock)

    expect(resolution.values).toEqual({})
    expect(resolution.issues).toEqual([
      expect.objectContaining({
        field: 'publish_on',
        expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.WHOLE_VALUE,
        received: 'text',
      }),
    ])
  })

  it('reports a mistyped expression as a syntax issue carrying the fragment and leaves the value out', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { title: 'Week {{tdoay}}' }, clock)

    expect(resolution.values).toEqual({})
    expect(resolution.issues).toEqual([
      expect.objectContaining({
        field: 'title',
        expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.SYNTAX,
        received: '{{tdoay}}',
      }),
    ])
  })

  it('turns an escaped opener into a literal and marks the alias rewritten', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { title: '\\{{today}}' }, clock)

    expect(resolution.values).toEqual({ title: '{{today}}' })
    expect(resolution.issues).toEqual([])
    expect(resolution.rewritten).toEqual(['title'])
  })

  it('refuses an expression in a number field with the branch type as received', () => {
    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { attendees: '{{today+1}}' }, clock)

    expect(resolution.values).toEqual({})
    expect(resolution.issues).toEqual([
      expect.objectContaining({
        field: 'attendees',
        expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.FIELD,
        received: 'number',
      }),
    ])
  })

  it('refuses an expression in richtext, json and repeater values, one issue per alias', () => {
    const resolution = resolveEntryTemplateExpressions(
      expressionsSeed,
      { body: '{{today}}', meta: { due: '{{today}}' }, steps: [{ label: '{{today}}' }] },
      clock,
    )

    expect(resolution.values).toEqual({})
    expect(resolution.issues.map((issue) => [issue.field, issue.expected, issue.received])).toEqual([
      ['body', ENTRY_TEMPLATE_EXPRESSION_EXPECTED.FIELD, 'richtext'],
      ['meta', ENTRY_TEMPLATE_EXPRESSION_EXPECTED.FIELD, 'json'],
      ['steps', ENTRY_TEMPLATE_EXPRESSION_EXPECTED.FIELD, 'repeater'],
    ])
  })

  it('passes a literal placeholder that is not a date expression through a json value', () => {
    const meta = { note: '{{title}}' }

    const resolution = resolveEntryTemplateExpressions(expressionsSeed, { meta }, clock)

    expect(resolution.values).toEqual({ meta })
    expect(resolution.issues).toEqual([])
    expect(resolution.rewritten).toEqual([])
  })

  it('keeps the resolved locales of a localized text, drops the failing one and names it by path', () => {
    const resolution = resolveEntryTemplateExpressions(
      expressionsSeed,
      { summary: { en: 'Week {{today}}', it: 'Settimana {{tdoay}}' } },
      clock,
    )

    expect(resolution.values).toEqual({ summary: { en: 'Week 2026-03-29' } })
    expect(resolution.issues).toEqual([
      expect.objectContaining({ field: 'summary.it', expected: ENTRY_TEMPLATE_EXPRESSION_EXPECTED.SYNTAX }),
    ])
    expect(resolution.rewritten).toEqual(['summary'])
  })

  it('returns values without an opener and aliases the seed lacks unchanged', () => {
    const values = { title: 'Plain', publish_on: '2026-01-01', unknown_alias: '{{today}}' }

    const resolution = resolveEntryTemplateExpressions(expressionsSeed, values, clock)

    expect(resolution.values).toEqual(values)
    expect(resolution.issues).toEqual([])
    expect(resolution.rewritten).toEqual([])
  })
})
