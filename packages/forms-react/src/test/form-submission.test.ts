// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it } from 'vitest'
import type { FormSeedSchema } from '../types.js'
import { buildSubmissionData, describeRejection } from '../core/form-submission.js'

const SCHEMA: FormSeedSchema = {
  slug: 'contact',
  branches: [
    { alias: 'kind', type: 'string' },
    { alias: 'company', type: 'string', dependsOn: { field: 'kind', op: 'eq', value: 'business' } },
    { alias: 'topics', type: 'select', arrayValue: true },
  ],
}

describe('buildSubmissionData', () => {
  it('leaves out a field hidden by its condition and keeps one the schema does not know', () => {
    const data = buildSubmissionData(SCHEMA, { kind: 'private', company: 'Acme', source: 'footer' })

    expect(data).toEqual({ kind: 'private', source: 'footer' })
  })

  it('writes a tags field as a list whatever the input held', () => {
    const cases = [
      { value: 'news', expected: ['news'] },
      { value: ['news', 'jobs'], expected: ['news', 'jobs'] },
      { value: '', expected: [] },
      { value: null, expected: [] },
    ]

    const written = cases.map(({ value }) => buildSubmissionData(SCHEMA, { topics: value }).topics)

    expect(written).toEqual(cases.map(({ expected }) => expected))
  })
})

describe('describeRejection', () => {
  it('assigns the first message of each rendered field and leaves the banner empty', () => {
    const body = { detail: 'Invalid', errors: [{ field: 'kind', message: 'first' }, { field: 'kind', message: 'second' }] }

    const rejection = describeRejection(body, SCHEMA, 'fallback')

    expect(rejection).toEqual({ message: 'Invalid', fieldErrors: { kind: 'first' }, banner: null })
  })

  it('shows in the banner only the messages no field can show', () => {
    const body = { title: 'Invalid', errors: [{ field: 'kind', message: 'on the field' }, { field: 'hidden', message: 'a' }, { message: 'b' }] }

    const rejection = describeRejection(body, SCHEMA, 'fallback')

    expect(rejection).toEqual({ message: 'Invalid', fieldErrors: { kind: 'on the field' }, banner: 'a b' })
  })

  it('falls back to the given message when the answer is not JSON', () => {
    const rejection = describeRejection(null, SCHEMA, 'fallback')

    expect(rejection).toEqual({ message: 'fallback', fieldErrors: {}, banner: 'fallback' })
  })
})
