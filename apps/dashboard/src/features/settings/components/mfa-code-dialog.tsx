// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { TOTP_DIGITS } from "@beechcms/core"
import { Loader as Loader2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { TotpCodeInput } from "@/components/ui/totp-code-input"
import { securityProblemMessageKey } from "../lib/security-problems"

/**
 * A popup opened from inside the Settings dialog (itself a modal at z-50). Its backdrop and its box get their own
 * layers, the box above the backdrop, so the blur can never end up over the box.
 */
export const NESTED_DIALOG_OVERLAY_CLASS = "z-[60]"
export const NESTED_DIALOG_CONTENT_CLASS = "z-[61]"

export interface MfaCodeDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly description: string
  readonly submitLabel: string
  /** Sends the code. A rejection is shown inside the dialog; a resolution closes it. */
  readonly onSubmit: (code: string) => Promise<void>
}

/** Asks for the current two-factor code and nothing else, for an action whose other fields are already filled in. */
export function MfaCodeDialog({ open, onOpenChange, title, description, submitLabel, onSubmit }: MfaCodeDialogProps) {
  const { t } = useTranslation()
  // Dismissing mid-flight would unmount the form and swallow a refusal that arrives afterwards.
  const [pending, setPending] = React.useState(false)
  const handleOpenChange = (next: boolean) => {
    if (!next && pending) return
    onOpenChange(next)
  }
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={NESTED_DIALOG_CONTENT_CLASS} overlayClassName={NESTED_DIALOG_OVERLAY_CLASS}>
        {/* Mounted only while open, so a typed code never survives a close. */}
        <MfaCodeForm
          title={title}
          description={description}
          submitLabel={submitLabel}
          cancelLabel={t("common.action.cancel")}
          onSubmit={onSubmit}
          pending={pending}
          onPendingChange={setPending}
          onDone={() => onOpenChange(false)}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

interface MfaCodeFormProps extends Omit<MfaCodeDialogProps, "open" | "onOpenChange"> {
  readonly cancelLabel: string
  readonly pending: boolean
  readonly onPendingChange: (pending: boolean) => void
  readonly onDone: () => void
  readonly onCancel: () => void
}

function MfaCodeForm({ title, description, submitLabel, cancelLabel, onSubmit, pending, onPendingChange, onDone, onCancel }: MfaCodeFormProps) {
  const { t } = useTranslation()
  const [code, setCode] = React.useState("")
  const [errorKey, setErrorKey] = React.useState<string | null>(null)
  // Bumped to remount the code field, so it takes the focus back after a refusal.
  const [fieldKey, setFieldKey] = React.useState(0)

  const canSubmit = !pending && code.length === TOTP_DIGITS

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    setErrorKey(null)
    onPendingChange(true)
    try {
      await onSubmit(code)
      onPendingChange(false)
      onDone()
    } catch (error) {
      onPendingChange(false)
      setCode("")
      setFieldKey((key) => key + 1)
      setErrorKey(securityProblemMessageKey(error))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <Field className="items-center text-center">
        <FieldLabel htmlFor="mfa-dialog-code" className="justify-center">{t("settings.profile.mfaCode")}</FieldLabel>
        <TotpCodeInput
          key={fieldKey}
          id="mfa-dialog-code"
          value={code}
          onChange={(value) => { setCode(value); setErrorKey(null) }}
          invalid={!!errorKey}
          autoFocus
          containerClassName="mx-auto"
          aria-describedby={errorKey ? "mfa-dialog-error" : undefined}
        />
        {errorKey && <FieldError id="mfa-dialog-error">{t(errorKey)}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {pending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}
