// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { rpc } from '@/lib/rpc'
import { useAuth } from '@/lib/auth-context'
import {
  buildSetupPayload,
  companyProblem,
  credentialsProblem,
  initialTimezone,
  readSetupToken,
  setupFailure,
  type SetupCompany,
  type SetupCredentials,
  type SetupEnvironment,
  type SetupTrack,
} from './setup-wizard'

type SetupStep = 1 | 2 | 3

/** When the caption moves from the account to the demo data, which takes longer to load. */
const DEMO_CAPTION_DELAY_MS = 1500

/** State and actions of the first-run wizard: 1 preferences, 2 credentials, 3 company or demo data. */
export function useSetupWizard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { recheckSetup } = useAuth()

  const [step, setStep] = useState<SetupStep>(1)
  const [environment, setEnvironment] = useState<SetupEnvironment | null>(null)
  const [track, setTrack] = useState<SetupTrack>('normal')

  const [language, setLanguage] = useState('en')
  const [timezone, setTimezone] = useState(initialTimezone)
  const [currency, setCurrency] = useState('EUR')

  const [credentials, setCredentials] = useState<SetupCredentials>(() => ({
    setupToken: readSetupToken(window.location.hash),
    name: '',
    surname: '',
    email: '',
    password: '',
    confirm: '',
  }))

  const [loadDemoData, setLoadDemoData] = useState(false)
  const [company, setCompany] = useState<SetupCompany>({ name: '', website: '', abbreviation: '' })

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [loadingCaption, setLoadingCaption] = useState('')

  // Take the token out of the address bar and history. A newer link pasted into this tab only
  // changes the fragment, so it arrives as `hashchange` without reloading the page.
  useEffect(() => {
    function consumeToken() {
      const setupToken = readSetupToken(window.location.hash)
      if (!setupToken) return
      setCredentials((current) => ({ ...current, setupToken }))
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    consumeToken()
    window.addEventListener('hashchange', consumeToken)
    return () => window.removeEventListener('hashchange', consumeToken)
  }, [])

  useEffect(() => {
    rpc.auth.setup.$get().then(async (response) => {
      const status = await response.json()
      // Once an admin exists the server withholds the environment; the root gate sends the user away.
      if (!('environment' in status)) return
      setEnvironment(status.environment)
      setTrack(status.environment.isDeveloper ? 'developer' : 'normal')
    })
  }, [])

  const tokenRequired = environment?.setupToken === 'required'

  function goTo(target: SetupStep) {
    setError(null)
    setStep(target)
  }

  function finishCredentials() {
    const problem = credentialsProblem(credentials, tokenRequired)
    if (problem) setError(t(problem))
    else goTo(3)
  }

  async function finish() {
    setError(null)
    const problem = track === 'normal' ? companyProblem(company) : null
    if (problem) {
      setError(t(problem))
      return
    }

    setSubmitting(true)
    setLoadingCaption(t('setup.loadingAccount'))
    if (loadDemoData) setTimeout(() => setLoadingCaption(t('setup.loadingDemo')), DEMO_CAPTION_DELAY_MS)

    const setupToken = credentials.setupToken.trim()
    try {
      await rpc.auth.setup.$post(
        { json: buildSetupPayload({ track, credentials, settings: { language, timezone, currency }, loadDemoData, company }) },
        setupToken ? { headers: { 'X-Setup-Token': setupToken } } : undefined,
      )
      // Stale needsSetup=true from the last poll would otherwise bounce us
      // straight back here via the RootLayout gate — refresh it first.
      await recheckSetup()
      void navigate('/login', { replace: true })
    } catch (failure) {
      setSubmitting(false)
      const reason = setupFailure(failure)
      if (reason.kind === 'token') {
        setStep(2)
        setError(t('setup.token.invalid'))
      } else {
        setError(reason.title ?? t('setup.errorFallback'))
      }
    }
  }

  return {
    step,
    goTo,
    finishCredentials,
    finish,
    environment,
    tokenRequired,
    setupLocked: environment?.setupToken === 'not-configured',
    track,
    toggleTrack: () => setTrack((current) => (current === 'developer' ? 'normal' : 'developer')),
    language,
    setLanguage,
    timezone,
    setTimezone,
    currency,
    setCurrency,
    credentials,
    updateCredentials: (patch: Partial<SetupCredentials>) => setCredentials((current) => ({ ...current, ...patch })),
    loadDemoData,
    setLoadDemoData,
    company,
    updateCompany: (patch: Partial<SetupCompany>) => setCompany((current) => ({ ...current, ...patch })),
    error,
    submitting,
    loadingCaption,
  }
}
