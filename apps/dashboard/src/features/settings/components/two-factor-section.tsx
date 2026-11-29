// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { SettingsFieldError, SettingsRow, SettingsSection } from "@/components/ui/settings-section"
import { Skeleton } from "@/components/ui/skeleton"
import { useDisableMfa, useMfaStatus, useStartMfaEnrolment } from "../hooks/use-settings"
import { securityProblemMessageKey } from "../lib/security-problems"
import type { MfaEnrolment, StrongReauthPayload } from "../types/settings.types"
import { ConfirmCredentialsDialog } from "./confirm-credentials-dialog"
import { MfaEnrolmentDialog } from "./mfa-enrolment-dialog"

/** Turns the optional TOTP second factor on or off for the signed-in account. */
export function TwoFactorSection() {
  const { t } = useTranslation()
  const { data: status, isLoading } = useMfaStatus()
  const startEnrolment = useStartMfaEnrolment()
  const disableMfa = useDisableMfa()
  // The secret lives here only while the enrolment dialog is open.
  const [enrolment, setEnrolment] = React.useState<MfaEnrolment | null>(null)
  const [disableOpen, setDisableOpen] = React.useState(false)
  const [startErrorKey, setStartErrorKey] = React.useState<string | null>(null)
  const active = status === "active"

  const handleSetUp = async () => {
    setStartErrorKey(null)
    try {
      setEnrolment(await startEnrolment.mutateAsync())
    } catch (error) {
      setStartErrorKey(securityProblemMessageKey(error))
    }
  }

  const handleDisable = async (credentials: StrongReauthPayload) => {
    await disableMfa.mutateAsync(credentials)
    toast.success(t("settings.security.twoFactor.disable.success"))
  }

  return (
    <SettingsSection id="two-factor" title={t("settings.security.twoFactor.title")} description={t("settings.security.twoFactor.desc")}>
      {isLoading ? (
        <div role="status" className="space-y-3 py-4">
          <Skeleton className="h-12 w-full" />
          <span className="sr-only">{t("common.loading")}</span>
        </div>
      ) : (
        <SettingsRow
          label={
            <span className="inline-flex items-center gap-2">
              {active && <span data-testid="two-factor-status-dot" aria-hidden="true" className="size-2 rounded-full bg-status-live" />}
              {t("settings.security.twoFactor.app.label")}
            </span>
          }
          description={active ? t("settings.security.twoFactor.app.on") : t("settings.security.twoFactor.app.off")}
          controlClassName="sm:w-auto"
        >
          {active ? (
            <Button type="button" variant="outline" onClick={() => setDisableOpen(true)}>
              {t("settings.security.twoFactor.turnOff")}
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={handleSetUp} disabled={startEnrolment.isPending}>
              {t("settings.security.twoFactor.setUp")}
            </Button>
          )}
          {startErrorKey && <SettingsFieldError id="two-factor-error">{t(startErrorKey)}</SettingsFieldError>}
        </SettingsRow>
      )}
      {enrolment && (
        <MfaEnrolmentDialog
          open
          onOpenChange={(open) => { if (!open) setEnrolment(null) }}
          enrolment={enrolment}
          onActivated={() => setEnrolment(null)}
        />
      )}
      <ConfirmCredentialsDialog
        open={disableOpen}
        onOpenChange={setDisableOpen}
        title={t("settings.security.twoFactor.disable.title")}
        description={t("settings.security.twoFactor.disable.desc")}
        submitLabel={t("settings.security.twoFactor.disable.submit")}
        submitVariant="destructive"
        codeExpected
        onSubmit={handleDisable}
      />
    </SettingsSection>
  )
}
