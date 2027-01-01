// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader as Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { useConfirmEmail } from '../hooks/use-confirm-email'

interface ConfirmEmailCardProps {
  readonly title: string
  readonly description: string
  readonly children?: ReactNode
  readonly action: ReactNode
}

function ConfirmEmailCard({ title, description, children, action }: ConfirmEmailCardProps) {
  return (
    <main className="flex min-h-svh w-full items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1>{title}</h1>
          </CardTitle>
          <CardDescription className="break-words">{description}</CardDescription>
        </CardHeader>
        {children && <CardContent>{children}</CardContent>}
        <CardFooter>{action}</CardFooter>
      </Card>
    </main>
  )
}

/** Where the link of a change of email lands, once signed in. */
export function ConfirmEmailPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const { state, confirm, isConfirming } = useConfirmEmail(searchParams.get('token'))

  const backToDashboard = (
    <Button asChild>
      <Link to="/" replace>{t('oauth.consent.backToDashboard')}</Link>
    </Button>
  )

  if (state.step === 'invalid') {
    return (
      <ConfirmEmailCard
        title={t('settings.emailChange.confirm.invalidTitle')}
        description={t('settings.emailChange.confirm.invalidDesc')}
        action={backToDashboard}
      />
    )
  }

  if (state.step === 'done') {
    return (
      <ConfirmEmailCard
        title={t('settings.emailChange.confirm.doneTitle')}
        description={t('settings.emailChange.confirm.doneDesc', { email: state.email })}
        action={backToDashboard}
      />
    )
  }

  return (
    <ConfirmEmailCard
      title={t('settings.emailChange.confirm.title')}
      description={t('settings.emailChange.confirm.desc')}
      action={
        <Button type="button" disabled={isConfirming} onClick={confirm}>
          {isConfirming && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
          {t('settings.emailChange.confirm.submit')}
        </Button>
      }
    >
      {state.errorKey && <FieldError>{t(state.errorKey)}</FieldError>}
    </ConfirmEmailCard>
  )
}
