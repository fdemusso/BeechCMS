// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type React from "react"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useForgotPassword } from "./use-forgot-password"

export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const { email, setEmail, emailError, isLoading, submitted, submit } = useForgotPassword()

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    void submit()
  }

  return (
    <div className="flex min-h-svh w-full flex-col items-center justify-center bg-background p-4 sm:p-6 md:p-8">
      <div className="w-full max-w-sm sm:max-w-md">
        <Card className="overflow-hidden shadow-md">
          <CardContent className="p-6 md:p-8">
            {submitted ? (
              <div className="flex flex-col items-center gap-4 text-center">
                <h1 className="font-heading text-5xl font-bold">{t("forgotPassword.success.title")}</h1>
                <p className="text-muted-foreground text-balance text-sm">
                  {t("forgotPassword.successDesc")}
                </p>
                <Link
                  to="/login"
                  className="text-sm font-medium hover:opacity-80 transition-opacity"
                >
                  {t("forgotPassword.backToLogin")}
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                <FieldGroup>
                  <div className="flex flex-col items-center gap-2 text-center">
                    <h1 className="font-heading text-5xl font-bold">{t("forgotPassword.title")}</h1>
                    <p className="text-muted-foreground text-balance text-sm">
                      {t("forgotPassword.desc")}
                    </p>
                  </div>
                  <Field>
                    <FieldLabel htmlFor="fp-email">{t("forgotPassword.email")}</FieldLabel>
                    <Input
                      id="fp-email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      className={cn(emailError ? "border-destructive" : "")}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    {emailError && <FieldError>{emailError}</FieldError>}
                  </Field>
                  <Field>
                    <Button
                      type="submit"
                      disabled={!email.trim() || isLoading}
                    >
                      {isLoading ? t("forgotPassword.sending") : t("forgotPassword.send")}
                    </Button>
                  </Field>
                  <div className="text-center">
                    <Link
                      to="/login"
                      className="text-sm font-medium hover:opacity-80 transition-opacity"
                    >
                      {t("forgotPassword.backToLogin")}
                    </Link>
                  </div>
                </FieldGroup>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
