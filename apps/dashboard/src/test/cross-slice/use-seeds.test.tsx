// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { Seed } from '@beechcms/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/features/content-management/api/content.api', () => ({ contentApi: { fetchList: vi.fn() } }))
vi.mock('@/features/seed-builder/api/seeds.api', () => ({
  seedsApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    hardDelete: vi.fn(),
    dropBranch: vi.fn(),
    dropOrphan: vi.fn(),
    renameBranch: vi.fn(),
    retypeBranch: vi.fn(),
    rebuildFts: vi.fn(),
    getOrphans: vi.fn(),
  },
}))

import { toast } from 'sonner'
import { contentApi } from '@/features/content-management/api/content.api'
import { ApiError } from '@/lib/http/api-error'
import { seedsApi } from '@/features/seed-builder/api/seeds.api'
import * as seeds from '@/features/seed-builder/hooks/use-seeds'

const SEED = { slug: 'posts' } as Seed

let client: QueryClient

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

interface Mutation {
  readonly name: string
  readonly use: () => { mutateAsync: (input: never) => Promise<unknown> }
  readonly input: unknown
  readonly request: keyof typeof seedsApi
  /** The arguments the API must receive, in order. */
  readonly sent: unknown[]
}

const MUTATIONS: Mutation[] = [
  { name: 'useCreateSeed', use: seeds.useCreateSeed, input: SEED, request: 'create', sent: [SEED] },
  { name: 'useUpdateSeed', use: seeds.useUpdateSeed, input: { slug: 'posts', seed: SEED }, request: 'update', sent: ['posts', SEED] },
  { name: 'useDeleteSeed', use: seeds.useDeleteSeed, input: 'posts', request: 'remove', sent: ['posts'] },
  { name: 'useHardDeleteSeed', use: seeds.useHardDeleteSeed, input: { slug: 'posts', confirm: 'posts' }, request: 'hardDelete', sent: ['posts', 'posts'] },
  { name: 'useDropBranch', use: seeds.useDropBranch, input: { slug: 'posts', branchId: 'br_01', confirm: 'title' }, request: 'dropBranch', sent: ['posts', 'br_01', 'title'] },
  { name: 'useDropOrphan', use: seeds.useDropOrphan, input: { slug: 'posts', column: 'old', confirm: 'old' }, request: 'dropOrphan', sent: ['posts', 'old', 'old'] },
  { name: 'useRenameBranch', use: seeds.useRenameBranch, input: { slug: 'posts', branchId: 'br_01', newAlias: 'heading', confirm: 'title' }, request: 'renameBranch', sent: ['posts', 'br_01', 'heading', 'title'] },
  { name: 'useRetypeBranch', use: seeds.useRetypeBranch, input: { slug: 'posts', branchId: 'br_01', newType: 'number', confirm: 'title' }, request: 'retypeBranch', sent: ['posts', 'br_01', 'number', 'title'] },
  { name: 'useRebuildFts', use: () => seeds.useRebuildFts('posts'), input: undefined, request: 'rebuildFts', sent: ['posts'] },
]

const run = (mutation: Mutation) => {
  const { result } = renderHook(() => mutation.use(), { wrapper })
  return act(() => result.current.mutateAsync(mutation.input as never).catch((error: unknown) => error))
}

beforeEach(() => {
  vi.clearAllMocks()
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
})

describe.each(MUTATIONS)('$name', (mutation) => {
  it('sends the change and marks the content type list and the schema as stale', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries')

    await run(mutation)

    expect(vi.mocked(seedsApi[mutation.request]).mock.calls[0].slice(0, mutation.sent.length)).toEqual(mutation.sent)
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([['seeds'], ['schema']])
  })

  it('shows the detail of a refusal and leaves the cached lists as they are', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    vi.mocked(seedsApi[mutation.request]).mockRejectedValueOnce(new ApiError(422, { detail: 'Column is in use' }))

    await run(mutation)

    expect(toast.error).toHaveBeenCalledWith(expect.any(String), { description: 'Column is in use' })
    expect(invalidate).not.toHaveBeenCalled()
  })
})

describe('useDeleteSeed', () => {
  it('leaves a 409 to the delete dialog, which lists the referencing content types', async () => {
    vi.mocked(seedsApi.remove).mockRejectedValueOnce(new ApiError(409, { detail: 'Referenced by authors' }))

    await run(MUTATIONS.find((mutation) => mutation.request === 'remove')!)

    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('useCreateSeed', () => {
  it.each([
    ['the title of a problem without a detail', new ApiError(400, { title: 'Invalid seed' }), 'Invalid seed'],
    ['the error itself when no response arrived', new TypeError('Failed to fetch'), 'TypeError: Failed to fetch'],
  ])('describes a failure with %s', async (_label, failure, description) => {
    vi.mocked(seedsApi.create).mockRejectedValueOnce(failure)

    await run(MUTATIONS[0])

    expect(toast.error).toHaveBeenCalledWith(expect.any(String), { description })
  })
})

describe('useSeedHasEntries', () => {
  it.each([
    [3, true],
    [0, false],
  ])('with %i entries in the content type answers %s', async (total, expected) => {
    vi.mocked(contentApi.fetchList).mockResolvedValueOnce({ total } as Awaited<ReturnType<typeof contentApi.fetchList>>)

    const { result } = renderHook(() => seeds.useSeedHasEntries('posts'), { wrapper })

    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(result.current).toBe(expected)
    expect(contentApi.fetchList).toHaveBeenCalledWith('posts', { page: 1, limit: 1 })
  })

  it('asks nothing for a content type that has no slug yet', () => {
    const { result } = renderHook(() => seeds.useSeedHasEntries(undefined), { wrapper })

    expect(result.current).toBe(false)
    expect(contentApi.fetchList).not.toHaveBeenCalled()
  })
})

describe('useSeeds', () => {
  it('returns the content types the API lists', async () => {
    const listed = [{ definition: SEED }] as Awaited<ReturnType<typeof seedsApi.list>>
    vi.mocked(seedsApi.list).mockResolvedValueOnce(listed)

    const { result } = renderHook(() => seeds.useSeeds(), { wrapper })

    await waitFor(() => expect(result.current.data).toEqual(listed))
  })
})

describe('useOrphans', () => {
  it('asks for the orphan columns of the content type', async () => {
    const orphans = { orphans: ['old'] } as unknown as Awaited<ReturnType<typeof seedsApi.getOrphans>>
    vi.mocked(seedsApi.getOrphans).mockResolvedValueOnce(orphans)

    const { result } = renderHook(() => seeds.useOrphans('posts'), { wrapper })

    await waitFor(() => expect(result.current.data).toEqual(orphans))
    expect(seedsApi.getOrphans).toHaveBeenCalledWith('posts')
  })
})
