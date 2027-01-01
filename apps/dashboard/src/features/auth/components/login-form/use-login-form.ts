// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import React, { useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { TOTP_DIGITS } from "@beechcms/core"
import { rpc } from "@/lib/rpc"
import { isApiError } from "@/lib/http/api-error"
import { useAuth } from "@/lib/auth-context"

/** Regex for email format validation */
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Minimum password length (characters) */
const MIN_PASSWORD_LENGTH = 8

/** Maximum password length (characters) */
const MAX_PASSWORD_LENGTH = 128

/** Form validation error messages */
const ERROR_MESSAGES = {
  EMAIL_REQUIRED: "Email is required",
  EMAIL_INVALID: "Invalid email",
  PASSWORD_REQUIRED: "Password is required",
  PASSWORD_TOO_SHORT: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
  PASSWORD_TOO_LONG: `Password cannot exceed ${MAX_PASSWORD_LENGTH} characters`,
  CREDENTIALS_INVALID: "Invalid email or password",
} as const

/**
 * Only same-origin absolute paths are honoured. A protocol-relative value
 * ("//evil.tld") or an absolute URL would turn the login form into an open
 * redirect, so anything that is not a single-slash path falls back to "/".
 */
export function safeReturnTo(raw: string | null): string {
  if (!raw) return '/'
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/'
  return raw
}

interface LoginFormOptions {
  /** The site cannot email a reset link, so no message may send the user to one. */
  readonly isPasswordResetOff?: boolean
}

export function useLoginForm({ isPasswordResetOff = false }: LoginFormOptions = {}) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { setToken } = useAuth()
  const { t } = useTranslation()
  const [emailValue, setEmailValue] = useState("")
  const [passwordValue, setPasswordValue] = useState("")
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [step, setStep] = useState<"password" | "code">("password")
  const [codeValue, setCodeValue] = useState("")
  const [codeError, setCodeError] = useState<string | null>(null)
  // Never state, storage or logs: the challenge only lives until the code step ends.
  const challengeRef = useRef<string | null>(null)

  const isFormValid =
    emailValue.trim().length > 0 && passwordValue.trim().length > 0

  const handleEmailChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setEmailValue(event.target.value)
    setEmailError(null)
    setPasswordError(null)
  }

  const handlePasswordChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setPasswordValue(event.target.value)
    setPasswordError(null)
    setEmailError(null)
  }

  const togglePasswordVisibility = () => setIsPasswordVisible((prev) => !prev)

  const completeSignIn = (token: string): void => {
    setToken(token)
    setIsLoading(false)
    void navigate(safeReturnTo(searchParams.get('returnTo')), { replace: true })
  }

  const handleSubmit = async (event: React.SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const email = emailValue.trim()
    const password = passwordValue

    setEmailError(null)
    setPasswordError(null)

    if (!email) {
      setEmailError(ERROR_MESSAGES.EMAIL_REQUIRED)
      return
    }
    if (!EMAIL_REGEX.test(email)) {
      setEmailError(ERROR_MESSAGES.EMAIL_INVALID)
      return
    }
    if (!password) {
      setPasswordError(ERROR_MESSAGES.PASSWORD_REQUIRED)
      return
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(ERROR_MESSAGES.PASSWORD_TOO_SHORT)
      return
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      setPasswordError(ERROR_MESSAGES.PASSWORD_TOO_LONG)
      return
    }

    setIsLoading(true)
    try {
      // The refresh_token cookie is set by this response; `apiFetch` always sends credentials.
      const response = await rpc.auth.login.$post({ json: { email, password } })
      const data = await response.json()
      if ("mfaRequired" in data) {
        challengeRef.current = data.challenge
        setPasswordValue("")
        setCodeValue("")
        setCodeError(null)
        setStep("code")
        setIsLoading(false)
        return
      }
      completeSignIn(data.token)
    } catch (error) {
      setIsLoading(false)
      if (isApiError(error)) {
        if (error.status === 401) {
          setPasswordError(ERROR_MESSAGES.CREDENTIALS_INVALID)
        } else if (error.status === 429) {
          // Retrying cannot help: the account's attempt window reopens only with time or a password reset.
          setPasswordError(t(isPasswordResetOff ? "login.tooManyAttemptsWait" : "login.tooManyAttempts"))
        } else {
          // Handle other errors (network, 500, etc.)
          setPasswordError('Login error. Please try again later.')
        }
      } else {
        setPasswordError('Connection error. Please check your internet connection.')
      }
    }
  }

  const handleCodeChange = (value: string): void => {
    setCodeValue(value)
    setCodeError(null)
  }

  const startOver = (): void => {
    challengeRef.current = null
    setStep("password")
    setCodeValue("")
    setCodeError(null)
    setPasswordError(null)
  }

  const handleCodeSubmit = async (event?: React.SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event?.preventDefault()
    const challenge = challengeRef.current
    if (isLoading || codeValue.length !== TOTP_DIGITS || !challenge) return

    setCodeError(null)
    setIsLoading(true)
    try {
      const response = await rpc.auth.mfa.verify.$post({ json: { challenge, code: codeValue } })
      const data = await response.json()
      completeSignIn(data.token)
    } catch (error) {
      setIsLoading(false)
      if (!isApiError(error)) {
        setCodeError(t("login.mfa.connection"))
      } else if (error.status === 401) {
        setCodeValue("")
        setCodeError(t("login.mfa.invalid"))
      } else if (error.status === 429) {
        // The attempt window outlives the challenge.
        startOver()
        setPasswordError(t("login.mfa.tooManyAttempts"))
      } else if (error.status === 503) {
        setCodeError(t("login.mfa.unavailable"))
      } else {
        setCodeError(t("login.mfa.error"))
      }
    }
  }

  return {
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
    /** `code` after a correct password for an account with active MFA. */
    step,
    codeValue,
    /** Translated message under the code field, or null. */
    codeError,
    handleCodeChange,
    /** Posts the challenge and the code; also called by the field's onComplete. */
    handleCodeSubmit,
    /** Drops the challenge and returns to the password step, keeping the email. */
    startOver,
  }
}
