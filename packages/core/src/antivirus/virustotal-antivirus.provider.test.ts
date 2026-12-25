// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { VirusTotalAntivirusProvider } from './virustotal-antivirus.provider.js'
import { NoopAntivirusProvider } from './noop-antivirus.provider.js'

describe('Antivirus Providers', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  describe('NoopAntivirusProvider', () => {
    it('returns skipped status', async () => {
      const provider = new NoopAntivirusProvider()
      expect(provider.name).toBe('noop')
      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.txt')
      expect(result.status).toBe('skipped')
      expect(result.provider).toBe('noop')
    })
  })

  describe('VirusTotalAntivirusProvider', () => {
    it('returns skipped if no API key is provided', async () => {
      const provider = new VirusTotalAntivirusProvider()
      expect(provider.name).toBe('virustotal')
      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.pdf')
      expect(result.status).toBe('skipped')
      expect(result.details).toContain('API key not configured')
    })

    it('returns clean when VirusTotal hash lookup reports 0 malicious stats', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          data: {
            attributes: {
              last_analysis_stats: {
                malicious: 0,
                suspicious: 0,
                undetected: 60,
                harmless: 10,
              },
            },
          },
        }),
      } as Response)

      const provider = new VirusTotalAntivirusProvider('test-api-key')
      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'clean.pdf')
      expect(result.status).toBe('clean')
      expect(result.provider).toBe('virustotal')
    })

    it('returns infected when VirusTotal hash lookup reports malicious engines', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        status: 200,
        ok: true,
        json: async () => ({
          data: {
            attributes: {
              last_analysis_stats: {
                malicious: 5,
                suspicious: 2,
                undetected: 50,
              },
            },
          },
        }),
      } as Response)

      const provider = new VirusTotalAntivirusProvider('test-api-key')
      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'virus.exe')
      expect(result.status).toBe('infected')
      expect(result.details).toContain('Detected by 7 security engines')
    })

    // SHA-256 of the bytes 01 02 03.
    const SAMPLE_HASH = '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81'

    it('sends VirusTotal only the hash lookup for an unknown file and reports it unknown', async () => {
      const fetchSpy = vi.fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValue(new Response(null, { status: 200 }))
      globalThis.fetch = fetchSpy
      const provider = new VirusTotalAntivirusProvider('test-api-key')

      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'jane-doe-cv.pdf')

      expect(result.status).toBe('unknown')
      // The whole request list: no upload, no body and no filename may leave the Worker.
      expect(fetchSpy.mock.calls).toEqual([
        [`https://www.virustotal.com/api/v3/files/${SAMPLE_HASH}`, { headers: { 'x-apikey': 'test-api-key' } }],
      ])
    })

    it.each([
      ['no analysis statistics', {}],
      ['no engine verdict yet', { last_analysis_stats: { malicious: 0, suspicious: 0, undetected: 0, harmless: 0, timeout: 70 } }],
    ])('reports a known hash with %s as unknown', async (_label, attributes) => {
      globalThis.fetch = vi.fn().mockResolvedValue(Response.json({ data: { attributes } }))
      const provider = new VirusTotalAntivirusProvider('test-api-key')

      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.pdf')

      expect(result.status).toBe('unknown')
    })

    it.each([204, 401, 403, 429, 500, 503])('reports a %i answer as error after a single lookup', async (status) => {
      const fetchSpy = vi.fn().mockResolvedValue(new Response(null, { status }))
      globalThis.fetch = fetchSpy
      const provider = new VirusTotalAntivirusProvider('test-api-key')

      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.pdf')

      expect(result.status).toBe('error')
      expect(fetchSpy).toHaveBeenCalledTimes(1)
    })

    it('reports a 200 answer that is not JSON as error', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('<html>blocked</html>', { status: 200 }))
      const provider = new VirusTotalAntivirusProvider('test-api-key')

      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.pdf')

      expect(result.status).toBe('error')
    })

    it('returns error when fetch throws', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network offline'))

      const provider = new VirusTotalAntivirusProvider('test-api-key')
      const result = await provider.scan(new Uint8Array([1, 2, 3]), 'test.pdf')
      expect(result.status).toBe('error')
      expect(result.details).toBe('Network offline')
    })
  })
})
