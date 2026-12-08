// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  ENTRY_TEMPLATE_NAME_MAX_LENGTH,
  MAX_ENTRY_TEMPLATES_PER_SEED,
  type EntryTemplatePrefill,
} from "@beechcms/core"
import { isApiError, problemCode } from "@/lib/http/api-error"
import {
  createEntryTemplate,
  deleteEntryTemplate,
  fetchEntryTemplate,
  fetchEntryTemplatePrefill,
  fetchEntryTemplates,
  updateEntryTemplate,
} from "../api/entry-templates.api"

export const ENTRY_TEMPLATES_QUERY_KEY = (slug: string) => ["entry-templates", slug] as const
export const ENTRY_TEMPLATE_QUERY_KEY = (slug: string, templateId: string) =>
  ["entry-templates", slug, templateId] as const

/** The seed's templates. `enabled` is the caller's content:read AND content:create on the seed. */
export function useEntryTemplates(slug: string, options: { enabled: boolean }) {
  return useQuery({
    queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug),
    queryFn: () => fetchEntryTemplates(slug),
    staleTime: 30_000,
    enabled: options.enabled && Boolean(slug),
  })
}

/** mutate(templateId): fetches the prefill for one use. Never cached: expressions resolve at the moment of use. */
export function useApplyEntryTemplate(slug: string) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  return useMutation({
    mutationFn: (templateId: string) => fetchEntryTemplatePrefill(slug, templateId),
    onSuccess: (prefill: EntryTemplatePrefill) => {
      if (prefill.allValuesDiscarded) {
        toast.info(t("entryTemplates.apply.allValuesDiscarded"))
      } else if (prefill.issues.length > 0) {
        toast.info(t("entryTemplates.apply.valuesLeftOut", { count: prefill.issues.length }))
      }
    },
    onError: (error) => {
      if (problemCode(error) === "content-entry-template-not-found") {
        toast.error(t("entryTemplates.apply.notFound"))
        void queryClient.invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })
        return
      }
      toast.error(t("entryTemplates.apply.failed"))
    },
  })
}

/** One template for the authoring form. `enabled`: content:update on the seed. */
export function useEntryTemplate(slug: string, templateId: string | undefined, options: { enabled: boolean }) {
  return useQuery({
    queryKey: ENTRY_TEMPLATE_QUERY_KEY(slug, templateId ?? ""),
    queryFn: () => fetchEntryTemplate(slug, templateId as string),
    enabled: options.enabled && Boolean(slug && templateId),
    // A 404 means the template was deleted; retrying only delays the notice.
    retry: false,
  })
}

export interface SaveEntryTemplateInput {
  /** `undefined`: a new template. */
  readonly templateId: string | undefined
  readonly name: string
  readonly values: Record<string, unknown>
}

/** Errors the form shows on itself. `ok: false` without either: already reported by a toast. */
export type EntryTemplateSaveResult =
  | { readonly ok: true }
  | {
      readonly ok: false
      readonly nameError?: string
      readonly fieldErrors?: readonly { field: string; message: string }[]
    }

export function useSaveEntryTemplate(slug: string) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const mutation = useMutation({
    mutationFn: ({ templateId, name, values }: SaveEntryTemplateInput) =>
      templateId ? updateEntryTemplate(slug, templateId, { name, values }) : createEntryTemplate(slug, { name, values }),
  })
  const { mutateAsync } = mutation

  const save = React.useCallback(
    async (input: SaveEntryTemplateInput): Promise<EntryTemplateSaveResult> => {
      const invalidateList = () => queryClient.invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })
      try {
        await mutateAsync(input)
        toast.success(t(input.templateId ? "entryTemplates.editor.saved" : "entryTemplates.editor.created"))
        void invalidateList()
        return { ok: true }
      } catch (error) {
        const fieldErrors = isApiError(error) && error.status === 400 ? error.data?.errors : undefined
        if (fieldErrors && fieldErrors.length > 0) {
          return {
            ok: false,
            fieldErrors: fieldErrors.map((entry) => ({ field: entry.field ?? "", message: entry.message ?? "" })),
          }
        }
        switch (problemCode(error)) {
          case "content-entry-template-name-taken":
            return { ok: false, nameError: t("entryTemplates.editor.nameTaken") }
          case "content-invalid-entry-template":
            return {
              ok: false,
              nameError: t("entryTemplates.editor.nameInvalid", { max: ENTRY_TEMPLATE_NAME_MAX_LENGTH }),
            }
          case "content-entry-template-limit-reached":
            toast.error(t("entryTemplates.editor.limitReached", { max: MAX_ENTRY_TEMPLATES_PER_SEED }))
            return { ok: false }
          case "content-entry-template-not-found":
            toast.error(t("entryTemplates.apply.notFound"))
            void invalidateList()
            return { ok: false }
          case "content-dangerous-content":
            toast.error(t("entryTemplates.editor.dangerousContent"))
            return { ok: false }
          default:
            toast.error(t("entryTemplates.editor.saveFailed"))
            return { ok: false }
        }
      }
    },
    [mutateAsync, t, queryClient, slug]
  )

  return { save, isPending: mutation.isPending }
}

/** mutate(templateId): deletes for good (no trash). */
export function useDeleteEntryTemplate(slug: string) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  return useMutation({
    mutationFn: (templateId: string) => deleteEntryTemplate(slug, templateId),
    onSuccess: () => {
      toast.success(t("entryTemplates.delete.done"))
      void queryClient.invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })
    },
    onError: (error) => {
      if (problemCode(error) === "content-entry-template-not-found") {
        void queryClient.invalidateQueries({ queryKey: ENTRY_TEMPLATES_QUERY_KEY(slug) })
        return
      }
      toast.error(t("entryTemplates.delete.failed"))
    },
  })
}
