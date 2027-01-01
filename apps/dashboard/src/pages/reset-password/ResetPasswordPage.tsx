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
import { TotpCodeInput } from "@/components/ui/totp-code-input"
import { useResetPassword } from "./use-reset-password"

function InvalidLinkView() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm sm:max-w-md">
        <Card className="overflow-hidden shadow-md">
          <CardContent className="p-6 md:p-8">
            <div className="flex flex-col items-center gap-4 text-center">
              <h1 className="font-heading text-5xl font-bold">{t("resetPassword.invalidLink.title")}</h1>
              <p className="text-muted-foreground text-sm">{t("resetPassword.invalidLink.label")}</p>
              <Link to="/forgot-password" className="text-sm font-medium hover:opacity-80 transition-opacity">
                {t("resetPassword.requestNew")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

export function ResetPasswordPage() {
  const { t } = useTranslation()
  const [searchParams] = useSearchParams()
  const token = searchParams.get("token")
  const reset = useResetPassword(token)
  const { password, confirm, codeRequired, mfaCode, error, isLoading } = reset
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isConfirmVisible, setIsConfirmVisible] = useState(false)

  if (!token) return <InvalidLinkView />

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    void reset.submit()
  }

  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8">
      <div className="w-full max-w-sm sm:max-w-md">
        <Card className="overflow-hidden shadow-md">
          <CardContent className="p-6 md:p-8">
            <form onSubmit={handleSubmit} noValidate>
              <FieldGroup>
                <div className="flex flex-col items-center gap-2 text-center">
                  <h1 className="font-heading text-5xl font-bold">{t("resetPassword.title")}</h1>
                  <p className="text-muted-foreground text-balance text-sm">
                    {t("resetPassword.desc")}
                  </p>
                </div>
                <Field>
                  <FieldLabel htmlFor="rp-password">{t("resetPassword.newPassword")}</FieldLabel>
                  <div className="relative">
                    <Input
                      id="rp-password"
                      type={isPasswordVisible ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      className={cn("pr-10", error ? "border-destructive" : "")}
                      onChange={(e) => reset.setPassword(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 hover:bg-transparent"
                      onClick={() => setIsPasswordVisible((p) => !p)}
                      aria-label={isPasswordVisible ? t("login.hidePassword") : t("login.showPassword")}
                    >
                      <span className="inline-flex origin-center animate-[icon-swap_var(--duration-enter)_ease-out]">
                        {isPasswordVisible ? (
                          <EyeOff className="text-muted-foreground size-4" />
                        ) : (
                          <Eye className="text-muted-foreground size-4" />
                        )}
                      </span>
                    </Button>
                  </div>
                </Field>
                <Field>
                  <FieldLabel htmlFor="rp-confirm">{t("resetPassword.confirmPassword")}</FieldLabel>
                  <div className="relative">
                    <Input
                      id="rp-confirm"
                      type={isConfirmVisible ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirm}
                      className={cn("pr-10", error ? "border-destructive" : "")}
                      onChange={(e) => reset.setConfirm(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 hover:bg-transparent"
                      onClick={() => setIsConfirmVisible((p) => !p)}
                      aria-label={isConfirmVisible ? t("login.hidePassword") : t("login.showPassword")}
                    >
                      <span className="inline-flex origin-center animate-[icon-swap_var(--duration-enter)_ease-out]">
                        {isConfirmVisible ? (
                          <EyeOff className="text-muted-foreground size-4" />
                        ) : (
                          <Eye className="text-muted-foreground size-4" />
                        )}
                      </span>
                    </Button>
                  </div>
                  {error && !codeRequired && <FieldError>{error}</FieldError>}
                </Field>
                {codeRequired && (
                  <Field className="items-center text-center">
                    <FieldLabel htmlFor="rp-code" className="justify-center">{t("resetPassword.mfa.code")}</FieldLabel>
                    <TotpCodeInput
                      id="rp-code"
                      value={mfaCode}
                      onChange={reset.setMfaCode}
                      invalid={!!error}
                      aria-describedby={error ? "rp-error" : undefined}
                      autoFocus
                      containerClassName="mx-auto"
                    />
                    {error && <FieldError id="rp-error">{error}</FieldError>}
                  </Field>
                )}
                <Field>
                  <Button
                    type="submit"
                    disabled={!reset.canSubmit}
                  >
                    {isLoading ? t("resetPassword.resetting") : t("resetPassword.reset")}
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
