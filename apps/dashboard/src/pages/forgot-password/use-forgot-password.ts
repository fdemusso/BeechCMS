// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { rpc } from "@/lib/rpc"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The i18n key of what is wrong with a trimmed address, or null. */
function emailProblem(email: string): string | null {
  if (!email) return "forgotPassword.emailRequired"
  return EMAIL_REGEX.test(email) ? null : "forgotPassword.emailInvalid"
}

/** The request for a reset link. It ends the same way whatever the server answers, so an address cannot be probed. */
export function useForgotPassword() {
  const { t, i18n } = useTranslation()
  const [email, setEmail] = useState("")
  const [emailError, setEmailError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const submit = async () => {
    const trimmed = email.trim()
    const problem = emailProblem(trimmed)
    if (problem) {
      setEmailError(t(problem))
      return
    }
    setEmailError(null)
    setIsLoading(true)
    try {
      await rpc.auth["forgot-password"].$post({ json: { email: trimmed, locale: i18n.language } })
    } catch {
      // intentionally swallowed — always show success to prevent user enumeration
    }
    setIsLoading(false)
    setSubmitted(true)
  }

  return {
    email,
    setEmail: (value: string) => { setEmail(value); setEmailError(null) },
    emailError,
    isLoading,
    submitted,
    submit,
  }
}
