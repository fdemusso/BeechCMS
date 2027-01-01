// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { TOTP_DIGITS } from "@beechcms/core"
import { Link } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { Eye, EyeOff } from '@/components/icons'
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { TotpCodeInput } from "@/components/ui/totp-code-input"
import { useAuthFeatures } from "@/lib/use-auth-features"
import { useLoginForm } from "./use-login-form"

export interface LoginFormProps extends React.ComponentProps<"div"> {
  /** Classi CSS aggiuntive per il contenitore */
  readonly className?: string
}

// Enter jumps to the other field while it is still empty. When both are
// filled the event is left alone, so the native form submit (and therefore
// handleSubmit with all its validation) runs exactly as before.
const focusEmptyFieldOnEnter =
  (target: React.RefObject<HTMLInputElement | null>, targetValue: string) =>
  (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    if (targetValue.trim().length > 0) return
    event.preventDefault()
    target.current?.focus()
  }

interface LoginCodeStepProps {
  readonly codeValue: string
  readonly codeError: string | null
  readonly isLoading: boolean
  readonly onCodeChange: (value: string) => void
  readonly onCodeSubmit: () => void | Promise<void>
  readonly onStartOver: () => void
}

function LoginCodeStep({
  codeValue,
  codeError,
  isLoading,
  onCodeChange,
  onCodeSubmit,
  onStartOver,
}: Readonly<LoginCodeStepProps>) {
  const { t } = useTranslation()
  return (
    <FieldGroup className="w-full max-w-sm">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="font-heading text-5xl font-bold">
          {t("login.mfa.title")}
        </h1>
        <p className="text-muted-foreground text-balance text-sm">
          {t("login.mfa.desc")}
        </p>
      </div>
      <Field className="items-center text-center">
        <FieldLabel htmlFor="login-code" className="justify-center">{t("login.mfa.code")}</FieldLabel>
        <TotpCodeInput
          id="login-code"
          value={codeValue}
          onChange={onCodeChange}
          onComplete={() => void onCodeSubmit()}
          invalid={!!codeError}
          disabled={isLoading}
          autoFocus
          containerClassName="mx-auto"
          aria-describedby={codeError ? "login-code-error" : undefined}
        />
        {codeError && <FieldError id="login-code-error">{codeError}</FieldError>}
      </Field>
      <Field>
        <Button type="submit" disabled={codeValue.length !== TOTP_DIGITS || isLoading}>
          {isLoading ? t("login.mfa.verifying") : t("login.mfa.submit")}
        </Button>
        <Button type="button" variant="ghost" onClick={onStartOver}>
          {t("login.mfa.startOver")}
        </Button>
      </Field>
    </FieldGroup>
  )
}

/**
 * Form di login con validazione client-side.
 *
 * - Errori mostrati inline sotto i campi
 * - Bottone Login disabilitato finché email e password non sono entrambi compilati
 * - Transizione visiva tra stato disabilitato (grigio) e attivo (accent)
 */
export function LoginForm(props: Readonly<LoginFormProps>) {
  const { t } = useTranslation()
  const { passwordReset, isPasswordResetOff } = useAuthFeatures()
  const { className, ...divProps } = props
  const {
    emailValue,
    passwordValue,
    isPasswordVisible,
    emailError,
    passwordError,
    isLoading,
    isFormValid,
    handleEmailChange,
    handlePasswordChange,
    togglePasswordVisibility,
    handleSubmit,
    step,
    codeValue,
    codeError,
    handleCodeChange,
    handleCodeSubmit,
    startOver,
  } = useLoginForm({ isPasswordResetOff })

  const emailRef = React.useRef<HTMLInputElement>(null)
  const passwordRef = React.useRef<HTMLInputElement>(null)

  return (
    <div className={cn("flex flex-col gap-6", className)} {...divProps}>
      <Card className="overflow-hidden p-0 shadow-md">
        <CardContent className="relative grid grid-cols-1 p-0 md:grid-cols-2">
          <img
            src={`${import.meta.env.BASE_URL}undraw_clouds_bmtk.svg`}
            alt=""
            className="absolute -left-30 -top-36 z-0 h-96 w-96 rotate-150 scale-x-[-1]"
            aria-hidden="true"
          />
          <img
            src={`${import.meta.env.BASE_URL}sol.svg`}
            alt=""
            className="absolute right-23 -top-28 z-0 hidden h-80 w-80 md:block md:h-[29rem] md:w-[28rem]"
            aria-hidden="true"
          />
          <form
            className="relative z-10 flex min-h-[36rem] flex-col justify-center p-6 md:p-8"
            onSubmit={step === "code" ? handleCodeSubmit : handleSubmit}
            noValidate
          >
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
              {step === "code" ? (
                <LoginCodeStep
                  codeValue={codeValue}
                  codeError={codeError}
                  isLoading={isLoading}
                  onCodeChange={handleCodeChange}
                  onCodeSubmit={handleCodeSubmit}
                  onStartOver={startOver}
                />
              ) : (
                <FieldGroup className="w-full max-w-sm">
                  <div className="flex flex-col items-center gap-2 text-center">
                    <h1 className="font-heading text-5xl font-bold">
                      {t("login.title")}
                    </h1>
                    <p className="text-muted-foreground text-balance text-sm">
                      {t("login.subtitle")}
                    </p>
                  </div>
                  <Field>
                    <FieldLabel htmlFor="email">{t("login.email")}</FieldLabel>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      placeholder={t("login.emailPlaceholder")}
                      autoComplete="username"
                      inputMode="email"
                      value={emailValue}
                      className={cn(emailError ? "border-destructive" : "")}
                      onChange={handleEmailChange}
                      ref={emailRef}
                      onKeyDown={focusEmptyFieldOnEnter(passwordRef, passwordValue)}
                    />
                  </Field>
                  <Field>
                    <div className="flex items-center">
                      <FieldLabel htmlFor="password">{t("login.password")}</FieldLabel>
                      {passwordReset && (
                        <Link
                          to="/forgot-password"
                          className="ml-auto text-sm font-medium hover:opacity-80 transition-opacity"
                        >
                          {t("login.forgotPassword")}
                        </Link>
                      )}
                    </div>
                    <div className="relative">
                      <Input
                        id="password"
                        name="password"
                        type={isPasswordVisible ? "text" : "password"}
                        autoComplete="current-password"
                        value={passwordValue}
                        className={cn(
                          "pr-10",
                          passwordError && "border-destructive"
                        )}
                        onChange={handlePasswordChange}
                        ref={passwordRef}
                        onKeyDown={focusEmptyFieldOnEnter(emailRef, emailValue)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="absolute right-1 top-1/2 -translate-y-1/2 hover:bg-transparent"
                        onClick={togglePasswordVisibility}
                        aria-label={isPasswordVisible ? t("login.hidePassword") : t("login.showPassword")}
                      >
                        <span
                          key={isPasswordVisible ? "visible" : "hidden"}
                          className="inline-flex origin-center animate-[icon-swap_var(--duration-enter)_ease-out]"
                        >
                          {isPasswordVisible ? (
                            <EyeOff className="text-muted-foreground size-4" />
                          ) : (
                            <Eye className="text-muted-foreground size-4" />
                          )}
                        </span>
                      </Button>
                    </div>
                    {(emailError || passwordError) && (
                      <FieldError>
                        {emailError || passwordError}
                      </FieldError>
                    )}
                    {isPasswordResetOff && (
                      <p className="text-sm text-muted-foreground">{t("login.resetUnavailable")}</p>
                    )}
                  </Field>
                  <Field>
                    <Button
                      type="submit"
                      disabled={!isFormValid || isLoading}
                    >
                      {isLoading ? t("login.signingIn") : t("login.submit")}
                    </Button>
                  </Field>
                </FieldGroup>
              )}
            </div>
          </form>
          <div className="relative hidden md:block md:min-h-[36rem] md:overflow-hidden">
            <img
               src={`${import.meta.env.BASE_URL}undraw_enter_nwx3.svg`}
               alt=""
               aria-hidden="true"
               className="absolute -bottom-7 -right-28 h-full max-h-[42rem] w-full max-w-lg object-contain object-right-bottom scale-x-[-1]"
            />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
