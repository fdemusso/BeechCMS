// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * RBAC hooks: which API call each one makes and which cached views a mutation marks stale.
 * The requests themselves are covered by ../api/rbac.api.test.ts.
 */

import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query"
import i18n from "i18next"

vi.mock("../api/rbac.api", () => ({
  rbacApi: {
    listUsers: vi.fn(),
    createUser: vi.fn(),
    setUserActive: vi.fn(),
    listAssignments: vi.fn(),
    createAssignment: vi.fn(),
    deleteAssignment: vi.fn(),
    listRoles: vi.fn(),
    createRole: vi.fn(),
    updateRole: vi.fn(),
    deleteRole: vi.fn(),
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    regenerateInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
  },
}))

import { ME_QUERY_KEY } from "@/features/shared"
import { rbacApi } from "../api/rbac.api"
import {
  useCreateAssignment,
  useCreateInvitation,
  useCreateRole,
  useCreateUser,
  useDeleteAssignment,
  useDeleteRole,
  useInvitations,
  useRbacRoles,
  useRbacUsers,
  useRegenerateInvitation,
  useRevokeInvitation,
  useSetUserActive,
  useUpdateRole,
  useUserAssignments,
} from "./use-rbac"

const USERS: QueryKey = ["rbac", "users"]
const ROLES: QueryKey = ["rbac", "roles"]
const INVITATIONS: QueryKey = ["rbac", "invitations"]
const OWN_ASSIGNMENTS: QueryKey = ["rbac", "assignments", "u1"]
const OTHER_ASSIGNMENTS: QueryKey = ["rbac", "assignments", "u2"]
const CACHED_VIEWS = [USERS, ROLES, INVITATIONS, OWN_ASSIGNMENTS, OTHER_ASSIGNMENTS, ME_QUERY_KEY]

describe("RBAC hooks", () => {
  let client: QueryClient
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

  beforeEach(() => {
    vi.clearAllMocks()
    client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    for (const key of CACHED_VIEWS) client.setQueryData(key, [])
  })

  const staleViews = () => CACHED_VIEWS.filter((key) => client.getQueryState(key)?.isInvalidated)

  async function run<TVariables>(useHook: () => { mutateAsync: (variables: TVariables) => Promise<unknown> }, variables: TVariables) {
    const { result } = renderHook(useHook, { wrapper })
    await act(async () => {
      await result.current.mutateAsync(variables)
    })
  }

  describe("queries", () => {
    it.each([
      ["useRbacUsers", useRbacUsers, rbacApi.listUsers, USERS],
      ["useRbacRoles", useRbacRoles, rbacApi.listRoles, ROLES],
      ["useInvitations", useInvitations, rbacApi.listInvitations, INVITATIONS],
    ])("%s returns what its listing answers, cached under its own key", async (_name, useHook, list, key) => {
      client.clear()
      vi.mocked(list).mockResolvedValue([{ id: "row" }] as never)

      const { result } = renderHook(() => useHook(), { wrapper })

      await waitFor(() => expect(result.current.data).toEqual([{ id: "row" }]))
      expect(client.getQueryData(key)).toEqual([{ id: "row" }])
    })

    it("useUserAssignments loads the assignments of the given user", async () => {
      client.clear()
      vi.mocked(rbacApi.listAssignments).mockResolvedValue([{ id: "a1" }] as never)

      const { result } = renderHook(() => useUserAssignments("u1", true), { wrapper })

      await waitFor(() => expect(result.current.data).toEqual([{ id: "a1" }]))
      expect(rbacApi.listAssignments).toHaveBeenCalledWith("u1")
    })

    it.each([
      ["while disabled", "u1", false],
      ["without a user", "", true],
    ])("useUserAssignments asks for nothing %s", (_name, userId, enabled) => {
      client.clear()

      const { result } = renderHook(() => useUserAssignments(userId, enabled), { wrapper })

      expect(result.current.fetchStatus).toBe("idle")
      expect(rbacApi.listAssignments).not.toHaveBeenCalled()
    })
  })

  describe("mutations", () => {
    const role = { name: "editor" } as never

    it.each([
      ["useCreateUser", () => run(useCreateUser, { email: "a@b.test" } as never), () => rbacApi.createUser, [{ email: "a@b.test" }], [USERS]],
      ["useSetUserActive", () => run(useSetUserActive, { userId: "u2", isActive: false }), () => rbacApi.setUserActive, ["u2", false], [USERS]],
      ["useCreateRole", () => run(useCreateRole, role), () => rbacApi.createRole, [role], [ROLES]],
      ["useUpdateRole", () => run(useUpdateRole, { roleId: "r1", payload: role }), () => rbacApi.updateRole, ["r1", role], [ROLES]],
      // Deleting a role cascades to every assignment made through it.
      ["useDeleteRole", () => run(useDeleteRole, "r1"), () => rbacApi.deleteRole, ["r1"], [USERS, ROLES, OWN_ASSIGNMENTS, OTHER_ASSIGNMENTS]],
      // The operator may be editing their own access, so their own profile is read again.
      ["useCreateAssignment", () => run(useCreateAssignment, { userId: "u1", roleId: "r1" } as never), () => rbacApi.createAssignment, [{ userId: "u1", roleId: "r1" }], [USERS, OWN_ASSIGNMENTS, ME_QUERY_KEY]],
      ["useDeleteAssignment", () => run(useDeleteAssignment, { assignmentId: "a1", userId: "u1" }), () => rbacApi.deleteAssignment, ["a1"], [USERS, OWN_ASSIGNMENTS, ME_QUERY_KEY]],
      ["useRegenerateInvitation", () => run(useRegenerateInvitation, "i1"), () => rbacApi.regenerateInvitation, ["i1"], [INVITATIONS]],
      ["useRevokeInvitation", () => run(useRevokeInvitation, "i1"), () => rbacApi.revokeInvitation, ["i1"], [INVITATIONS]],
    ])("%s sends its request and marks stale only the views it changed", async (_name, mutate, request, args, stale) => {
      await mutate()

      expect(request()).toHaveBeenCalledWith(...args)
      expect(staleViews()).toEqual(CACHED_VIEWS.filter((key) => stale.includes(key)))
    })

    it("a refused mutation leaves every cached view as it was", async () => {
      vi.mocked(rbacApi.deleteRole).mockRejectedValue(new Error("system-role-immutable"))
      const { result } = renderHook(() => useDeleteRole(), { wrapper })

      await act(async () => {
        await expect(result.current.mutateAsync("r1")).rejects.toThrow("system-role-immutable")
      })

      expect(staleViews()).toEqual([])
    })

    it("useCreateInvitation sends the invitation in the language of the dashboard", async () => {
      await i18n.changeLanguage("it")

      await run(useCreateInvitation, { email: "a@b.test" } as never)

      expect(rbacApi.createInvitation).toHaveBeenCalledWith({ email: "a@b.test", locale: "it" })
      expect(staleViews()).toEqual([INVITATIONS])
      await i18n.changeLanguage("en")
    })
  })
})
