// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useEffect, useState } from 'react'
import type { FormSeedSchema } from '../types.js'
import { cacheSchema, fetchFormSchema, readCachedSchema, readCachedSchemaText } from '../core/form-schema.js'

interface UseFormSchemaOptions {
  seed: string | FormSeedSchema
  seedSlug: string
  baseUrl: string
  apiKey: string
  includeFields?: string[]
  excludeFields?: string[]
}

/** The form's schema: the one passed in, or the public one of a seed, shown from cache while it is loaded again. */
export function useFormSchema({ seed, seedSlug, baseUrl, apiKey, includeFields, excludeFields }: UseFormSchemaOptions): {
  schema: FormSeedSchema | null
  isLoadingSchema: boolean
} {
  const isSchemaRemote = typeof seed === 'string'

  const [loadedSchema, setLoadedSchema] = useState<FormSeedSchema | null>(() =>
    isSchemaRemote ? readCachedSchema(seedSlug) : null
  )
  const [isLoadingSchema, setIsLoadingSchema] = useState<boolean>(
    () => isSchemaRemote && !!baseUrl && !readCachedSchemaText(seedSlug)
  )

  // Keyed by content so an inline `excludeFields={[...]}` does not load the schema again on every render
  const includeFieldsKey = (includeFields ?? []).join('\n')
  const excludeFieldsKey = (excludeFields ?? []).join('\n')

  useEffect(() => {
    if (!isSchemaRemote) {
      setIsLoadingSchema(false)
      return
    }
    if (!baseUrl) return

    fetchFormSchema(
      { baseUrl, apiKey, seedSlug },
      {
        included: includeFieldsKey.split('\n').filter(Boolean),
        excluded: excludeFieldsKey.split('\n').filter(Boolean),
      }
    )
      .then((found) => {
        if (!found) return
        setLoadedSchema(found)
        cacheSchema(seedSlug, found)
      })
      .catch((err) => {
        console.error(`Failed to load schema for seed '${seedSlug}':`, err)
      })
      .finally(() => {
        setIsLoadingSchema(false)
      })
  }, [isSchemaRemote, seedSlug, baseUrl, apiKey, includeFieldsKey, excludeFieldsKey])

  // Read from the option, not copied to state: an object written inline is new on every render.
  return { schema: typeof seed === 'object' ? seed : loadedSchema, isLoadingSchema }
}
