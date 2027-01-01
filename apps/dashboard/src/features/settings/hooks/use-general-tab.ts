import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { DEFAULT_TRASH_RETENTION_DAYS, MAX_RETENTION_DAYS, MIN_ACTIVITY_RETENTION_DAYS, isValidActivityRetentionDays, isValidRetentionDays } from '@beechcms/core'
import { useGeneralSettings, useUpdateGeneralSettings } from './use-settings'
import { isApiError } from '@/lib/http/api-error'

/** The fields the form can refuse, by name. */
export type GeneralTabField =
  | 'companyWebsite'
  | 'trashRetentionDays'
  | 'activityRetentionDays'
  | 'securityActivityRetentionDays'

export function useGeneralTabLogic() {
  const { t } = useTranslation()
  const { data: settings, isLoading } = useGeneralSettings()
  const updateSettings = useUpdateGeneralSettings()

  const [siteTitle, setSiteTitle] = useState('')
  const [defaultLanguage, setDefaultLanguage] = useState('en')
  const [timezone, setTimezone] = useState('Europe/Rome')
  const [currency, setCurrency] = useState('EUR')

  const [companyName, setCompanyName] = useState('')
  const [companyWebsite, setCompanyWebsite] = useState('')
  const [companyAbbreviation, setCompanyAbbreviation] = useState('')

  // A string, so the input can be empty while the user types.
  const [trashRetentionDays, setTrashRetentionDays] = useState(String(DEFAULT_TRASH_RETENTION_DAYS))

  const [activityRetentionDays, setActivityRetentionDays] = useState('0')
  const [securityActivityRetentionDays, setSecurityActivityRetentionDays] = useState('0')

  // What was refused and why, per field; and how many times a save has been refused, so the page can move the
  // focus to the first bad field every time, not only the first.
  const [errors, setErrors] = useState<Partial<Record<GeneralTabField, string>>>({})
  const [refusals, setRefusals] = useState(0)
  const clearError = (field: GeneralTabField) => setErrors((current) => ({ ...current, [field]: undefined }))

  useEffect(() => {
    if (settings) {
      setSiteTitle(settings.siteTitle ?? '')
      setDefaultLanguage(settings.defaultLanguage ?? 'en')
      setTimezone(settings.timezone ?? 'Europe/Rome')
      setCurrency(settings.currency ?? 'EUR')
      setCompanyName(settings.company?.name ?? '')
      setCompanyWebsite(settings.company?.website ?? '')
      setCompanyAbbreviation(settings.company?.abbreviation ?? '')
      setTrashRetentionDays(String(settings.trashRetentionDays ?? DEFAULT_TRASH_RETENTION_DAYS))
      setActivityRetentionDays(String(settings.activityRetentionDays ?? 0))
      setSecurityActivityRetentionDays(String(settings.securityActivityRetentionDays ?? 0))
    }
  }, [settings])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()

    const refused: Partial<Record<GeneralTabField, string>> = {}

    if (companyWebsite.trim()) {
      try {
        new URL(companyWebsite.trim())
      } catch {
        refused.companyWebsite = t('setup.companyWebsiteRequired')
      }
    }

    const trimmedRetention = trashRetentionDays.trim()
    const retention = Number(trimmedRetention)
    if (!trimmedRetention || !isValidRetentionDays(retention)) {
      refused.trashRetentionDays = t('settings.general.trashRetentionInvalid', { max: MAX_RETENTION_DAYS })
    }

    // An empty input is refused, not read as 0: the two mean different things to whoever cleared it.
    const activityDays = activityRetentionDays.trim() ? Number(activityRetentionDays) : NaN
    const securityDays = securityActivityRetentionDays.trim() ? Number(securityActivityRetentionDays) : NaN
    const activityRefusal = t('settings.general.activityRetentionInvalid', { min: MIN_ACTIVITY_RETENTION_DAYS, max: MAX_RETENTION_DAYS })
    if (!isValidActivityRetentionDays(activityDays)) refused.activityRetentionDays = activityRefusal
    if (!isValidActivityRetentionDays(securityDays)) refused.securityActivityRetentionDays = activityRefusal

    setErrors(refused)
    if (Object.keys(refused).length > 0) {
      setRefusals((count) => count + 1)
      return
    }

    try {
      await updateSettings.mutateAsync({
        siteTitle: siteTitle.trim() || null,
        defaultLanguage,
        timezone,
        currency,
        company: {
          name: companyName.trim() || null,
          website: companyWebsite.trim() || null,
          abbreviation: companyAbbreviation.trim() || null,
        },
        trashRetentionDays: retention,
        activityRetentionDays: activityDays,
        securityActivityRetentionDays: securityDays,
      })
      toast.success(t('settings.general.saved.success'))
    } catch (err) {
      const detail = (isApiError(err) ? err.data?.detail : undefined) ?? t('settings.general.saved.error')
      toast.error(detail)
    }
  }

  return {
    isLoading,
    isPending: updateSettings.isPending,
    errors,
    refusals,
    state: {
      siteTitle,
      defaultLanguage,
      timezone,
      currency,
      companyName,
      companyWebsite,
      companyAbbreviation,
      trashRetentionDays,
      activityRetentionDays,
      securityActivityRetentionDays,
    },
    actions: {
      setSiteTitle,
      setDefaultLanguage,
      setTimezone,
      setCurrency,
      setCompanyName,
      setCompanyWebsite: (value: string) => { setCompanyWebsite(value); clearError('companyWebsite') },
      setCompanyAbbreviation,
      setTrashRetentionDays: (value: string) => { setTrashRetentionDays(value); clearError('trashRetentionDays') },
      setActivityRetentionDays: (value: string) => { setActivityRetentionDays(value); clearError('activityRetentionDays') },
      setSecurityActivityRetentionDays: (value: string) => { setSecurityActivityRetentionDays(value); clearError('securityActivityRetentionDays') },
      handleSave,
    },
  }
}
