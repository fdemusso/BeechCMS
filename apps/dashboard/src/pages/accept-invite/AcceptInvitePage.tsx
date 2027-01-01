// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import React, { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Eye, EyeOff } from '@/components/icons'
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PasswordStrengthIndicator } from "@/components/ui/password-strength-indicator"
import { GLOBAL_SCOPE } from "@beechcms/core"
import { useAcceptInvite } from "./use-accept-invite"

export function AcceptInvitePage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const invite = useAcceptInvite(searchParams.get("token"))
  const { preview, name, surname, password, confirm, error, isSubmitting } = invite
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isConfirmVisible, setIsConfirmVisible] = useState(false)

  const invalidCard = (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm sm:max-w-md">
        <Card className="overflow-hidden shadow-md">
          <CardContent className="p-6 md:p-8">
            <div className="flex flex-col items-center gap-4 text-center">
              <h1 className="font-heading text-5xl font-bold">{t("acceptInvite.title")}</h1>
              <p className="text-muted-foreground text-sm">{t("acceptInvite.invalidOrExpired")}</p>
              <Link to="/login" className="text-sm font-medium hover:opacity-80 transition-opacity">
                {t("forgotPassword.backToLogin")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )

  if (invite.isInvalid) return invalidCard
  if (invite.isLoading || !preview) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    void invite.submit()
  }

  const scopeLabel = preview.scope === GLOBAL_SCOPE ? t("rbac.scope.global", "All seeds (global)") : preview.scope

  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8">
      <div className="w-full max-w-sm sm:max-w-md">
        <Card className="overflow-hidden shadow-md">
          <CardContent className="p-6 md:p-8">
            <form onSubmit={handleSubmit} noValidate>
              <FieldGroup>
                <div className="flex flex-col items-center gap-2 text-center">
                  <h1 className="font-heading text-5xl font-bold">{t("acceptInvite.title")}</h1>
                  <p className="text-muted-foreground text-balance text-sm">
                    {t("acceptInvite.invitation.sentence", { role: preview.roleName, scope: scopeLabel })}
                  </p>
                </div>
                <Field>
                  <FieldLabel htmlFor="ai-email">{t("rbac.users.email", "Email")}</FieldLabel>
                  <Input id="ai-email" type="email" value={preview.email} readOnly disabled />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-name">{t("rbac.users.name", "Name")}</FieldLabel>
                  <Input id="ai-name" value={name} onChange={(e) => invite.setName(e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-surname">{t("rbac.users.surname", "Surname")}</FieldLabel>
                  <Input id="ai-surname" value={surname} onChange={(e) => invite.setSurname(e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-password">{t("acceptInvite.password.label")}</FieldLabel>
                  <div className="relative">
                    <Input
                      id="ai-password"
                      type={isPasswordVisible ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder={t("acceptInvite.password.placeholder", { defaultValue: t("setup.password.placeholder") })}
                      value={password}
                      className={cn("pr-10", error ? "border-destructive" : "")}
                      onChange={(e) => invite.setPassword(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 hover:bg-transparent"
                      onClick={() => setIsPasswordVisible((p) => !p)}
                      aria-label={isPasswordVisible ? t("login.hidePassword") : t("login.showPassword")}
                    >
                      {isPasswordVisible ? (
                        <EyeOff className="text-muted-foreground size-4" />
                      ) : (
                        <Eye className="text-muted-foreground size-4" />
                      )}
                    </Button>
                  </div>
                  <PasswordStrengthIndicator
                    password={password}
                    name={name}
                    surname={surname}
                    email={preview.email}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="ai-confirm">{t("acceptInvite.confirm.label")}</FieldLabel>
                  <div className="relative">
                    <Input
                      id="ai-confirm"
                      type={isConfirmVisible ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder={t("acceptInvite.confirm.placeholder", { defaultValue: t("setup.confirm.placeholder") })}
                      value={confirm}
                      className={cn("pr-10", error ? "border-destructive" : "")}
                      onChange={(e) => invite.setConfirm(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 hover:bg-transparent"
                      onClick={() => setIsConfirmVisible((p) => !p)}
                      aria-label={isConfirmVisible ? t("login.hidePassword") : t("login.showPassword")}
                    >
                      {isConfirmVisible ? (
                        <EyeOff className="text-muted-foreground size-4" />
                      ) : (
                        <Eye className="text-muted-foreground size-4" />
                      )}
                    </Button>
                  </div>
                  {error && <FieldError>{error}</FieldError>}
                </Field>
                <Field>
                  <Button type="submit" disabled={!invite.canSubmit}>
                    {isSubmitting ? t("acceptInvite.submitting") : t("acceptInvite.submit")}
                  </Button>
                </Field>
                <div className="text-center">
                  <Link to="/login" className="text-sm font-medium hover:opacity-80 transition-opacity">
                    {t("forgotPassword.backToLogin")}
                  </Link>
                </div>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
