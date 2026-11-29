// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { TOTP_DIGITS } from "@beechcms/core"
import { Loader as Loader2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { PasswordInput } from "@/components/ui/password-input"
import { TotpCodeInput } from "@/components/ui/totp-code-input"
import { securityProblem, securityProblemMessageKey } from "../lib/security-problems"
import type { StrongReauthPayload } from "../types/settings.types"
import { NESTED_DIALOG_CONTENT_CLASS, NESTED_DIALOG_OVERLAY_CLASS } from "./mfa-code-dialog"

export interface ConfirmCredentialsFormProps {
  readonly title: string
  readonly description: string
  readonly submitLabel: string
  /** `destructive` for an irreversible action (turning two-factor off). */
  readonly submitVariant?: "default" | "destructive"
  /** Ask for the code up front: true when the user's two-factor status is `active`. */
  readonly codeExpected: boolean
  /** Sends the credentials. A rejection is shown inside the dialog; a resolution closes it. */
  readonly onSubmit: (credentials: StrongReauthPayload) => Promise<void>
  /** Called after `onSubmit` resolves. */
  readonly onDone: () => void
  readonly onCancel: () => void
}

export interface ConfirmCredentialsDialogProps extends Omit<ConfirmCredentialsFormProps, "onDone" | "onCancel"> {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

/**
 * The fields of the confirmation, for a parent that already owns a dialog. Its state lives only while it is mounted,
 * so a credential never survives leaving it.
 * Collects a strong re-authentication (password, plus the TOTP code when two-factor is active) and hands it to
 * `onSubmit`. It never decides what the action is: it only collects and maps the refusal.
 */
export function ConfirmCredentialsForm({
  title,
  description,
  submitLabel,
  submitVariant = "default",
  codeExpected,
  onSubmit,
  onDone,
  onCancel,
}: ConfirmCredentialsFormProps) {
  const { t } = useTranslation()
  const [password, setPassword] = React.useState("")
  const [code, setCode] = React.useState("")
  const [errorKey, setErrorKey] = React.useState<string | null>(null)
  const [codeRequested, setCodeRequested] = React.useState(false)
  const [pending, setPending] = React.useState(false)

  const showCode = codeExpected || codeRequested

  const canSubmit = !pending && password.length > 0 && (!showCode || code.length === TOTP_DIGITS)

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    setErrorKey(null)
    setPending(true)
    try {
      await onSubmit({ password, ...(showCode ? { code } : {}) })
      setPending(false)
      onDone()
    } catch (error) {
      setPending(false)
      const problem = securityProblem(error)
      if (problem === "mfa-code-required") setCodeRequested(true)
      if (problem === "invalid-credentials") setCode("")
      setErrorKey(securityProblemMessageKey(error))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="reauth-password">{t("settings.profile.currentPassword")}</FieldLabel>
          <PasswordInput
            id="reauth-password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={!!errorKey || undefined}
            aria-describedby={errorKey ? "reauth-error" : undefined}
          />
        </Field>
        {showCode && (
          <Field>
            <FieldLabel htmlFor="reauth-code">{t("settings.profile.mfaCode")}</FieldLabel>
            <TotpCodeInput
              id="reauth-code"
              value={code}
              onChange={setCode}
              invalid={!!errorKey}
              autoFocus={!codeExpected}
              aria-describedby={errorKey ? "reauth-error" : undefined}
            />
          </Field>
        )}
        {errorKey && <FieldError id="reauth-error">{t(errorKey)}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("common.action.cancel")}
        </Button>
        <Button type="submit" variant={submitVariant} disabled={!canSubmit}>
          {pending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Collects a strong re-authentication in a dialog of its own. */
export function ConfirmCredentialsDialog({ open, onOpenChange, ...form }: ConfirmCredentialsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={NESTED_DIALOG_CONTENT_CLASS} overlayClassName={NESTED_DIALOG_OVERLAY_CLASS}>
        <ConfirmCredentialsForm {...form} onDone={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}
