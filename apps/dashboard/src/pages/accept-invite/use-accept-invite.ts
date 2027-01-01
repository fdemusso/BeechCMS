// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { useQuery } from "@tanstack/react-query"
import type { InferResponseType } from "hono/client"
import { toast } from "sonner"
import { rpc } from "@/lib/rpc"
import { newPasswordProblem } from "../new-password"
import { acceptFailureKey } from "./accept-failure"

type InvitationPreview = InferResponseType<(typeof rpc.auth.invitations)[":token"]["$get"]>

/** The invitation behind `token`, and the form that turns it into an account. */
export function useAcceptInvite(token: string | null) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const [name, setName] = useState("")
  const [surname, setSurname] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const { data: preview, isError, isLoading } = useQuery<InvitationPreview>({
    queryKey: ["invitation-preview", token],
    queryFn: async () => (await rpc.auth.invitations[":token"].$get({ param: { token: token ?? "" } })).json(),
    enabled: !!token,
    retry: false,
  })

  const problem = newPasswordProblem(password, confirm)

  const submit = async () => {
    if (!token) return
    if (problem) {
      setError(t(`acceptInvite.${problem}`))
      return
    }
    setError(null)
    setIsSubmitting(true)
    try {
      await rpc.auth.invitations.accept.$post({ json: { token, password, name, surname } })
      toast.success(t("acceptInvite.success"))
      void navigate("/login", { replace: true })
    } catch (failure) {
      setError(t(acceptFailureKey(failure)))
    } finally {
      setIsSubmitting(false)
    }
  }

  return {
    preview,
    isInvalid: !token || isError,
    isLoading,
    name,
    setName,
    surname,
    setSurname,
    password,
    setPassword: (value: string) => { setPassword(value); setError(null) },
    confirm,
    setConfirm: (value: string) => { setConfirm(value); setError(null) },
    error,
    isSubmitting,
    canSubmit: problem === null && !isSubmitting,
    submit,
  }
}
