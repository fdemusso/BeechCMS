// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Integration test: verifies that the N+1 mitigation strategy works correctly.
 * The list response embeds a `relations` map; the hook primes the TanStack cache,
 * allowing RelationDisplay to render synchronously without firing per-row requests.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, waitFor, act } from "@testing-library/react"
import { render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"

const mocked = vi.hoisted(() => ({ list: vi.fn(), byId: vi.fn() }))

vi.mock("@/lib/rpc", () => ({
  rpc: { api: { content: { ":slug": { $get: mocked.list, ":id": { $get: mocked.byId } } } } },
}))

vi.mock("@/features/shared", () => ({
  // The list's queryFn reads the schema from this cache entry to prime the relation labels.
  schemaQueryOptions: () => ({ queryKey: ["schema"] }),
  useSchema: vi.fn(),
  useActiveSeed: vi.fn(),
  useLocalizeEntryData: () => (_seed: unknown, data: Record<string, unknown>) => data,
}))

import { rpc } from "@/lib/rpc"
import { toListQuery } from "@/lib/content-api"
import { useSchema } from "@/features/shared"
import { useContentList } from "@/features/content-management/hooks/use-content-list"
import { RelationDisplay } from "@/components/fields/display/relation"
import { CONTENT_QUERY_KEYS } from "@/features/content-management/consts/content.keys"
import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"

type RelationRecord = Awaited<ReturnType<FieldsContextType["fetchById"]>>

const mockFieldsConfig: FieldsContextType = {
  useSchema,
  useLocaleConfig: () => undefined,
  useCanBrowseMedia: () => false,
  fetchById: async (slug, id): Promise<RelationRecord> => (await rpc.api.content[":slug"][":id"].$get({ param: { slug, id } })).json(),
  searchRelations: async (slug, params) => {
    const response = await rpc.api.content[":slug"].$get({ param: { slug }, query: toListQuery({ ...params, page: 1 }) })
    return ((await response.json()) as { items: RelationRecord[] }).items
  },
  queryKeys: { detail: CONTENT_QUERY_KEYS.detail, lists: CONTENT_QUERY_KEYS.lists },
  components: { EntryEditorDialog: () => null, RichtextEditor: () => null, MediaPicker: () => null },
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // gcTime must be > 0 so setQueryData entries without observers aren't
      // immediately garbage-collected before our assertions run.
      queries: { retry: false, gcTime: 5000 },
    },
  })
}

const articlesSeed = {
  slug: "articles",
  label: "Articles",
  displayNameAlias: "title",
  branches: [
    { id: "br_01", alias: "title", label: "Title", type: "text" },
    { id: "br_02", alias: "author_id", label: "Author", type: "relation", targetSeed: "team" },
  ],
}

const teamSeed = {
  slug: "team",
  label: "Team",
  displayNameAlias: "name",
  branches: [{ id: "br_01", alias: "name", label: "Name", type: "text" }],
}

const listResponseWithRelations = {
  items: [
    {
      id: "article-1",
      slug: "hello-world",
      status: "published",
      data: { title: "Hello World", author_id: "team-1" },
      created_at: 1000,
      updated_at: 1000,
      has_pending_draft: false,
    },
    {
      id: "article-2",
      slug: "second",
      status: "published",
      data: { title: "Second Post", author_id: "team-2" },
      created_at: 1000,
      updated_at: 1000,
      has_pending_draft: false,
    },
  ],
  total: 2,
  page: 1,
  limit: 10,
  relations: {
    author_id: {
      "team-1": "Ada Lovelace",
      "team-2": "Grace Hopper",
    },
  },
}

describe("useContentList — cache priming from relations", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
    ;(useSchema as ReturnType<typeof vi.fn>).mockReturnValue({
      data: [articlesSeed, teamSeed],
      isLoading: false,
    })
    mocked.list.mockResolvedValue({ json: async () => listResponseWithRelations })
    queryClient.setQueryData(["schema"], [articlesSeed, teamSeed])
  })

  it("primes relation detail caches after list fetch", async () => {
    const { result } = renderHook(
      () => useContentList("articles", { page: 1, limit: 10 }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      }
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    // Flush useEffect (runs after React commit)
    await act(async () => {})

    const team1Cache = queryClient.getQueryData(CONTENT_QUERY_KEYS.detail("team", "team-1"))
    const team2Cache = queryClient.getQueryData(CONTENT_QUERY_KEYS.detail("team", "team-2"))

    expect(team1Cache).toBeDefined()
    expect((team1Cache as any)?.data?.name).toBe("Ada Lovelace")

    expect(team2Cache).toBeDefined()
    expect((team2Cache as any)?.data?.name).toBe("Grace Hopper")
  })

  it("has the labels cached by the first render that sees the rows, before any effect runs", async () => {
    let cachedAtFirstData: unknown
    const { result } = renderHook(
      () => {
        const list = useContentList("articles", { page: 1, limit: 10 })
        if (list.data && cachedAtFirstData === undefined) {
          cachedAtFirstData = queryClient.getQueryData(CONTENT_QUERY_KEYS.detail("team", "team-1"))
        }
        return list
      },
      { wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider> },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(cachedAtFirstData).toMatchObject({ data: { name: "Ada Lovelace" } })
  })
})

describe("RelationDisplay — resolves from primed cache synchronously", () => {
  let queryClient: QueryClient

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = makeQueryClient()
    ;(useSchema as ReturnType<typeof vi.fn>).mockReturnValue({
      data: [articlesSeed, teamSeed],
      isLoading: false,
    })
  })

  it("renders human label from primed cache without firing fetchById", () => {
    // Prime the cache manually (simulates what useContentList does)
    queryClient.setQueryData(CONTENT_QUERY_KEYS.detail("team", "team-1"), {
      id: "team-1",
      slug: null,
      status: "published",
      data: { name: "Ada Lovelace" },
      created_at: null,
      updated_at: null,
    })

    const branch = {
      id: "br_02",
      alias: "author_id",
      label: "Author",
      type: "relation",
      targetSeed: "team",
    }

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <FieldsProvider value={mockFieldsConfig}>
            <RelationDisplay branch={branch as any} value="team-1" />
          </FieldsProvider>
        </MemoryRouter>
      </QueryClientProvider>
    )

    // Label resolves synchronously — no loading state
    expect(screen.queryByText(/Loading/)).not.toBeInTheDocument()
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument()

    // No extra fetchById calls fired
    expect(mocked.byId).not.toHaveBeenCalled()
  })
})
