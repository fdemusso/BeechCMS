// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { BeechForm } from '../components/BeechForm.js'
import type { FormSeedSchema } from '../types.js'
import { saveFormDraft } from '../core/draft-storage.js'

describe('BeechForm Component', () => {
  const testSchema: FormSeedSchema = {
    slug: 'contact-test',
    branches: [
      { alias: 'name', type: 'string', label: 'Nome Completo', required: true, placeholder: 'Inserisci il nome' },
      { alias: 'email', type: 'email', label: 'Indirizzo Email', required: true },
      { alias: 'message', type: 'text', label: 'Messaggio' },
      {
        alias: 'subject',
        type: 'select',
        label: 'Argomento',
        options: [
          { label: 'Supporto', value: 'support', color: '#3b82f6' },
          { label: 'Vendite', value: 'sales', color: '#10b981' },
        ],
      },
      { alias: 'privacy', type: 'boolean', placeholder: 'Accetto i termini' },
      {
        alias: 'orderNumber',
        type: 'string',
        label: 'Numero Ordine',
        dependsOn: { field: 'subject', op: 'eq', value: 'support' },
      },
    ],
  }

  beforeEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('renders all schema fields and labels correctly with ARIA attributes', () => {
    render(<BeechForm seed={testSchema} locale="it" />)

    expect(screen.getByLabelText(/Nome Completo/i)).toBeDefined()
    expect(screen.getByLabelText(/Indirizzo Email/i)).toBeDefined()
    expect(screen.getByLabelText(/Messaggio/i)).toBeDefined()
    expect(screen.getByLabelText(/Argomento/i)).toBeDefined()
    expect(screen.getByRole('button', { name: /Invia richiesta/i })).toBeDefined()

    // Required fields check
    const nameInput = screen.getByLabelText(/Nome Completo/i)
    expect(nameInput.getAttribute('aria-required')).toBe('true')
  })

  it('hides and shows conditional fields based on selection', () => {
    render(<BeechForm seed={testSchema} locale="it" />)

    // Initially orderNumber should not be in document
    expect(screen.queryByLabelText(/Numero Ordine/i)).toBeNull()

    // Select "Supporto"
    const select = screen.getByLabelText(/Argomento/i)
    fireEvent.change(select, { target: { value: 'support' } })

    // Now orderNumber should appear
    expect(screen.getByLabelText(/Numero Ordine/i)).toBeDefined()

    // Change to "Vendite"
    fireEvent.change(select, { target: { value: 'sales' } })
    expect(screen.queryByLabelText(/Numero Ordine/i)).toBeNull()
  })

  it('supports English localization strings', () => {
    render(<BeechForm seed={testSchema} locale="en" />)

    expect(screen.getByRole('button', { name: /Submit Request/i })).toBeDefined()
  })

  it('renders custom children function when provided', () => {
    render(
      <BeechForm seed={testSchema}>
        {(form) => (
          <div>
            <span data-testid="custom-slug">{form.seedSlug}</span>
            <input data-testid="custom-input" {...form.register('name')} />
          </div>
        )}
      </BeechForm>
    )

    expect(screen.getByTestId('custom-slug').textContent).toBe('contact-test')
    expect(screen.getByTestId('custom-input')).toBeDefined()
  })

  it('displays success message on successful form submission', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: 'rec_abc' } }),
    })

    render(
      <BeechForm
        seed={testSchema}
        locale="it"
        baseUrl="https://api.example.com"
        disableAntiBot={true}
      />
    )

    fireEvent.change(screen.getByLabelText(/Nome Completo/i), { target: { value: 'Mario' } })
    fireEvent.change(screen.getByLabelText(/Indirizzo Email/i), { target: { value: 'mario@test.com' } })

    fireEvent.click(screen.getByRole('button', { name: /Invia richiesta/i }))

    await waitFor(() => {
      expect(screen.getByText(/Messaggio inviato con successo/i)).toBeDefined()
    })
  })
})

describe('BeechForm — loading state and accessibility', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it.each([['en', 'Select…'], ['it', 'Seleziona…']] as const)('a select without a placeholder uses the %s text', (locale, text) => {
    const schema: FormSeedSchema = { slug: 'plain-select', branches: [{ alias: 'plan', label: 'Plan', type: 'select', options: [{ label: 'Free', value: 'free' }] }] }

    render(<BeechForm seed={schema} locale={locale} disableAntiBot />)

    expect((screen.getByLabelText('Plan') as HTMLSelectElement).options[0].text).toBe(text)
  })

  it('the schema loading state is a status region in the form locale', () => {
    // A fetch that never settles keeps the form in its loading state for the whole test.
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => undefined)) as unknown as typeof fetch

    render(<BeechForm seed="loading-test" baseUrl="https://api.example.com" locale="en" disableAntiBot />)

    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Loading form')
    expect(status.getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText(/Caricamento/)).toBeNull()
  })

  it('a file input is emptied and the user is told the file will not be sent', async () => {
    const schema: FormSeedSchema = { slug: 'with-file', branches: [{ alias: 'cv', label: 'CV', type: 'file' }] }
    render(<BeechForm seed={schema} locale="en" disableAntiBot />)
    const input = screen.getByLabelText('CV') as HTMLInputElement
    // jsdom never fills a file input's value, so stand in for the browser that does.
    let value = 'C:\\fakepath\\cv.pdf'
    Object.defineProperty(input, 'value', { configurable: true, get: () => value, set: (next: string) => { value = next } })

    fireEvent.change(input, { target: { files: [new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' })] } })

    expect(input.value).toBe('')
    expect((await screen.findByRole('alert')).textContent).toBe('File uploads are not available yet. The file will not be sent.')
  })

  it('the draft-restored dismiss button has an accessible name', () => {
    saveFormDraft('draft-test', { name: 'Jane' })
    const schema: FormSeedSchema = { slug: 'draft-test', branches: [{ alias: 'name', type: 'string' }] }

    render(<BeechForm seed={schema} locale="en" disableAntiBot />)

    expect(screen.getByRole('button', { name: 'Dismiss draft notice' })).toBeDefined()
  })
})

