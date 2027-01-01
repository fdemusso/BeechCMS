// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { TOTP_DIGITS } from "@beechcms/core"
import { toast } from "sonner"
import { rpc } from "@/lib/rpc"
import { newPasswordProblem } from "../new-password"
import { describeResetFailure } from "./reset-failure"

/** The new-password form of a reset link. The two-factor code is asked for only once the server wants it. */
export function useResetPassword(token: string | null) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()

  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [codeRequired, setCodeRequired] = useState(false)
  const [mfaCode, setMfaCode] = useState("")

  const problem = newPasswordProblem(password, confirm)

  const submit = async () => {
    if (!token) return
    if (problem) {
      setError(t(`resetPassword.${problem}`))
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
      const failure = describeResetFailure(err)
      if (failure.needsCode) setCodeRequired(true)
      if (failure.clearCode) setMfaCode("")
      setError(t(failure.messageKey))
      setIsLoading(false)
    }
  }

  return {
    password,
    setPassword: (value: string) => { setPassword(value); setError(null) },
    confirm,
    setConfirm: (value: string) => { setConfirm(value); setError(null) },
    codeRequired,
    mfaCode,
    setMfaCode: (value: string) => { setMfaCode(value); setError(null) },
    error,
    isLoading,
    canSubmit: problem === null && (!codeRequired || mfaCode.length === TOTP_DIGITS) && !isLoading,
    submit,
  }
}
