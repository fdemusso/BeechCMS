// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import React, { useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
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

export function useLoginForm() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { setToken } = useAuth()
  const [emailValue, setEmailValue] = useState("")
  const [passwordValue, setPasswordValue] = useState("")
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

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
        // Placeholder: the code step replaces this branch.
        setIsLoading(false)
        setPasswordError("Login error. Please try again later.")
        return
      }
      setToken(data.token)
      setIsLoading(false)
      navigate(safeReturnTo(searchParams.get('returnTo')), { replace: true })
    } catch (error) {
      setIsLoading(false)
      if (isApiError(error)) {
        if (error.status === 401) {
          setPasswordError(ERROR_MESSAGES.CREDENTIALS_INVALID)
        } else {
          // Handle other errors (network, 500, etc.)
          setPasswordError('Login error. Please try again later.')
        }
      } else {
        setPasswordError('Connection error. Please check your internet connection.')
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
  }
}
