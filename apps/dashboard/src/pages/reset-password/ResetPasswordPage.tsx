// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import React, { useState } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { TOTP_DIGITS } from "@beechcms/core"
import { rpc } from "@/lib/rpc"
import { isApiError } from "@/lib/http/api-error"
import { Eye, EyeOff } from '@/components/icons'
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { TotpCodeInput } from "@/components/ui/totp-code-input"

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 128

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

type Translate = (key: string) => string

/** Returns the i18n key of the first rule the new password breaks, or null. */
function passwordProblem(password: string, confirm: string): string | null {
  if (password !== confirm) return "resetPassword.mismatch"
  if (password.length < MIN_PASSWORD_LENGTH) return "resetPassword.tooShort"
  if (password.length > MAX_PASSWORD_LENGTH) return "resetPassword.tooLong"
  return null
}

interface ResetFailure {
  readonly message: string
  readonly needsCode?: boolean
  readonly clearCode?: boolean
}

function describeResetFailure(err: unknown, t: Translate): ResetFailure {
  if (!isApiError(err)) return { message: t("resetPassword.generic.error") }
  const code = err.data?.code
  if (err.status === 400 && code === "mfa_required") return { message: t("resetPassword.mfa.required"), needsCode: true }
  if (err.status === 400 && code === "mfa_invalid") return { message: t("resetPassword.mfa.invalid"), clearCode: true }
  if (err.status === 400) return { message: t("resetPassword.invalidToken") }
  if (err.status === 429) return { message: t("resetPassword.mfa.tooManyAttempts") }
  if (err.status === 503 && code === "mfa_unavailable") return { message: t("resetPassword.mfa.unavailable") }
  return { message: t("resetPassword.generic.error") }
}

export function ResetPasswordPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const token = searchParams.get("token")

  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isConfirmVisible, setIsConfirmVisible] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [codeRequired, setCodeRequired] = useState(false)
  const [mfaCode, setMfaCode] = useState("")

  if (!token) return <InvalidLinkView />

  const isFormValid =
    password.length >= MIN_PASSWORD_LENGTH &&
    password.length <= MAX_PASSWORD_LENGTH &&
    password === confirm &&
    (!codeRequired || mfaCode.length === TOTP_DIGITS)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const problem = passwordProblem(password, confirm)
    if (problem) {
      setError(t(problem))
      return
    }
    setError(null)
    setIsLoading(true)
    try {
      await rpc.auth["reset-password"].$post({
        json: { token, password, locale: i18n.language, ...(codeRequired ? { mfaCode } : {}) },
      })
      toast.success(t("resetPassword.success"))
      void navigate("/login", { replace: true })
    } catch (err) {
      const failure = describeResetFailure(err, t)
      if (failure.needsCode) setCodeRequired(true)
      if (failure.clearCode) setMfaCode("")
      setError(failure.message)
      setIsLoading(false)
    }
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
                      onChange={(e) => { setPassword(e.target.value); setError(null) }}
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
                      onChange={(e) => { setConfirm(e.target.value); setError(null) }}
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
                      onChange={(value) => { setMfaCode(value); setError(null) }}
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
                    disabled={!isFormValid || isLoading}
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
