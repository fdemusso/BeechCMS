// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  FormBranchSchema,
  FormDataClassification,
  FormSeedSchema,
  UseBeechFormOptions,
  UseBeechFormReturn,
} from '../types.js'
import { DEFAULT_HONEYPOT_NAME } from '../core/honeypot.js'
import { fetchTimeTrapToken } from '../core/time-trap.js'
import { clearFormDraft, loadFormDraft, purgeStaleFormDrafts, saveFormDraft } from '../core/draft-storage.js'
import { evaluateCondition } from '../core/conditional-logic.js'
import { fileToAttachment } from '../core/file-uploader.js'
import { getTranslations } from '../i18n/translations.js'

/** Server window of a time-trap token (public-add.ts): usable from 1.5 s to 3600 s after it was issued. */
const TIME_TRAP_MIN_DELAY_MS = 1_500
const TIME_TRAP_MAX_AGE_MS = 3_600_000
/** A token this close to expiry is replaced before submit, so it cannot lapse in flight. */
const TIME_TRAP_EXPIRY_MARGIN_MS = 60_000

const SYSTEM_CLOCK = { now: () => Date.now() }

/** Normalizes a form value to the `string[]` a `tags` branch is written as. */
function toTagsArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (value === undefined || value === null || value === '') return []
  return [value]
}

/**
 * Splits a Problem Details `errors[]` (core ValidationDetail: `{ field, message }`) into messages for
 * fields the form renders and messages for anything else.
 */
function splitServerErrors(
  errors: unknown,
  schema: FormSeedSchema | null
): { fieldErrors: Record<string, string>; unmatched: string[] } {
  const fieldErrors: Record<string, string> = {}
  const unmatched: string[] = []
  if (!Array.isArray(errors)) return { fieldErrors, unmatched }
  const aliases = new Set(schema?.branches.map((b) => b.alias))
  for (const entry of errors) {
    if (!entry || typeof entry !== 'object') continue
    const { field, message } = entry as { field?: unknown; message?: unknown }
    if (typeof message !== 'string' || !message) continue
    if (typeof field === 'string' && aliases.has(field) && !Object.hasOwn(fieldErrors, field)) fieldErrors[field] = message
    else if (typeof field !== 'string' || !aliases.has(field)) unmatched.push(message)
  }
  return { fieldErrors, unmatched }
}

const CLASSIFICATIONS: readonly string[] = ['public', 'internal', 'restricted', 'confidential']

/** Reads the canonical tier the public schema reports under `policies.classification`. */
function toClassification(policies: unknown): FormDataClassification | undefined {
  const raw = (policies as { classification?: unknown } | null | undefined)?.classification
  return typeof raw === 'string' && CLASSIFICATIONS.includes(raw) ? (raw as FormDataClassification) : undefined
}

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

  const [loadedSchema, setLoadedSchema] = useState<FormSeedSchema | null>(() => {
    if (typeof seed === 'object') return null
    try {
      if (typeof window !== 'undefined') {
        const raw = window.sessionStorage?.getItem(`beech_schema_${seedSlug}`) || window.localStorage?.getItem(`beech_schema_${seedSlug}`)
        if (raw) return JSON.parse(raw)
      }
    } catch {}
    return null
  })

  // Read from the option, not copied to state: an object written inline is new on every render.
  const schema = typeof seed === 'object' ? seed : loadedSchema

  const [isLoadingSchema, setIsLoadingSchema] = useState<boolean>(() => {
    if (typeof seed === 'object') return false
    try {
      if (typeof window !== 'undefined') {
        const cached = window.sessionStorage?.getItem(`beech_schema_${seedSlug}`) || window.localStorage?.getItem(`beech_schema_${seedSlug}`)
        if (cached) return false
      }
    } catch {}
    return typeof seed === 'string' && !!baseUrl
  })

  const translations = useMemo(() => getTranslations(locale, customTranslations), [locale, customTranslations])

  // Keyed by content so an inline `excludeFields={[...]}` does not load the schema again on every render
  const includeFieldsKey = (includeFields ?? []).join('\n')
  const excludeFieldsKey = (excludeFields ?? []).join('\n')
  const isSchemaRemote = typeof seed === 'string'

  // Fetch scoped schema dynamically with SWR background revalidation
  useEffect(() => {
    if (!isSchemaRemote) {
      setIsLoadingSchema(false)
      return
    }

    if (baseUrl) {
      const included = includeFieldsKey.split('\n').filter(Boolean)
      const excluded = excludeFieldsKey.split('\n').filter(Boolean)
      const cleanBase = baseUrl.replace(/\/+$/, '')
      const headers: Record<string, string> = {}
      if (apiKey) headers['X-API-Key'] = apiKey

      fetch(`${cleanBase}/api/v1/public/${encodeURIComponent(seedSlug)}/schema`, { headers })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.json() as Promise<{ slug: string; label?: string; branches?: Array<Record<string, unknown>> }>
        })
        .then((found) => {
          if (found && Array.isArray(found.branches)) {
            const rawBranches = found.branches.filter((b) => {
              const alias = String(b.alias || '')
              if (included.length > 0 && !included.includes(alias)) return false
              if (excluded.includes(alias)) return false
              return true
            })

            const adaptedBranches: FormBranchSchema[] = rawBranches.map((b) => {
              const alias = String(b.alias || '')
              const typeStr = String(b.type || '')
              const label = typeof b.label === 'string' ? b.label : alias
              const optionsList = Array.isArray(b.options)
                ? (b.options as Array<{ label: string; value: string | number } | string>).map((opt) =>
                    typeof opt === 'string' ? { label: opt, value: opt } : opt
                  )
                : undefined
              const formType =
                typeStr === 'email' || alias === 'email'
                  ? 'email'
                  : typeStr === 'file'
                  ? 'file'
                  : typeStr === 'number'
                  ? 'number'
                  : typeStr === 'boolean'
                  ? 'boolean'
                  : typeStr === 'date'
                  ? 'date'
                  : optionsList && optionsList.length > 0
                  ? 'select'
                  : typeStr === 'richtext' || (typeStr === 'text' && (alias === 'message' || alias === 'description'))
                  ? 'text'
                  : 'string'

              return {
                alias,
                type: formType,
                label,
                classification: toClassification(b.policies),
                required: Boolean(b.requiredOnCreate ?? b.required),
                placeholder: typeof b.placeholder === 'string' ? b.placeholder : undefined,
                options: optionsList,
                arrayValue: typeStr === 'tags',
                defaultValue: b.default,
                helpText: typeof b.helpText === 'string' ? b.helpText : undefined,
                accept: typeof b.accept === 'string' ? b.accept : undefined,
              }
            })

            const resolved: FormSeedSchema = {
              slug: found.slug,
              label: found.label,
              branches: adaptedBranches,
            }

            setLoadedSchema(resolved)
            try {
              if (typeof window !== 'undefined') {
                window.sessionStorage?.setItem(`beech_schema_${seedSlug}`, JSON.stringify(resolved))
              }
            } catch {}
          }
        })
        .catch((err) => {
          console.error(`Failed to load schema for seed '${seedSlug}':`, err)
        })
        .finally(() => {
          setIsLoadingSchema(false)
        })
    }
  }, [isSchemaRemote, seedSlug, baseUrl, apiKey, includeFieldsKey, excludeFieldsKey])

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
  const [attachments, setAttachments] = useState<Record<string, { filename: string; mimeType: string; data: string }>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [isDraftRestored, setIsDraftRestored] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  // Anti-Bot: Honeypot State
  const [honeypotValue, setHoneypotValue] = useState('')

  // Anti-Bot: Time Trap State
  const [timeTrapToken, setTimeTrapToken] = useState<string | null>(null)
  // A ref, so an inline `clock` object does not re-run the token effect on every render.
  const clockRef = useRef(clock)
  useEffect(() => {
    clockRef.current = clock
  }, [clock])
  // When the current token was received, on `clock`: the 1.5 s and 1 h checks count from here.
  const tokenIssuedAtRef = useRef<number>(clock.now())

  // Tokens are single use: one is fetched on mount and again after every submit the server answered.
  const refreshTimeTrapToken = useCallback(async () => {
    if (disableAntiBot || !baseUrl) return
    const res = await fetchTimeTrapToken(baseUrl)
    if (res) {
      setTimeTrapToken(res.token)
      tokenIssuedAtRef.current = clockRef.current.now()
    }
  }, [disableAntiBot, baseUrl])

  // Initial mount: load draft indicator & fetch time-trap token
  useEffect(() => {
    tokenIssuedAtRef.current = clockRef.current.now()
    if (!disableDraft) {
      purgeStaleFormDrafts()
      const saved = loadFormDraft<TValues>(seedSlug)
      if (saved && Object.keys(saved).length > 0) {
        setIsDraftRestored(true)
      }
    }

    void refreshTimeTrapToken()
  }, [seedSlug, disableDraft, refreshTimeTrapToken])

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
    (field: string): boolean => {
      if (!schema) return true
      const branch = schema.branches.find((b) => b.alias === field)
      if (!branch || !branch.dependsOn) return true
      return evaluateCondition(branch.dependsOn, values)
    },
    [schema, values]
  )

  const register = useCallback(
    (field: string) => {
      const fieldError = errors[field]
      const isFieldTouched = touched[field]
      const branch = schema?.branches.find((b) => b.alias === field)
      const isRequired = branch?.required ?? false

      const rawVal = values[field]
      let formValue: string | number | readonly string[] | undefined
      if (typeof rawVal === 'string' || typeof rawVal === 'number' || Array.isArray(rawVal)) {
        formValue = rawVal
      } else if (rawVal === undefined || rawVal === null) {
        formValue = ''
      } else {
        formValue = String(rawVal)
      }

      return {
        name: field,
        value: formValue,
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

  const handleFileChange = useCallback(
    async (field: string, file: File | null) => {
      if (!file) {
        setFieldValue(field, null)
        setAttachments((prev) => {
          const next = { ...prev }
          delete next[field]
          return next
        })
        return
      }

      const branch = schema?.branches.find((b) => b.alias === field)
      if (branch?.maxSizeMb && file.size > branch.maxSizeMb * 1024 * 1024) {
        setFieldError(field, translations.fileTooLarge(branch.maxSizeMb))
        return
      }

      const { attachment, error } = await fileToAttachment(file)
      if (error) {
        setFieldError(field, translations.invalidFileType)
        return
      }

      setAttachments((prev) => ({ ...prev, [field]: attachment }))
      setFieldValue(field, file.name)
    },
    [schema, translations, setFieldValue, setFieldError]
  )

  const validate = useCallback((): boolean => {
    const nextErrors: Record<string, string | undefined> = {}
    if (schema) {
      for (const branch of schema.branches) {
        if (!isFieldVisible(branch.alias)) continue
        const val = values[branch.alias]
        if (branch.required) {
          if (val === undefined || val === null || val === '' || (Array.isArray(val) && val.length === 0)) {
            nextErrors[branch.alias] = translations.requiredField
          }
        }
        if (branch.type === 'email' && typeof val === 'string' && val.trim() !== '') {
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
          if (!emailRegex.test(val)) {
            nextErrors[branch.alias] = translations.invalidEmail
          }
        }
        if (branch.type === 'number' && val !== undefined && val !== null && val !== '') {
          if (isNaN(Number(val))) {
            nextErrors[branch.alias] = translations.invalidNumber
          }
        }
      }
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }, [schema, isFieldVisible, values, translations])

  const handleSubmit = useCallback(
    async (e?: React.FormEvent<HTMLFormElement>): Promise<boolean> => {
      if (e) e.preventDefault()
      setServerError(null)

      if (!validate()) {
        if (schema) {
          const allTouched: Record<string, boolean> = {}
          for (const b of schema.branches) {
            allTouched[b.alias] = true
          }
          setTouched((prev) => ({ ...prev, ...allTouched }))
        }
        return false
      }

      // Check Honeypot Trap
      if (honeypotValue.trim() !== '') {
        setServerError(translations.genericErrorMessage)
        onError?.({ status: 422, message: 'Bot submission rejected' })
        return false
      }

      // A token near the end of its 1 h window would be refused by the server: replace it first.
      if (!disableAntiBot && clockRef.current.now() - tokenIssuedAtRef.current > TIME_TRAP_MAX_AGE_MS - TIME_TRAP_EXPIRY_MARGIN_MS) {
        await refreshTimeTrapToken()
      }

      // Check Time Trap Delta on client (< 1.5s)
      if (!disableAntiBot && clockRef.current.now() - tokenIssuedAtRef.current < TIME_TRAP_MIN_DELAY_MS) {
        setServerError(translations.timeTrapWarning)
        onError?.({ status: 422, message: 'Time trap delta violation' })
        return false
      }

      setIsSubmitting(true)

      try {
        // Construct sanitized public payload: filter out hidden conditional fields
        const payloadData: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(values)) {
          if (isFieldVisible(k)) {
            const isArrayBranch = schema?.branches.find((b) => b.alias === k)?.arrayValue === true
            payloadData[k] = isArrayBranch ? toTagsArray(v) : v
          }
        }

        const requestBody: Record<string, unknown> = {
          data: payloadData,
        }

        if (timeTrapToken) {
          requestBody._timeTrapToken = timeTrapToken
        }

        const attachmentList = Object.values(attachments)
        if (attachmentList.length > 0) {
          requestBody.attachments = attachmentList
        }

        const cleanBase = baseUrl.replace(/\/+$/, '')
        const endpoint = `${cleanBase}/api/v1/public/${encodeURIComponent(seedSlug)}/add`

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { 'X-API-Key': apiKey } : {}),
            ...(timeTrapToken ? { 'x-time-trap': timeTrapToken } : {}),
          },
          body: JSON.stringify(requestBody),
        })

        const json = await response.json().catch(() => null)
        // The server consumed or rejected this token either way; the next submit needs a fresh one.
        if (timeTrapToken) void refreshTimeTrapToken()

        if (!response.ok) {
          const detail = json?.detail || json?.title || translations.genericErrorMessage
          const { fieldErrors, unmatched } = splitServerErrors(json?.errors, schema)
          if (Object.keys(fieldErrors).length > 0) {
            setErrors((prev) => ({ ...prev, ...fieldErrors }))
            setTouched((prev) => ({ ...prev, ...Object.fromEntries(Object.keys(fieldErrors).map((field) => [field, true])) }))
          }
          // The banner keeps what no field can show: unmatched entries, or the whole problem when there are none.
          const banner = unmatched.length > 0 ? unmatched.join(' ') : Object.keys(fieldErrors).length > 0 ? null : detail
          setServerError(banner)
          onError?.({ status: response.status, message: detail, details: json })
          return false
        }

        setIsSuccess(true)
        clearFormDraft(seedSlug)
        onSuccess?.({ id: json?.data?.id, data: values })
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
      schema,
      honeypotValue,
      translations,
      disableAntiBot,
      values,
      isFieldVisible,
      timeTrapToken,
      attachments,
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
    setAttachments({})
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
