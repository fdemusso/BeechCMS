// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import i18n from '@/lib/i18n'
import type { InferRequestType, InferResponseType } from 'hono/client'
import { rpc } from '@/lib/rpc'
import { isApiError, problemCode } from '@/lib/http/api-error'
import { useAuth } from '@/lib/auth-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { Eye, EyeOff } from '@/components/icons'
import { TimezoneSelect } from '@/components/ui/timezone-select'
import { TIMEZONES } from '@/components/ui/timezone-utils'
import { CurrencySelect } from '@/components/ui/currency-select'
import { LanguageSelect } from '@/components/ui/language-select'

import { PasswordStrengthIndicator } from '@/components/ui/password-strength-indicator'

type SetupPayload = InferRequestType<typeof rpc.auth.setup.$post>['json']
type SetupEnvironment = Extract<InferResponseType<typeof rpc.auth.setup.$get>, { environment: unknown }>['environment']

/** The setup token travels in the URL fragment (`#token=…`), which the browser never sends to a server. */
function readSetupTokenFromUrl(): string {
  return new URLSearchParams(window.location.hash.slice(1)).get('token') ?? ''
}

function StepIndicator({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center justify-center gap-3 mb-6">
      {Array.from({ length: total }, (_, i) => {
        const step = i + 1
        const active = step === current
        const done = step < current

        let base = ''
        if (active) {
          base = 'bg-primary text-primary-foreground font-medium ring-2 ring-primary ring-offset-2'
        } else if (done) {
          base = 'bg-primary/80 text-primary-foreground'
        } else {
          base = 'bg-muted text-muted-foreground'
        }

        return (
          <div key={step} className="flex items-center gap-3">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-all duration-(--duration-enter) ${base}`}
            >
              {step}
            </div>
            {step < total && (
              <div className={`h-px w-8 transition-all duration-(--duration-enter) ${done ? 'bg-primary/80' : 'bg-muted'}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

export function SetupPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { recheckSetup } = useAuth()

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [environment, setEnvironment] = useState<SetupEnvironment | null>(null)
  const [track, setTrack] = useState<'developer' | 'normal'>('normal')

  // Step 1
  const [language, setLanguage] = useState('en')
  const [timezone, setTimezone] = useState(() => {
    try {
      const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (TIMEZONES.includes(localTz)) {
        return localTz
      }
    } catch {
      // ignore
    }
    return 'Europe/Rome'
  })
  const [currency, setCurrency] = useState('EUR')

  // Step 2
  const [setupToken, setSetupToken] = useState(readSetupTokenFromUrl)
  const [name, setName] = useState('')
  const [surname, setSurname] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  // Step 3
  const [loadDemoData, setLoadDemoData] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const [companyWebsite, setCompanyWebsite] = useState('')
  const [companyAbbreviation, setCompanyAbbreviation] = useState('')

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [loadingCaption, setLoadingCaption] = useState('')

  useEffect(() => {
    const html = document.documentElement
    const hadDark = html.classList.contains('dark')
    html.classList.remove('dark')
    return () => { if (hadDark) html.classList.add('dark') }
  }, [])

  useEffect(() => {
    i18n.changeLanguage('en')
  }, [])

  // Take the token out of the address bar and history. A newer link pasted into this tab only
  // changes the fragment, so it arrives as `hashchange` without reloading the page.
  useEffect(() => {
    function consumeToken() {
      const token = readSetupTokenFromUrl()
      if (!token) return
      setSetupToken(token)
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
  const setupLocked = environment?.setupToken === 'not-configured'

  function goNext() {
    setError(null)
    if (step === 2) {
      if (tokenRequired && !setupToken.trim()) {
        setError(t('setup.token.required'))
        return
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError(t('setup.emailInvalid'))
        return
      }
      if (password.length < 8) {
        setError(t('setup.passwordTooShort'))
        return
      }
      if (password !== confirm) {
        setError(t('setup.passwordMismatch'))
        return
      }
    }
    setStep((s) => (s < 3 ? ((s + 1) as 1 | 2 | 3) : s))
  }

  // Step 2: Enter jumps to the next empty field; when all are filled it advances.
  function handleCredentialsKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const target = e.target
    if (!(target instanceof HTMLInputElement)) return
    e.preventDefault()
    const fields = [
      ...(tokenRequired ? [{ id: 'setupToken', value: setupToken }] : []),
      { id: 'name', value: name },
      { id: 'surname', value: surname },
      { id: 'email', value: email },
      { id: 'password', value: password },
      { id: 'confirm', value: confirm },
    ]
    const current = fields.findIndex((f) => f.id === target.id)
    const ordered = [...fields.slice(current + 1), ...fields.slice(0, current + 1)]
    const nextEmpty = ordered.find((f) => !f.value.trim())
    if (nextEmpty) {
      document.getElementById(nextEmpty.id)?.focus()
      return
    }
    goNext()
  }

  async function handleFinish() {
    setError(null)
    if (track === 'normal') {
      if (!companyName.trim()) {
        setError(t('setup.companyNameRequired'))
        return
      }
      if (!companyWebsite.trim()) {
        setError(t('setup.companyWebsiteRequired'))
        return
      }
      try {
        new URL(companyWebsite.trim())
      } catch {
        setError(t('setup.companyWebsiteRequired'))
        return
      }
    }

    setSubmitting(true)
    setLoadingCaption(t('setup.loadingAccount'))

    if (loadDemoData) {
      setTimeout(() => setLoadingCaption(t('setup.loadingDemo')), 1500)
    }

    try {
      const account = {
        name: name.trim(),
        surname: surname.trim(),
        email: email.trim().toLowerCase(),
        password,
        settings: { language, timezone, currency },
      }
      const payload: SetupPayload = track === 'developer'
        ? { ...account, track, loadDemoData }
        : {
            ...account,
            track,
            company: {
              name: companyName.trim(),
              website: companyWebsite.trim(),
              abbreviation: companyAbbreviation.trim() || undefined,
            },
          }

      await rpc.auth.setup.$post(
        { json: payload },
        setupToken.trim() ? { headers: { 'X-Setup-Token': setupToken.trim() } } : undefined,
      )
      // Stale needsSetup=true from the last poll would otherwise bounce us
      // straight back here via the RootLayout gate — refresh it first.
      await recheckSetup()
      void navigate('/login', { replace: true })
    } catch (err: unknown) {
      setSubmitting(false)
      if (problemCode(err) === 'setup-token-invalid') {
        setStep(2)
        setError(t('setup.token.invalid'))
      } else if (isApiError(err) && err.data?.title) {
        setError(err.data.title)
      } else {
        setError(t('setup.errorFallback'))
      }
    }
  }

  if (submitting) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-6 py-12">
            <Progress className="w-full animate-pulse" value={undefined} />
            <p className="text-sm text-muted-foreground">{loadingCaption}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh w-full items-center justify-center bg-background p-4">
      <Card className="w-full max-w-lg">
        <CardHeader className="space-y-1">
          <CardTitle className="text-5xl font-bold">{t('setup.title')}</CardTitle>
          <CardDescription>{t('setup.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <StepIndicator current={step} total={3} />

          {step === 1 && (
            <div className="space-y-4">
              <p className="text-sm font-medium text-foreground">{t('setup.step1.title')}</p>

              {environment?.isDeveloper && (
                <div className="rounded-control border border-border bg-muted p-3 space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    {t('setup.devAlert.title')}
                  </p>
                  <p className="text-xs text-muted-foreground">{t('setup.devAlertDesc')}</p>
                  <button
                    type="button"
                    className="text-xs underline text-foreground hover:opacity-80"
                    onClick={() => setTrack((t) => (t === 'developer' ? 'normal' : 'developer'))}
                  >
                    {track === 'developer' ? t('setup.switchToNormal') : t('setup.switchToDeveloper')}
                  </button>
                </div>
              )}

               <div className="space-y-2">
                <Label htmlFor="setupLanguage">{t('setup.language.label')}</Label>
                <LanguageSelect
                  id="setupLanguage"
                  value={language}
                  onValueChange={(lng) => { setLanguage(lng); i18n.changeLanguage(lng) }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="setupTimezone">{t('setup.timezone.label')}</Label>
                <TimezoneSelect id="setupTimezone" value={timezone} onValueChange={setTimezone} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="setupCurrency">{t('setup.currency.label')}</Label>
                <CurrencySelect id="setupCurrency" value={currency} onValueChange={setCurrency} />
              </div>

              {setupLocked && (
                <div role="alert" className="rounded-control bg-status-warning-soft p-3 space-y-1 text-status-warning-foreground">
                  <p className="text-sm font-medium">{t('setup.tokenNotConfigured.title')}</p>
                  <p className="text-xs">{t('setup.tokenNotConfigured.description')}</p>
                </div>
              )}

              <Button className="w-full" onClick={goNext} disabled={setupLocked}>
                {t('setup.buttonNext')}
              </Button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4" onKeyDown={handleCredentialsKeyDown}>
              <p className="text-sm font-medium text-foreground">{t('setup.step2.title')}</p>

              {tokenRequired && (
                <div className="space-y-2">
                  <Label htmlFor="setupToken">{t('setup.token.label')}</Label>
                  <PasswordInput
                    id="setupToken"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    autoComplete="off"
                    aria-describedby="setupTokenHint"
                  />
                  <p id="setupTokenHint" className="text-xs text-muted-foreground">{t('setup.token.hint')}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="name">{t('setup.name.label')}</Label>
                  <Input
                    id="name"
                    placeholder={t('setup.name.placeholder')}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="given-name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="surname">{t('setup.surname.label')}</Label>
                  <Input
                    id="surname"
                    placeholder={t('setup.surname.placeholder')}
                    value={surname}
                    onChange={(e) => setSurname(e.target.value)}
                    autoComplete="family-name"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">{t('setup.email.label')}</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder={t('setup.email.placeholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">{t('setup.password.label')}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder={t('setup.password.placeholder')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                    aria-label={showPassword ? t('setup.hidePassword') : t('setup.showPassword')}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <PasswordStrengthIndicator
                  password={password}
                  name={name}
                  surname={surname}
                  email={email}
                  translationPrefix="setup"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirm">{t('setup.confirm.label')}</Label>
                <div className="relative">
                  <Input
                    id="confirm"
                    type={showConfirm ? 'text' : 'password'}
                    placeholder={t('setup.confirm.placeholder')}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                    aria-label={showConfirm ? t('setup.hidePassword') : t('setup.showPassword')}
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && <p className="text-sm text-status-danger-foreground">{error}</p>}

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => { setError(null); setStep(1) }}>
                  {t('common.action.back')}
                </Button>
                <Button className="flex-1" onClick={goNext}>
                  {t('setup.buttonNext')}
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="text-sm font-medium text-foreground">{t('setup.step3.title')}</p>

              {track === 'developer' ? (
                <>
                  <div className="rounded-control border p-3 space-y-2">
                    <p className="text-xs font-medium uppercase text-muted-foreground tracking-wide">
                      {t('setup.services.title')}
                    </p>
                    {environment && (
                      <>
                        <ServiceRow
                          label={t('setup.serviceMail')}
                          active={environment.services.mail}
                          activeLabel={t('setup.serviceActive')}
                          inactiveLabel={t('setup.serviceInactive')}
                        />
                        <ServiceRow
                          label={t('setup.serviceQstash')}
                          active={environment.services.qstash}
                          activeLabel={t('setup.serviceActive')}
                          inactiveLabel={t('setup.serviceInactive')}
                        />
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="loadDemo"
                      checked={loadDemoData}
                      onCheckedChange={(v) => setLoadDemoData(v === true)}
                    />
                    <Label htmlFor="loadDemo" className="cursor-pointer">
                      {t('setup.loadDemo.label')}
                    </Label>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="companyName">{t('setup.companyName.label')}</Label>
                    <Input
                      id="companyName"
                      placeholder={t('setup.companyName.placeholder')}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="companyWebsite">{t('setup.companyWebsite.label')}</Label>
                    <Input
                      id="companyWebsite"
                      type="url"
                      placeholder={t('setup.companyWebsite.placeholder')}
                      value={companyWebsite}
                      onChange={(e) => setCompanyWebsite(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="companyAbbreviation">{t('setup.companyAbbreviation.label')}</Label>
                    <Input
                      id="companyAbbreviation"
                      placeholder={t('setup.companyAbbreviation.placeholder')}
                      value={companyAbbreviation}
                      onChange={(e) => setCompanyAbbreviation(e.target.value)}
                    />
                  </div>
                </>
              )}

              {error && <p className="text-sm text-status-danger-foreground">{error}</p>}

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => { setError(null); setStep(2) }}>
                  {t('common.action.back')}
                </Button>
                <Button
                  className="flex-1"
                  onClick={handleFinish}
                >
                  {t('setup.buttonFinish')}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function ServiceRow({
  label,
  active,
  activeLabel,
  inactiveLabel,
}: {
  label: string
  active: boolean
  activeLabel: string
  inactiveLabel: string
}) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span>{label}</span>
      <span
        className={`text-xs font-medium px-2 py-0.5 rounded-full ${active ? 'bg-status-live-soft text-status-live-foreground' : 'bg-muted text-muted-foreground'}`}
      >
        {active ? activeLabel : inactiveLabel}
      </span>
    </div>
  )
}
