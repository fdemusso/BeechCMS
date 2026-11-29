// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { REGEXP_ONLY_DIGITS } from "input-otp"
import { TOTP_DIGITS } from "@beechcms/core"

import { cn } from "@/lib/utils"
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp"

const GROUP_SIZE = TOTP_DIGITS / 2
const FIRST_GROUP = Array.from({ length: GROUP_SIZE }, (_, index) => index)
const SECOND_GROUP = Array.from({ length: GROUP_SIZE }, (_, index) => GROUP_SIZE + index)

export interface TotpCodeInputProps {
  readonly id: string
  readonly value: string
  readonly onChange: (value: string) => void
  /** Fires once when the TOTP_DIGITS-th digit is entered or pasted. */
  readonly onComplete?: (code: string) => void
  readonly invalid?: boolean
  readonly disabled?: boolean
  readonly autoFocus?: boolean
  /** Classes for the slot row, e.g. `mx-auto` to center it. */
  readonly containerClassName?: string
  /** Id of the element that explains an error or what to type (FieldError, FieldDescription). */
  readonly "aria-describedby"?: string
}

/**
 * The only code field of the dashboard: TOTP_DIGITS digits, paste-cleaned, `one-time-code` autocomplete.
 * The parent owns `value`.
 */
export function TotpCodeInput({
  id,
  value,
  onChange,
  onComplete,
  invalid,
  disabled,
  autoFocus,
  containerClassName,
  "aria-describedby": describedBy,
}: TotpCodeInputProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const latest = React.useRef({ value, onChange, onComplete })
  React.useLayoutEffect(() => {
    latest.current = { value, onChange, onComplete }
  })
  // The code `onComplete` last fired for, so the autofill path and the library's own path never fire it twice.
  const completed = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (value.length < TOTP_DIGITS) completed.current = null
  }, [value])

  const complete = (code: string) => {
    if (completed.current === code) return
    completed.current = code
    latest.current.onComplete?.(code)
  }

  // A password manager fills the field by assigning `input.value` and firing events. React does not see an assignment
  // made that way as a change and puts the old value back, so the code would never reach the state. The value is read
  // as the event fires, and handed over when it differs from what the parent holds.
  React.useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const takeFilledValue = () => {
      const filled = input.value.replace(/\D/g, "").slice(0, TOTP_DIGITS)
      if (filled === "" || filled === latest.current.value) return
      latest.current.onChange(filled)
      if (filled.length === TOTP_DIGITS) complete(filled)
    }
    input.addEventListener("input", takeFilledValue)
    input.addEventListener("change", takeFilledValue)
    return () => {
      input.removeEventListener("input", takeFilledValue)
      input.removeEventListener("change", takeFilledValue)
    }
    // `complete` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <InputOTP
      ref={inputRef}
      id={id}
      // Password managers pick the verification-code field by its name, id and label as much as by `autocomplete`.
      name="totp"
      value={value}
      onChange={onChange}
      onComplete={complete}
      maxLength={TOTP_DIGITS}
      pattern={REGEXP_ONLY_DIGITS}
      inputMode="numeric"
      autoComplete="one-time-code"
      pasteTransformer={(pasted) => pasted.replace(/[\s-]/g, "")}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      disabled={disabled}
      autoFocus={autoFocus}
      // As wide as the slots only: the password-manager badge is placed at the edge of this box, so it sits next to the code.
      containerClassName={cn("w-fit!", containerClassName)}
    >
      <InputOTPGroup>
        {FIRST_GROUP.map((index) => (
          <InputOTPSlot key={index} index={index} aria-invalid={invalid || undefined} />
        ))}
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        {SECOND_GROUP.map((index) => (
          <InputOTPSlot key={index} index={index} aria-invalid={invalid || undefined} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  )
}
