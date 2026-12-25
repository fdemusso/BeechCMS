// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect, vi } from 'vitest'
import { D1DemoDataRepository } from '../src/shared/db/repositories/demo-data.repository.d1'
import type { ContentRepository, Seed } from '@beechcms/core'

describe('D1DemoDataRepository (Repository-Driven Ingestion)', () => {
  it('calls repository.create for every demo fixture entry in seed order', async () => {
    const mockDb = {} as any
    const repo = new D1DemoDataRepository(mockDb)

    const createdEntries: Array<{ seedSlug: string; id: string; slug: string; status: string; data: any }> = []

    const mockContentRepo: Partial<ContentRepository> = {
      create: vi.fn(async (seed: Seed, id: string, slug: string, status: string, data: any) => {
        createdEntries.push({ seedSlug: seed.slug, id, slug, status, data })
      }),
    }

    const mockGetSeed = (slug: string): Seed | null => {
      return {
        slug,
        label: slug,
        labelPlural: slug,
        displayNameAlias: 'name',
        allowDrafts: false,
        branches: [],
      } as Seed
    }

    await repo.loadDemoData(mockContentRepo as ContentRepository, mockGetSeed)

    expect(mockContentRepo.create).toHaveBeenCalled()
    expect(createdEntries.length).toBeGreaterThan(0)

    // Verify clienti, abbonamenti, ticket, changelog, articoli entries were ingested
    const loadedSeeds = Array.from(new Set(createdEntries.map((e) => e.seedSlug)))
    expect(loadedSeeds).toContain('clienti')
    expect(loadedSeeds).toContain('abbonamenti')
    expect(loadedSeeds).toContain('ticket')
    expect(loadedSeeds).toContain('changelog')
    expect(loadedSeeds).toContain('articoli')

    // Verify first clienti entry payload
    const elisa = createdEntries.find((e) => e.id === 'c0100000-0000-4000-8000-000000000001')
    expect(elisa).toBeDefined()
    expect(elisa?.data.email).toBe('elisa.colombo@vertexdigital.com')
  })

  it('dates the demo releases from the moment of the load', async () => {
    vi.useFakeTimers({ now: new Date('2030-06-30T12:00:00Z') })
    try {
      const create = vi.fn()
      const getSeed = (slug: string) => ({ slug }) as Seed
      await new D1DemoDataRepository().loadDemoData({ create } as unknown as ContentRepository, getSeed)

      const releaseDates = create.mock.calls.filter(([seed]) => seed.slug === 'changelog').map((call) => call[4].release_date)
      expect(releaseDates).toEqual(['2030-06-08', '2030-06-22'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('throws feature-not-implemented error when any demo seed is missing from seed registry', async () => {
    const repo = new D1DemoDataRepository({} as any)
    const mockContentRepo: Partial<ContentRepository> = { create: vi.fn() }
    const mockGetSeed = (slug: string): Seed | null => {
      // simulate missing 'articoli'
      if (slug === 'articoli') return null
      return {
        slug,
        label: slug,
        labelPlural: slug,
        displayNameAlias: 'name',
        allowDrafts: false,
        branches: [],
      } as Seed
    }

    await expect(repo.loadDemoData(mockContentRepo as ContentRepository, mockGetSeed)).rejects.toThrow(
      /Feature not implemented: demo seed 'articoli' is not registered/
    )
  })
})
