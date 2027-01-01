// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { FormBranchSchema, FormSeedSchema, FormTranslations } from '../types.js'
import { evaluateCondition } from './conditional-logic.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Whether a field's `dependsOn` condition holds. A field without one, or unknown to the schema, is visible. */
export function isFormFieldVisible(
  schema: FormSeedSchema | null,
  field: string,
  values: Record<string, unknown>
): boolean {
  const branch = schema?.branches.find((b) => b.alias === field)
  if (!branch?.dependsOn) return true
  return evaluateCondition(branch.dependsOn, values)
}

/** The message for one field's value, or `undefined` when it is valid. */
function validateField(branch: FormBranchSchema, value: unknown, translations: FormTranslations): string | undefined {
  const isMissing = value === undefined || value === null || value === ''

  if (branch.type === 'email' && typeof value === 'string' && value.trim() !== '' && !EMAIL_PATTERN.test(value)) {
    return translations.invalidEmail
  }
  if (branch.type === 'number' && !isMissing && Number.isNaN(Number(value))) {
    return translations.invalidNumber
  }
  if (branch.required && (isMissing || (Array.isArray(value) && value.length === 0))) {
    return branch.type === 'file' ? translations.fileUploadNotSupported : translations.requiredField
  }
  return undefined
}

/** One message per invalid field. Hidden fields are not checked: they are not submitted either. */
export function validateFormValues(
  schema: FormSeedSchema | null,
  values: Record<string, unknown>,
  translations: FormTranslations
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const branch of schema?.branches ?? []) {
    if (!isFormFieldVisible(schema, branch.alias, values)) continue
    const message = validateField(branch, values[branch.alias], translations)
    if (message !== undefined) errors[branch.alias] = message
  }
  return errors
}
