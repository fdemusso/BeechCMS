// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/http/api-error'
import {
  buildSetupPayload,
  companyProblem,
  credentialsProblem,
  nextEmptyCredential,
  readSetupToken,
  setupFailure,
  type SetupCredentials,
  type SetupForm,
} from './setup-wizard'

const CREDENTIALS: SetupCredentials = {
  setupToken: 'operator-token',
  name: 'Ada',
  surname: 'Lovelace',
  email: 'ada@beech.local',
  password: 'a-valid-password',
  confirm: 'a-valid-password',
}

const FORM: SetupForm = {
  track: 'normal',
  credentials: CREDENTIALS,
  settings: { language: 'it', timezone: 'Europe/Rome', currency: 'EUR' },
  loadDemoData: true,
  company: { name: ' Acme ', website: ' https://acme.test ', abbreviation: ' ' },
}

describe('readSetupToken', () => {
  it.each([
    ['#token=operator-token', 'operator-token'],
    ['#other=1', ''],
    ['', ''],
  ])('reads %j as %j', (hash, expected) => {
    const token = readSetupToken(hash)

    expect(token).toBe(expected)
  })
})

describe('credentialsProblem', () => {
  it.each([
    ['a blank token', { setupToken: ' ' }, 'setup.token.required'],
    ['an address without a domain', { email: 'ada@beech' }, 'setup.emailInvalid'],
    ['a password of seven characters', { password: 'seven77', confirm: 'seven77' }, 'setup.passwordTooShort'],
    ['two different passwords', { confirm: 'another-password' }, 'setup.passwordMismatch'],
    ['valid credentials', { email: ' ada@beech.local ' }, null],
  ])('%s gives %s', (_case, patch, expected) => {
    const problem = credentialsProblem({ ...CREDENTIALS, ...patch }, true)

    expect(problem).toBe(expected)
  })

  it('ignores a missing token when the server asks for none', () => {
    const problem = credentialsProblem({ ...CREDENTIALS, setupToken: '' }, false)

    expect(problem).toBeNull()
  })
})

describe('nextEmptyCredential', () => {
  it('moves forward from the current field before it wraps around', () => {
    const next = nextEmptyCredential({ ...CREDENTIALS, name: '', password: '' }, false, 'email')

    expect(next).toBe('password')
  })

  it('wraps around to an empty field above the current one', () => {
    const next = nextEmptyCredential({ ...CREDENTIALS, name: '' }, false, 'confirm')

    expect(next).toBe('name')
  })

  it('skips the token when the server asks for none', () => {
    const next = nextEmptyCredential({ ...CREDENTIALS, setupToken: '' }, false, 'confirm')

    expect(next).toBeNull()
  })

  it('stops at an empty token when the server asks for one', () => {
    const next = nextEmptyCredential({ ...CREDENTIALS, setupToken: '' }, true, 'confirm')

    expect(next).toBe('setupToken')
  })
})

describe('companyProblem', () => {
  it.each([
    ['a blank name', { name: ' ' }, 'setup.companyNameRequired'],
    ['a blank website', { website: '' }, 'setup.companyWebsiteRequired'],
    ['a website without a scheme', { website: 'acme.test' }, 'setup.companyWebsiteRequired'],
    ['a complete company', {}, null],
  ])('%s gives %s', (_case, patch, expected) => {
    const problem = companyProblem({ ...FORM.company, ...patch })

    expect(problem).toBe(expected)
  })
})

describe('buildSetupPayload', () => {
  it('sends the trimmed company and no demo data on the normal track', () => {
    const payload = buildSetupPayload(FORM)

    expect(payload).toEqual({
      name: 'Ada',
      surname: 'Lovelace',
      email: 'ada@beech.local',
      password: 'a-valid-password',
      settings: FORM.settings,
      track: 'normal',
      company: { name: 'Acme', website: 'https://acme.test', abbreviation: undefined },
    })
  })

  it('sends the demo data choice and no company on the developer track', () => {
    const payload = buildSetupPayload({ ...FORM, track: 'developer' })

    expect(payload).toMatchObject({ track: 'developer', loadDemoData: true })
    expect(payload).not.toHaveProperty('company')
  })

  it('lowercases the address and leaves the password as typed', () => {
    const payload = buildSetupPayload({
      ...FORM,
      credentials: { ...CREDENTIALS, email: ' Ada@Beech.local ', password: ' Spaced Password ' },
    })

    expect(payload).toMatchObject({ email: 'ada@beech.local', password: ' Spaced Password ' })
  })
})

describe('setupFailure', () => {
  it.each([
    ['a refused token', new ApiError(403, { type: 'https://beechcms.dev/problems/setup-token-invalid', title: 'Invalid' }), { kind: 'token' }],
    ['a problem with a title', new ApiError(422, { title: 'Invalid body' }), { kind: 'other', title: 'Invalid body' }],
    ['a response without a body', new ApiError(500, null), { kind: 'other', title: null }],
    ['a network failure', new TypeError('Failed to fetch'), { kind: 'other', title: null }],
  ])('%s is told apart', (_case, error, expected) => {
    const failure = setupFailure(error)

    expect(failure).toEqual(expected)
  })
})
