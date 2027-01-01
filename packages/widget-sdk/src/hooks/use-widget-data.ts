// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useQuery } from '@tanstack/react-query'
import { isDateRange, type AggregateFormula, type DistributionFormula, type WidgetWindow, type TimeseriesPoint, type DistributionSlice, type WidgetFilter } from '@beechcms/core'
import { useWidgetSdkClient, type WidgetSdkClient } from '../provider.js'

const STALE_TIME = 60 * 1000

export interface WidgetAggregateResponse {
  value: number
  window: WidgetWindow
}

/** Serialises a {@link WidgetWindow} into the route's `window` or `from`/`to` query params. */
function windowParams(window: WidgetWindow): { window?: string; from?: string; to?: string } {
  return isDateRange(window) ? { from: String(window.from), to: String(window.to) } : { window }
}

/** No filter sends no parameter. */
function filterParams(filters: readonly WidgetFilter[] | undefined): { filters?: string } {
  return filters?.length ? { filters: JSON.stringify(filters) } : {}
}

export interface WidgetGrowthResponse {
  current: number
  previous: number
  percentageChange: number
  trend: 'up' | 'down' | 'flat'
}

export interface WidgetTimeseriesResponse {
  points: TimeseriesPoint[]
}

export interface WidgetDistributionResponse {
  slices: DistributionSlice[]
  /** The sum over every value of the column, the ones past the limit included. */
  total: number
}

export interface WidgetListEntry {
  id: string
  slug: string
  status: string
  createdAt: number
  updatedAt: number
  [key: string]: unknown
}

export interface WidgetListResponse {
  entries: WidgetListEntry[]
  total: number
}

export interface WidgetListParams {
  limit: number
  offset: number
  search?: string
  orderByColumn?: string
  orderDirection?: 'ASC' | 'DESC'
  /** Only the entries that match every filter. */
  filters?: readonly WidgetFilter[]
}

async function fetchWidgetAggregate(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
): Promise<WidgetAggregateResponse> {
  const res = await client.aggregate[':seed'].$get({
    param: { seed: seedSlug },
    query: { formula: JSON.stringify(formula), ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetGrowth(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
): Promise<WidgetGrowthResponse> {
  const res = await client.growth[':seed'].$get({
    param: { seed: seedSlug },
    query: { formula: JSON.stringify(formula), ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetTimeseries(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  groupColumn: string,
  filters?: readonly WidgetFilter[],
): Promise<WidgetTimeseriesResponse> {
  const res = await client.timeseries[':seed'].$get({
    param: { seed: seedSlug },
    query: { formula: JSON.stringify(formula), groupColumn, ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetDistribution(
  client: WidgetSdkClient,
  seedSlug: string,
  column: string,
  window: WidgetWindow,
  limit: number,
  formula: DistributionFormula,
  filters?: readonly WidgetFilter[],
): Promise<WidgetDistributionResponse> {
  const res = await client.distribution[':seed'].$get({
    param: { seed: seedSlug },
    query: { column, limit: String(limit), formula: JSON.stringify(formula), ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetList(
  client: WidgetSdkClient,
  seedSlug: string,
  params: WidgetListParams,
): Promise<WidgetListResponse> {
  const res = await client.list[':seed'].$get({
    param: { seed: seedSlug },
    query: {
      limit: String(params.limit),
      offset: String(params.offset),
      search: params.search,
      orderBy: params.orderByColumn,
      orderDir: params.orderDirection?.toLowerCase(),
      ...filterParams(params.filters),
    },
  })
  return res.json()
}

export function useWidgetAggregate(
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'aggregate', seedSlug, formula, window, filters ?? []],
    queryFn: () => fetchWidgetAggregate(client, seedSlug, formula, window, filters),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

export function useWidgetGrowth(
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'growth', seedSlug, formula, window, filters ?? []],
    queryFn: () => fetchWidgetGrowth(client, seedSlug, formula, window, filters),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

export function useWidgetTimeseries(
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  groupColumn: string,
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'timeseries', seedSlug, formula, window, groupColumn, filters ?? []],
    queryFn: () => fetchWidgetTimeseries(client, seedSlug, formula, window, groupColumn, filters),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

/** `formula` is what each slice measures: the number of entries, unless you sum a field. */
export function useWidgetDistribution(
  seedSlug: string,
  column: string,
  window: WidgetWindow,
  limit: number,
  formula: DistributionFormula = { op: 'count' },
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'distribution', seedSlug, column, window, limit, formula, filters ?? []],
    queryFn: () => fetchWidgetDistribution(client, seedSlug, column, window, limit, formula, filters),
    enabled: !!seedSlug && !!column,
    staleTime: STALE_TIME,
  })
}

export function useWidgetList(seedSlug: string, params: WidgetListParams) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'list', seedSlug, params],
    queryFn: () => fetchWidgetList(client, seedSlug, params),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}
