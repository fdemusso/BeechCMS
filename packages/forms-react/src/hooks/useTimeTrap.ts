// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchTimeTrapToken } from '../core/time-trap.js'

/** Server window of a time-trap token (public-add.ts): usable from 1.5 s to 3600 s after it was issued. */
const TIME_TRAP_MIN_DELAY_MS = 1_500
const TIME_TRAP_MAX_AGE_MS = 3_600_000
/** A token this close to expiry is replaced before submit, so it cannot lapse in flight. */
const TIME_TRAP_EXPIRY_MARGIN_MS = 60_000

interface UseTimeTrapOptions {
  isEnabled: boolean
  baseUrl: string
  clock: { now(): number }
}

interface TimeTrap {
  token: string | null
  /** Fetches the next token. Tokens are single use: call it after every submit the server answered. */
  refresh: () => Promise<void>
  /** Counts the waiting time from now, and fetches a token. */
  restart: () => void
  /** The token is about to expire, and the server would refuse it. */
  isExpiring: () => boolean
  /** The form was filled in faster than the server accepts. */
  isTooEarly: () => boolean
}

/** The anti-bot token that proves how long the form was open. Every function keeps its identity across renders. */
export function useTimeTrap({ isEnabled, baseUrl, clock }: UseTimeTrapOptions): TimeTrap {
  const [token, setToken] = useState<string | null>(null)
  // A ref, so an inline `clock` object does not re-run the token effect on every render.
  const clockRef = useRef(clock)
  useEffect(() => {
    clockRef.current = clock
  }, [clock])
  // When the current token was received, on `clock`: the 1.5 s and 1 h checks count from here.
  const issuedAtRef = useRef<number>(clock.now())

  const refresh = useCallback(async () => {
    if (!isEnabled || !baseUrl) return
    const res = await fetchTimeTrapToken(baseUrl)
    if (res) {
      setToken(res.token)
      issuedAtRef.current = clockRef.current.now()
    }
  }, [isEnabled, baseUrl])

  const restart = useCallback(() => {
    issuedAtRef.current = clockRef.current.now()
    void refresh()
  }, [refresh])

  const isExpiring = useCallback(
    () => isEnabled && clockRef.current.now() - issuedAtRef.current > TIME_TRAP_MAX_AGE_MS - TIME_TRAP_EXPIRY_MARGIN_MS,
    [isEnabled]
  )
  const isTooEarly = useCallback(
    () => isEnabled && clockRef.current.now() - issuedAtRef.current < TIME_TRAP_MIN_DELAY_MS,
    [isEnabled]
  )

  return { token, refresh, restart, isExpiring, isTooEarly }
}
