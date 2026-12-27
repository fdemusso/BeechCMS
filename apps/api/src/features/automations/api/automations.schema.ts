// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// Mirror: apps/dashboard/src/features/automations/schema/automation.schema.ts — keep structurally identical.
import { z } from 'zod'
import type { WhenNode } from '@beechcms/core'
import { isPrivateHost } from '@beechcms/core'
import { AUTOMATION_RESERVED_WORDS } from '../../../shared/template-grammar/template-grammar'
import { isValidCronExpression } from '../engine/cron-runner.utils'

// ---------------------------------------------------------------------------
// Trigger conditions — recursive WhenNode schema (Task 14)
// ---------------------------------------------------------------------------

const whenOperandSchema = z.union([
  z.object({ kind: z.literal('literal'), value: z.unknown() }),
  z.object({ kind: z.literal('ref'), key: z.string().min(1) }),
])

const whenPredicateSchema = z.object({
  kind: z.literal('predicate'),
  left: whenOperandSchema,
  op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'startswith', 'endswith', 'in', 'notin', 'isempty', 'isnotempty', 'matches']),
  right: whenOperandSchema.optional(),
})

const whenNodeSchema: z.ZodType<WhenNode> = z.lazy(() =>
  z.union([
    whenPredicateSchema,
    z.object({
      kind: z.literal('group'),
      op: z.enum(['AND', 'OR']),
      children: z.array(whenNodeSchema).min(1),
      negate: z.boolean().optional(),
    }),
  ]),
)

const MAX_CONDITION_DEPTH = 10

/** Walks the raw body iteratively so a deep tree is rejected before the recursive schema ever descends into it. */
function exceedsMaxDepth(root: unknown): boolean {
  const pending: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }]
  while (pending.length > 0) {
    const { node, depth } = pending.pop()!
    if (depth > MAX_CONDITION_DEPTH) return true
    if (typeof node !== 'object' || node === null) continue
    const children = (node as { kind?: unknown; children?: unknown }).children
    if ((node as { kind?: unknown }).kind === 'group' && Array.isArray(children)) {
      for (const child of children) pending.push({ node: child, depth: depth + 1 })
    }
  }
  return false
}

const triggerConditionsSchema = z
  .unknown()
  .transform((value, ctx) => {
    if (exceedsMaxDepth(value)) {
      ctx.issues.push({ code: 'custom', message: `WhenNode nesting exceeds maximum depth of ${MAX_CONDITION_DEPTH}`, input: value })
      return z.NEVER
    }
    return value
  })
  .pipe(whenNodeSchema.nullable())
  .optional()

const setVariableFilterSchema = z.object({
  field: z.string().min(1),
  op: z.enum(['eq', 'neq', 'contains', 'gt', 'lt', 'isempty', 'isnotempty']),
  value: z.unknown(),
})

// ---------------------------------------------------------------------------
// Action schemas
// ---------------------------------------------------------------------------

const setVariableActionSchema = z.object({
  type: z.literal('set_variable'),
  name: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
    .refine((v) => !AUTOMATION_RESERVED_WORDS.has(v), {
      message: 'automations.editor.errors.variableNameReserved',
    }),
  seed_slug: z.string().min(1).optional(),
  fixed_id: z.string().min(1).optional(),
  column: z.string().min(1).optional(),
  filters: z.array(setVariableFilterSchema).default([]),
  order_by: z.string().optional(),
  order: z.enum(['asc', 'desc']).optional(),
  load_type: z.enum(['fruit', 'branch']).optional(),  // accepted but ignored at runtime
})

const webhookActionSchema = z.object({
  type: z.literal('webhook'),
  url: z
    .url()
    .refine((u) => {
      try { return new URL(u).protocol === 'https:' } catch { return false }
    }, { message: 'automations.editor.errors.webhookHttpsRequired' })
    .refine((u) => {
      try { return !isPrivateHost(new URL(u).hostname) } catch { return false }
    }, { message: 'automations.editor.errors.webhookPrivateHostBlocked' }),
  method: z.enum(['POST', 'GET', 'PUT']).optional(),
  // null keeps the stored value: responses never carry one, so an unchanged header comes back as null.
  headers: z.record(z.string(), z.string().nullable()).optional(),
  body_template: z.preprocess(
    (v) => (v == null ? '' : v),
    z.string().min(1, 'automations.editor.errors.bodyRequired'),
  ),
})

// The executor interpolates `to` at run time, so a recipient is an address or a template with a placeholder.
const PLACEHOLDER_RE = /\{\{[^{}]+\}\}/

const sendMailActionSchema = z.object({
  type: z.literal('send_mail'),
  to: z.union([z.email(), z.string().regex(PLACEHOLDER_RE)]),
  subject_template: z.string().min(1),
  body_template: z.string().min(1),
})

const editFieldActionSchema = z.object({
  type: z.literal('edit_field'),
  field: z.string().min(1),
  value: z.unknown(),
})

const createEntryActionSchema = z.object({
  type: z.literal('create_entry'),
  seed_slug: z.string().min(1),
  field_map: z.record(z.string(), z.string()),
})

const automationActionSchema = z.discriminatedUnion('type', [
  setVariableActionSchema,
  webhookActionSchema,
  sendMailActionSchema,
  editFieldActionSchema,
  createEntryActionSchema,
])

// ---------------------------------------------------------------------------
// Triggers schema
// ---------------------------------------------------------------------------

const automationTriggerSchema = z.object({
  event: z.enum(['create', 'update', 'delete', 'cron']),
  cron: z.string().nullable().optional(),
})

const triggersSchema = z
  .array(automationTriggerSchema)
  .min(1, 'At least one trigger is required')
  .refine(
    (triggers) => triggers.filter((t) => t.event === 'cron').length <= 1,
    { message: 'Only one cron trigger is allowed per automation' },
  )
  .refine(
    (triggers) => {
      const events = triggers.map((t) => t.event)
      return new Set(events).size === events.length
    },
    { message: 'Duplicate trigger events are not allowed' },
  )
  .refine(
    (triggers) => triggers.every((t) => t.event !== 'cron' || !!t.cron),
    { message: 'cron expression is required for cron triggers', path: ['cron'] },
  )
  // An expression the runner cannot parse is stored and then never fires, with no signal to the author.
  .refine(
    (triggers) => triggers.every((t) => t.event !== 'cron' || !t.cron || isValidCronExpression(t.cron)),
    { message: 'cron expression is invalid', path: ['cron'] },
  )

// ---------------------------------------------------------------------------
// Automation create/update schemas
// ---------------------------------------------------------------------------

const createAutomationBaseSchema = z.object({
  seed_slug: z.string().min(1),
  name: z.string().min(1).max(100),
  // No default here: on an update, an absent value must keep the stored one.
  enabled: z.boolean().optional(),
  triggers: triggersSchema,
  trigger_conditions: triggerConditionsSchema,
  actions: z.array(automationActionSchema).min(1, 'At least one action is required'),
})

export const createAutomationSchema = createAutomationBaseSchema

export const updateAutomationSchema = createAutomationBaseSchema.partial()

export const toggleAutomationSchema = z.object({
  enabled: z.boolean(),
})

/** `GET /automations?seed=`: an empty `seed` is as good as none. */
export const listAutomationsQuerySchema = z.object({
  seed: z.string().min(1),
})

type CreateAutomationBody = z.infer<typeof createAutomationSchema>
export type AutomationActionBody = z.infer<typeof automationActionSchema>
type UpdateAutomationBody = z.infer<typeof updateAutomationSchema>
