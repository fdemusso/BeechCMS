// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { UseBeechFormOptions, UseBeechFormReturn } from '../types.js'
import { DEFAULT_HONEYPOT_NAME } from '../core/honeypot.js'
import { clearFormDraft, loadFormDraft, purgeStaleFormDrafts, saveFormDraft } from '../core/draft-storage.js'
import { buildSubmissionData, describeRejection, postSubmission } from '../core/form-submission.js'
import { isFormFieldVisible, validateFormValues } from '../core/form-validation.js'
import { getTranslations } from '../i18n/translations.js'
import { useFormSchema } from './useFormSchema.js'
import { useTimeTrap } from './useTimeTrap.js'

const SYSTEM_CLOCK = { now: () => Date.now() }

/** A stored value as an input's `value`: text, a number or a list as they are, anything else as text. */
function toInputValue(value: unknown): string | number | readonly string[] {
  if (typeof value === 'string' || typeof value === 'number' || Array.isArray(value)) return value
  return value === undefined || value === null ? '' : String(value)
}

/** Every one of `fields` marked as touched, so its error is shown. */
const allTouched = (fields: string[]): Record<string, boolean> => Object.fromEntries(fields.map((field) => [field, true]))

export function useBeechForm<TValues extends Record<string, unknown> = Record<string, unknown>>(
  options: UseBeechFormOptions<TValues>
): UseBeechFormReturn<TValues> {
  const {
    seed,
    baseUrl = '',
    apiKey = '',
    locale = 'en',
    translations: customTranslations,
    initialValues = {},
    disableDraft = false,
    excludeFromDraft,
    draftTtlMs,
    disableAntiBot = false,
    honeypotField = DEFAULT_HONEYPOT_NAME,
    includeFields,
    excludeFields,
    onSuccess,
    onError,
    clock = SYSTEM_CLOCK,
  } = options

  const seedSlug = typeof seed === 'string' ? seed : seed.slug

  const { schema, isLoadingSchema } = useFormSchema({ seed, seedSlug, baseUrl, apiKey, includeFields, excludeFields })

  const translations = useMemo(() => getTranslations(locale, customTranslations), [locale, customTranslations])

  const [values, setValues] = useState<TValues>(() => {
    const base = { ...initialValues } as TValues
    if (!disableDraft) {
      const saved = loadFormDraft<TValues>(seedSlug)
      if (saved) return { ...base, ...saved }
    }
    return base
  })

  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [touched, setTouched] = useState<Record<string, boolean | undefined>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [isDraftRestored, setIsDraftRestored] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  // Anti-Bot: Honeypot State
  const [honeypotValue, setHoneypotValue] = useState('')

  // Anti-Bot: Time Trap State
  const {
    token: timeTrapToken,
    refresh: refreshTimeTrapToken,
    restart: restartTimeTrap,
    isExpiring: isTimeTrapExpiring,
    isTooEarly: isTimeTrapTooEarly,
  } = useTimeTrap({ isEnabled: !disableAntiBot, baseUrl, clock })

  // Initial mount: load draft indicator & fetch time-trap token
  useEffect(() => {
    if (!disableDraft) {
      purgeStaleFormDrafts()
      const saved = loadFormDraft<TValues>(seedSlug)
      if (saved && Object.keys(saved).length > 0) {
        setIsDraftRestored(true)
      }
    }

    restartTimeTrap()
  }, [seedSlug, disableDraft, restartTimeTrap])

  // Keyed by content so an inline `excludeFromDraft={[...]}` does not re-run the save effect every render
  const excludeFromDraftKey = (excludeFromDraft ?? []).join('\n')
  const draftExclude = useMemo(() => {
    const classified = (schema?.branches ?? [])
      .filter((b) => b.classification !== undefined && b.classification !== 'public')
      .map((b) => b.alias)
    return [...classified, ...excludeFromDraftKey.split('\n').filter(Boolean)]
  }, [schema, excludeFromDraftKey])

  // Real-time auto-save draft
  useEffect(() => {
    if (!disableDraft && !isSuccess) {
      saveFormDraft(seedSlug, values, { exclude: draftExclude, ttlMs: draftTtlMs })
    }
  }, [seedSlug, values, disableDraft, isSuccess, draftExclude, draftTtlMs])

  const setFieldValue = useCallback((field: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => {
      const next = { ...prev }
      delete next[field]
      return next
    })
  }, [])

  const setFieldTouched = useCallback((field: string, isTouched = true) => {
    setTouched((prev) => ({ ...prev, [field]: isTouched }))
  }, [])

  const setFieldError = useCallback((field: string, error?: string) => {
    setErrors((prev) => {
      const next = { ...prev }
      if (error) next[field] = error
      else delete next[field]
      return next
    })
  }, [])

  const isFieldVisible = useCallback(
    (field: string): boolean => isFormFieldVisible(schema, field, values),
    [schema, values]
  )

  const register = useCallback(
    (field: string) => {
      const fieldError = errors[field]
      const isFieldTouched = touched[field]
      const branch = schema?.branches.find((b) => b.alias === field)
      const isRequired = branch?.required ?? false

      return {
        name: field,
        value: toInputValue(values[field]),
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
          const val = e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value
          setFieldValue(field, val)
        },
        onBlur: () => setFieldTouched(field, true),
        'aria-invalid': !!(isFieldTouched && fieldError),
        'aria-required': isRequired,
        // Same condition as FormField rendering the message, so the reference never points at nothing.
        'aria-describedby': isFieldTouched && fieldError ? `${field}-error` : undefined,
      }
    },
    [errors, touched, schema, values, setFieldValue, setFieldTouched]
  )

  const registerHoneypot = useCallback(() => {
    return {
      name: honeypotField,
      value: honeypotValue,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setHoneypotValue(e.target.value),
      tabIndex: -1,
      autoComplete: 'off',
      'aria-hidden': true,
    }
  }, [honeypotField, honeypotValue])

  // The public add route stores no file and refuses one, so a chosen file is never kept or sent.
  const handleFileChange = useCallback(
    async (field: string, file: File | null) => {
      setValues((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
      setFieldError(field, file ? translations.fileUploadNotSupported : undefined)
      // FormField renders an error only for a touched field.
      if (file) setFieldTouched(field, true)
    },
    [translations, setFieldError, setFieldTouched]
  )

  const validate = useCallback((): boolean => {
    const nextErrors = validateFormValues(schema, values, translations)
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }, [schema, values, translations])

  const handleSubmit = useCallback(
    async (e?: React.FormEvent<HTMLFormElement>): Promise<boolean> => {
      if (e) e.preventDefault()
      setServerError(null)

      if (!validate()) {
        if (schema) setTouched((prev) => ({ ...prev, ...allTouched(schema.branches.map((b) => b.alias)) }))
        return false
      }

      const refuseAsBot = (shownMessage: string, reason: string): false => {
        setServerError(shownMessage)
        onError?.({ status: 422, message: reason })
        return false
      }

      if (honeypotValue.trim() !== '') return refuseAsBot(translations.genericErrorMessage, 'Bot submission rejected')

      // A token near the end of its 1 h window would be refused by the server: replace it first.
      if (isTimeTrapExpiring()) await refreshTimeTrapToken()

      if (isTimeTrapTooEarly()) return refuseAsBot(translations.timeTrapWarning, 'Time trap delta violation')

      setIsSubmitting(true)

      try {
        const response = await postSubmission(
          { baseUrl, apiKey, seedSlug },
          buildSubmissionData(schema, values),
          timeTrapToken
        )
        // The server consumed or rejected this token either way; the next submit needs a fresh one.
        if (timeTrapToken) void refreshTimeTrapToken()

        if (!response.ok) {
          const { message, fieldErrors, banner } = describeRejection(response.body, schema, translations.genericErrorMessage)
          setErrors((prev) => ({ ...prev, ...fieldErrors }))
          setTouched((prev) => ({ ...prev, ...allTouched(Object.keys(fieldErrors)) }))
          setServerError(banner)
          onError?.({ status: response.status, message, details: response.body })
          return false
        }

        setIsSuccess(true)
        clearFormDraft(seedSlug)
        onSuccess?.({ id: response.body?.data?.id, data: values })
        return true
      } catch (err) {
        const msg = err instanceof Error ? err.message : translations.genericErrorMessage
        setServerError(msg)
        onError?.({ status: 0, message: msg, details: err })
        return false
      } finally {
        setIsSubmitting(false)
      }
    },
    [
      validate,
      honeypotValue,
      isTimeTrapExpiring,
      isTimeTrapTooEarly,
      schema,
      translations,
      values,
      timeTrapToken,
      baseUrl,
      seedSlug,
      apiKey,
      onSuccess,
      onError,
      refreshTimeTrapToken,
    ]
  )

  const reset = useCallback(() => {
    setValues({ ...initialValues } as TValues)
    setErrors({})
    setTouched({})
    setServerError(null)
    setIsSuccess(false)
    setHoneypotValue('')
    clearFormDraft(seedSlug)
  }, [initialValues, seedSlug])

  const clearDraft = useCallback(() => {
    clearFormDraft(seedSlug)
    setIsDraftRestored(false)
  }, [seedSlug])

  return {
    seedSlug,
    schema,
    isLoadingSchema,
    values,
    errors,
    touched,
    isSubmitting,
    isSuccess,
    isDraftRestored,
    serverError,
    timeTrapReady: !!timeTrapToken,
    honeypotName: honeypotField,
    honeypotValue,
    translations,
    setFieldValue,
    setFieldTouched,
    setFieldError,
    setHoneypotValue,
    isFieldVisible,
    register,
    registerHoneypot,
    handleFileChange,
    handleSubmit,
    reset,
    clearDraft,
  }
}
