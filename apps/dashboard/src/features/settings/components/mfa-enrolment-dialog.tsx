// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { TOTP_DIGITS } from "@beechcms/core"
import { Copy, Loader as Loader2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { QrCode } from "@/components/ui/qr-code"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { TotpCodeInput } from "@/components/ui/totp-code-input"
import { useConfirmMfaEnrolment, useReauth } from "../hooks/use-settings"
import { securityProblem, securityProblemMessageKey } from "../lib/security-problems"
import type { MfaEnrolment, StrongReauthPayload } from "../types/settings.types"
import { ConfirmCredentialsForm } from "./confirm-credentials-dialog"
import { NESTED_DIALOG_CONTENT_CLASS, NESTED_DIALOG_OVERLAY_CLASS } from "./mfa-code-dialog"

export interface MfaEnrolmentDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly enrolment: MfaEnrolment
  /** Called once two-factor is active; the parent drops the enrolment. */
  readonly onActivated: () => void
}

/** Shows the one-time secret (QR, copyable key, `otpauth://` link) and activates two-factor with the first code. */
export function MfaEnrolmentDialog({ open, onOpenChange, enrolment, onActivated }: MfaEnrolmentDialogProps) {
  const { t } = useTranslation()
  const confirmEnrolment = useConfirmMfaEnrolment()
  const reauth = useReauth()
  const [code, setCode] = React.useState("")
  const [errorKey, setErrorKey] = React.useState<string | null>(null)
  const [reauthOpen, setReauthOpen] = React.useState(false)
  // Bumped to remount the code field, so it takes the focus back after a refusal.
  const [codeFieldKey, setCodeFieldKey] = React.useState(0)
  // The code sent by the refused confirm. The retry after the password view must not read the field, which is not mounted then.
  const submittedCode = React.useRef("")

  const complete = () => {
    toast.success(t("settings.security.twoFactor.enrol.success"))
    onActivated()
    onOpenChange(false)
  }

  const rejectCode = (error: unknown) => {
    setCode("")
    setCodeFieldKey((key) => key + 1)
    setErrorKey(securityProblemMessageKey(error))
  }

  const handleActivate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (code.length !== TOTP_DIGITS || confirmEnrolment.isPending) return
    setErrorKey(null)
    submittedCode.current = code
    try {
      await confirmEnrolment.mutateAsync(code)
      complete()
    } catch (error) {
      if (securityProblem(error) === "reauth-required") {
        setReauthOpen(true)
        return
      }
      rejectCode(error)
    }
  }

  // The confirm is retried exactly once, with the code the first refusal did not consume.
  const reauthenticateAndRetry = async (credentials: StrongReauthPayload) => {
    try {
      await reauth.mutateAsync(credentials)
      await confirmEnrolment.mutateAsync(submittedCode.current)
    } catch (error) {
      if (securityProblem(error) !== "invalid-credentials") rejectCode(error)
      throw error
    }
    complete()
  }

  const copySecret = () => {
    navigator.clipboard.writeText(enrolment.secret).then(
      () => toast.success(t("settings.security.twoFactor.enrol.copied")),
      () => toast.error(t("common.copyFailed")),
    )
  }

  return (
    <Dialog
      open={open}
      // Closing from the password view goes back to the setup; the secret is discarded only from the setup view.
      onOpenChange={(next) => (next || !reauthOpen ? onOpenChange(next) : setReauthOpen(false))}
    >
      <DialogContent className={NESTED_DIALOG_CONTENT_CLASS} overlayClassName={NESTED_DIALOG_OVERLAY_CLASS}>
        {reauthOpen ? (
          <ConfirmCredentialsForm
            title={t("settings.security.twoFactor.reauth.title")}
            description={t("settings.security.twoFactor.reauth.desc")}
            submitLabel={t("common.action.confirm")}
            codeExpected={false}
            onSubmit={reauthenticateAndRetry}
            onDone={() => setReauthOpen(false)}
            onCancel={() => setReauthOpen(false)}
          />
        ) : (
          <form noValidate onSubmit={handleActivate} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t("settings.security.twoFactor.enrol.title")}</DialogTitle>
              <DialogDescription>{t("settings.security.twoFactor.enrol.desc")}</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <div className="flex justify-center">
                <QrCode value={enrolment.otpauthUri} label={t("settings.security.twoFactor.enrol.qrLabel")} />
              </div>
              <Field>
                <FieldLabel htmlFor="mfa-secret">{t("settings.security.twoFactor.enrol.secretLabel")}</FieldLabel>
                <InputGroup>
                  <InputGroupInput id="mfa-secret" readOnly value={enrolment.secret} />
                  <InputGroupAddon align="inline-end">
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <InputGroupButton
                            size="icon-xs"
                            aria-label={t("settings.security.twoFactor.enrol.copy")}
                            onClick={copySecret}
                          >
                            <Copy aria-hidden />
                          </InputGroupButton>
                        </TooltipTrigger>
                        <TooltipContent>{t("settings.security.twoFactor.enrol.copy")}</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
              <a href={enrolment.otpauthUri} className="text-sm font-medium text-foreground underline">
                {t("settings.security.twoFactor.enrol.openApp")}
              </a>
              <Field className="items-center text-center">
                <FieldLabel htmlFor="mfa-code" className="justify-center">{t("settings.security.twoFactor.enrol.codeLabel")}</FieldLabel>
                <TotpCodeInput
                  key={codeFieldKey}
                  id="mfa-code"
                  value={code}
                  onChange={(value) => { setCode(value); setErrorKey(null) }}
                  invalid={!!errorKey}
                  autoFocus={codeFieldKey > 0}
                  containerClassName="mx-auto"
                  aria-describedby={errorKey ? "mfa-code-error" : undefined}
                />
                {errorKey && <FieldError id="mfa-code-error">{t(errorKey)}</FieldError>}
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t("common.action.cancel")}
              </Button>
              <Button type="submit" disabled={code.length !== TOTP_DIGITS || confirmEnrolment.isPending}>
                {confirmEnrolment.isPending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
                {t("settings.security.twoFactor.enrol.activate")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
