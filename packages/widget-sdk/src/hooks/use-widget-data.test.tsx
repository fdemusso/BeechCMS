// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { WidgetFilter } from '@beechcms/core'
import { WidgetSdkProvider, type WidgetSdkClient } from '../provider.js'
import { useWidgetAggregate, useWidgetGrowth, useWidgetList, useWidgetTimeseries } from './use-widget-data.js'

/** A client whose `route` answers with `body`; the spy records the arguments of the call. */
function clientAnswering(route: keyof WidgetSdkClient, body: unknown) {
  const get = vi.fn().mockResolvedValue({ json: async () => body })
  const unused = { ':seed': { $get: vi.fn() } }
  const client = {
    aggregate: unused,
    growth: unused,
    timeseries: unused,
    distribution: unused,
    list: unused,
    [route]: { ':seed': { $get: get } },
  } as WidgetSdkClient
  return { client, get }
}

function wrapperWith(client: WidgetSdkClient) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <WidgetSdkProvider client={client}>{children}</WidgetSdkProvider>
      </QueryClientProvider>
    )
  }
}

describe('SDK data hooks', () => {
  it('fetches widget aggregate data through the injected client', async () => {
    const { client, get } = clientAnswering('aggregate', { value: 42, window: 'month' })

    const { result } = renderHook(() => useWidgetAggregate('articoli', { op: 'count' }, 'month'), {
      wrapper: wrapperWith(client),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual({ value: 42, window: 'month' })
    expect(get).toHaveBeenCalledWith({
      param: { seed: 'articoli' },
      query: { formula: JSON.stringify({ op: 'count' }), window: 'month' },
    })
  })

  it('fetches widget list data through the injected client', async () => {
    const { client, get } = clientAnswering('list', { entries: [], total: 0 })

    const { result } = renderHook(() => useWidgetList('articoli', { limit: 10, offset: 0 }), {
      wrapper: wrapperWith(client),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(get).toHaveBeenCalledWith({
      param: { seed: 'articoli' },
      query: { limit: '10', offset: '0', search: undefined, orderBy: undefined, orderDir: undefined },
    })
  })

  it.each([
    ['aggregate', (filters: readonly WidgetFilter[]) => useWidgetAggregate('articoli', { op: 'count' }, 'all', filters)],
    ['growth', (filters: readonly WidgetFilter[]) => useWidgetGrowth('articoli', { op: 'count' }, 'all', filters)],
    ['list', (filters: readonly WidgetFilter[]) => useWidgetList('articoli', { limit: 5, offset: 0, filters })],
  ] as const)('sends the filters of %s and keys the cache by them', async (route, useData) => {
    const { client, get } = clientAnswering(route, {})
    const first: WidgetFilter[] = [{ column: 'stock', op: 'is_empty' }]
    const second: WidgetFilter[] = [{ column: 'stock', op: 'is_not_empty' }]

    const { rerender } = renderHook(({ filters }) => useData(filters), {
      initialProps: { filters: first },
      wrapper: wrapperWith(client),
    })
    rerender({ filters: second })

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    expect(get.mock.calls.map(([request]) => request.query.filters)).toEqual([
      JSON.stringify(first),
      JSON.stringify(second),
    ])
  })

  it('sends no filters parameter for an empty list', async () => {
    const { client, get } = clientAnswering('aggregate', { value: 1, window: 'all' })

    const { result } = renderHook(() => useWidgetAggregate('articoli', { op: 'count' }, 'all', []), {
      wrapper: wrapperWith(client),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(get.mock.calls[0][0].query).not.toHaveProperty('filters')
  })

  it('serialises a date range as unix-second from/to instead of a preset', async () => {
    const { client, get } = clientAnswering('aggregate', { value: 1, window: { from: 100, to: 200 } })

    const { result } = renderHook(() => useWidgetAggregate('articoli', { op: 'count' }, { from: 100, to: 200 }), {
      wrapper: wrapperWith(client),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(get).toHaveBeenCalledWith({
      param: { seed: 'articoli' },
      query: { formula: JSON.stringify({ op: 'count' }), from: '100', to: '200' },
    })
  })

  it('sends the timeseries formula and filters as JSON', async () => {
    const formula = { op: 'sum', column: 'views' } as const
    const filters: WidgetFilter[] = [{ column: 'title', op: 'is_not_empty' }]
    const { client, get } = clientAnswering('timeseries', { points: [] })

    const { result } = renderHook(() => useWidgetTimeseries('articoli', formula, 'month', 'created_at', filters), {
      wrapper: wrapperWith(client),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(get).toHaveBeenCalledWith({
      param: { seed: 'articoli' },
      query: { formula: JSON.stringify(formula), groupColumn: 'created_at', window: 'month', filters: JSON.stringify(filters) },
    })
  })

  it('throws when used outside a WidgetSdkProvider', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    expect(() =>
      renderHook(() => useWidgetAggregate('articoli', { op: 'count' }, 'month'), {
        wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
      }),
    ).toThrow(/WidgetSdkProvider/)
  })
})
