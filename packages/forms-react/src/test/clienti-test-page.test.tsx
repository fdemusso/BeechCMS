// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { ClientiTestPage } from '../examples/ClientiTestPage.js'

const SCHEMA = {
  slug: 'clienti',
  label: 'Clienti',
  branches: [
    { alias: 'name', label: 'Nome', type: 'string', required: true },
    { alias: 'email', label: 'Email', type: 'email', required: true },
  ],
}

describe('ClientiTestPage headless example', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.localStorage.clear()
  })

  it('ties each label to its field', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => SCHEMA }))
    render(<ClientiTestPage />)

    fireEvent.click(screen.getByRole('button', { name: /Headless Hook/ }))

    const name = await screen.findByLabelText('Nome Azienda / Ragione Sociale *')
    const email = screen.getByLabelText('Email Aziendale *')
    expect(name.getAttribute('name')).toBe('name')
    expect(email.getAttribute('name')).toBe('email')
  })
})
