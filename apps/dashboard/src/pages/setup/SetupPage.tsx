// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { Eye, EyeOff } from '@/components/icons'
import { TimezoneSelect } from '@/components/ui/timezone-select'
import { CurrencySelect } from '@/components/ui/currency-select'
import { LanguageSelect } from '@/components/ui/language-select'

import { PasswordStrengthIndicator } from '@/components/ui/password-strength-indicator'
import { nextEmptyCredential } from './setup-wizard'
import { useSetupWizard } from './use-setup-wizard'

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
  const wizard = useSetupWizard()
  const { step, environment, tokenRequired, setupLocked, track, credentials, company, error } = wizard
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  useEffect(() => {
    const html = document.documentElement
    const hadDark = html.classList.contains('dark')
    html.classList.remove('dark')
    return () => { if (hadDark) html.classList.add('dark') }
  }, [])

  useEffect(() => {
    i18n.changeLanguage('en')
  }, [])

  // Step 2: Enter jumps to the next empty field; when all are filled it advances.
  function handleCredentialsKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    const target = e.target
    if (!(target instanceof HTMLInputElement)) return
    e.preventDefault()
    const nextEmpty = nextEmptyCredential(credentials, tokenRequired, target.id)
    if (nextEmpty) document.getElementById(nextEmpty)?.focus()
    else wizard.finishCredentials()
  }

  if (wizard.submitting) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-6 py-12">
            <Progress className="w-full animate-pulse" value={undefined} />
            <p className="text-sm text-muted-foreground">{wizard.loadingCaption}</p>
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
                    onClick={wizard.toggleTrack}
                  >
                    {track === 'developer' ? t('setup.switchToNormal') : t('setup.switchToDeveloper')}
                  </button>
                </div>
              )}

               <div className="space-y-2">
                <Label htmlFor="setupLanguage">{t('setup.language.label')}</Label>
                <LanguageSelect
                  id="setupLanguage"
                  value={wizard.language}
                  onValueChange={(lng) => { wizard.setLanguage(lng); i18n.changeLanguage(lng) }}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="setupTimezone">{t('setup.timezone.label')}</Label>
                <TimezoneSelect id="setupTimezone" value={wizard.timezone} onValueChange={wizard.setTimezone} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="setupCurrency">{t('setup.currency.label')}</Label>
                <CurrencySelect id="setupCurrency" value={wizard.currency} onValueChange={wizard.setCurrency} />
              </div>

              {setupLocked && (
                <div role="alert" className="rounded-control bg-status-warning-soft p-3 space-y-1 text-status-warning-foreground">
                  <p className="text-sm font-medium">{t('setup.tokenNotConfigured.title')}</p>
                  <p className="text-xs">{t('setup.tokenNotConfigured.description')}</p>
                </div>
              )}

              <Button className="w-full" onClick={() => wizard.goTo(2)} disabled={setupLocked}>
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
                    value={credentials.setupToken}
                    onChange={(e) => wizard.updateCredentials({ setupToken: e.target.value })}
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
                    value={credentials.name}
                    onChange={(e) => wizard.updateCredentials({ name: e.target.value })}
                    autoComplete="given-name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="surname">{t('setup.surname.label')}</Label>
                  <Input
                    id="surname"
                    placeholder={t('setup.surname.placeholder')}
                    value={credentials.surname}
                    onChange={(e) => wizard.updateCredentials({ surname: e.target.value })}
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
                  value={credentials.email}
                  onChange={(e) => wizard.updateCredentials({ email: e.target.value })}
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
                    value={credentials.password}
                    onChange={(e) => wizard.updateCredentials({ password: e.target.value })}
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
                  password={credentials.password}
                  name={credentials.name}
                  surname={credentials.surname}
                  email={credentials.email}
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
                    value={credentials.confirm}
                    onChange={(e) => wizard.updateCredentials({ confirm: e.target.value })}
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
                <Button variant="outline" className="flex-1" onClick={() => wizard.goTo(1)}>
                  {t('common.action.back')}
                </Button>
                <Button className="flex-1" onClick={wizard.finishCredentials}>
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
                      checked={wizard.loadDemoData}
                      onCheckedChange={(v) => wizard.setLoadDemoData(v === true)}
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
                      value={company.name}
                      onChange={(e) => wizard.updateCompany({ name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="companyWebsite">{t('setup.companyWebsite.label')}</Label>
                    <Input
                      id="companyWebsite"
                      type="url"
                      placeholder={t('setup.companyWebsite.placeholder')}
                      value={company.website}
                      onChange={(e) => wizard.updateCompany({ website: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="companyAbbreviation">{t('setup.companyAbbreviation.label')}</Label>
                    <Input
                      id="companyAbbreviation"
                      placeholder={t('setup.companyAbbreviation.placeholder')}
                      value={company.abbreviation}
                      onChange={(e) => wizard.updateCompany({ abbreviation: e.target.value })}
                    />
                  </div>
                </>
              )}

              {error && <p className="text-sm text-status-danger-foreground">{error}</p>}

              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => wizard.goTo(2)}>
                  {t('common.action.back')}
                </Button>
                <Button
                  className="flex-1"
                  onClick={wizard.finish}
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
