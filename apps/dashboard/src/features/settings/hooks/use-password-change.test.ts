// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { FormEvent } from 'react'
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const changePassword = vi.hoisted(() => vi.fn())
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('./use-settings', () => ({ useChangePassword: () => ({ mutateAsync: changePassword, isPending: false }) }))

import { ApiError } from '@/lib/http/api-error'
import { usePasswordChange } from './use-password-change'

const submitEvent = { preventDefault: () => undefined } as FormEvent

function renderFilled({ current = 'old-password-1', next = 'new-password-22', confirm = 'new-password-22' } = {}) {
  const onMismatch = vi.fn()
  const { result } = renderHook(() => usePasswordChange(onMismatch))
  act(() => {
    result.current.changeCurrentPassword(current)
    result.current.changeNewPassword(next)
    result.current.changeConfirmPassword(confirm)
  })
  return { result, onMismatch }
}

beforeEach(() => {
  vi.clearAllMocks()
  changePassword.mockResolvedValue(undefined)
})

describe('usePasswordChange', () => {
  it('sends nothing when the confirmation differs, until it is typed again', async () => {
    const { result, onMismatch } = renderFilled({ confirm: 'other' })

    await act(() => result.current.submit(submitEvent))
    const refused = result.current.confirmMismatch
    act(() => result.current.changeConfirmPassword('new-password-22'))

    expect(changePassword).not.toHaveBeenCalled()
    expect(onMismatch).toHaveBeenCalledOnce()
    expect(refused).toBe(true)
    expect(result.current.confirmMismatch).toBe(false)
  })

  it('empties the fields once the password is changed', async () => {
    const { result } = renderFilled()

    await act(() => result.current.submit(submitEvent))

    expect(changePassword).toHaveBeenCalledWith({ currentPassword: 'old-password-1', newPassword: 'new-password-22' })
    expect(result.current).toMatchObject({ currentPassword: '', newPassword: '', confirmPassword: '', formError: null })
  })

  it('opens the code popup and keeps the fields when the server asks for a code', async () => {
    changePassword.mockRejectedValue(new ApiError(403, { type: 'https://beechcms.dev/problems/mfa-code-required' }))
    const { result } = renderFilled()

    await act(() => result.current.submit(submitEvent))

    expect(result.current).toMatchObject({ codeOpen: true, newPassword: 'new-password-22', formError: null })
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('clears a refusal when the current password is typed again', async () => {
    changePassword.mockRejectedValue(new ApiError(403, { type: 'https://beechcms.dev/problems/invalid-credentials' }))
    const { result } = renderFilled()

    await act(() => result.current.submit(submitEvent))
    const refusal = result.current.formError
    act(() => result.current.changeCurrentPassword('old-password-2'))

    expect(refusal).not.toBeNull()
    expect(result.current.formError).toBeNull()
  })
})
