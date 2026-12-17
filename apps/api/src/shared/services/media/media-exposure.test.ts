// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IMediaReferenceRepository } from '@beechcms/core'
import { probeMediaExposure } from './media-exposure'

type PrivateFile = { key: string; mimeType: string } | null

/** Only the index read the probe uses; the rest of the repository is never touched. */
function indexWith(file: PrivateFile): IMediaReferenceRepository {
  return { findPrivateFile: async () => file } as unknown as IMediaReferenceRepository
}

const PDF = { key: 'media/id card.pdf', mimeType: 'application/pdf' }

describe('probeMediaExposure', () => {
  let outbound: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    outbound = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', outbound)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks a HEAD without redirects or credentials for the bucket-direct URL, under the CDN path prefix', async () => {
    outbound.mockResolvedValue(new Response(null, { status: 200 }))

    const report = await probeMediaExposure(' https://cdn.example.test/prefix/ ', indexWith(PDF))

    expect(report).toMatchObject({ state: 'exposed', reason: 'cdn-serves-private-file', probedKey: PDF.key })
    const [url, init] = outbound.mock.calls[0] ?? []
    expect(url).toBe('https://cdn.example.test/prefix/media/id%20card.pdf')
    expect(init).toMatchObject({ method: 'HEAD', redirect: 'manual' })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([401, 403, 404, 410])('is not_exposed when the file answers %i', async (status) => {
    outbound.mockResolvedValue(new Response(null, { status }))

    expect((await probeMediaExposure('https://cdn.example.test', indexWith(PDF))).state).toBe('not_exposed')
  })

  it.each([302, 429, 500])('is unknown when the file answers %i', async (status) => {
    outbound.mockResolvedValue(new Response(null, { status }))

    expect((await probeMediaExposure('https://cdn.example.test', indexWith(PDF))).state).toBe('unknown')
  })

  it('is unknown when the request fails', async () => {
    outbound.mockRejectedValue(new TypeError('network down'))

    expect(await probeMediaExposure('https://cdn.example.test', indexWith(PDF))).toMatchObject({ state: 'unknown', probedKey: PDF.key })
  })

  it('is unknown when a page answers for a file that is not a page, and exposed when the file is one', async () => {
    outbound.mockResolvedValue(new Response(null, { status: 200, headers: { 'Content-Type': 'text/html' } }))

    expect((await probeMediaExposure('https://cdn.example.test', indexWith(PDF))).state).toBe('unknown')
    expect((await probeMediaExposure('https://cdn.example.test', indexWith({ key: 'media/page.html', mimeType: 'text/html' }))).state).toBe('exposed')
  })

  it.each([undefined, '', '   '])('is unknown without a request when no CDN is configured (%j)', async (cdnUrl) => {
    expect(await probeMediaExposure(cdnUrl, indexWith(PDF))).toMatchObject({ state: 'unknown', reason: 'no-cdn', probedKey: null })
    expect(outbound).not.toHaveBeenCalled()
  })

  it('is unknown without a request when every file is public', async () => {
    expect(await probeMediaExposure('https://cdn.example.test', indexWith(null))).toMatchObject({ state: 'unknown', reason: 'no-private-file' })
    expect(outbound).not.toHaveBeenCalled()
  })

  it.each(['not a url', 'ftp://cdn.example.test', 'https://user:secret@cdn.example.test'])('refuses to probe %s', async (cdnUrl) => {
    expect(await probeMediaExposure(cdnUrl, indexWith(PDF))).toMatchObject({ state: 'unknown', reason: 'invalid-cdn-url' })
    expect(outbound).not.toHaveBeenCalled()
  })

  it('names the cause and the remediation only when exposed', async () => {
    outbound.mockResolvedValue(new Response(null, { status: 200 }))
    const exposed = await probeMediaExposure('https://cdn.example.test', indexWith(PDF))
    outbound.mockResolvedValue(new Response(null, { status: 404 }))
    const protectedFile = await probeMediaExposure('https://cdn.example.test', indexWith(PDF))

    expect(exposed.cause).not.toBeNull()
    expect(exposed.remediation).toContain('Point the CDN origin at this Worker')
    expect(protectedFile).toMatchObject({ cause: null, remediation: null })
  })
})
