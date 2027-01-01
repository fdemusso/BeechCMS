// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach } from "vitest"
import { renderHook, act } from "@testing-library/react"
import type { ChangeEvent, FormEvent } from "react"

const mocked = vi.hoisted(() => ({
  navigate: vi.fn(),
  loginPost: vi.fn(),
  verifyPost: vi.fn(),
  setToken: vi.fn(),
  returnTo: null as string | null,
}))

vi.mock("react-router-dom", () => ({
  useNavigate: () => mocked.navigate,
  useSearchParams: () => [{ get: (key: string) => (key === "returnTo" ? mocked.returnTo : null) }],
}))

vi.mock("@/lib/rpc", () => ({
  rpc: { auth: { login: { $post: mocked.loginPost }, mfa: { verify: { $post: mocked.verifyPost } } } },
}))

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ setToken: mocked.setToken }),
}))

import { ApiError } from "@/lib/http/api-error"
import { useLoginForm, safeReturnTo } from "@/features/auth/components/login-form/use-login-form"

function loginResponse(body: { token: string; expiresIn: string } | { mfaRequired: true; challenge: string; expiresIn: string }) {
  return { json: async () => body }
}

const TEST_PASS = "x".repeat(10)

describe("useLoginForm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.returnTo = null
  })

  it("inizialmente form non valido, toggle password visibile funziona", () => {
    const { result } = renderHook(() => useLoginForm())
    expect(result.current.isFormValid).toBe(false)
    expect(result.current.isPasswordVisible).toBe(false)

    act(() => {
      result.current.togglePasswordVisibility()
    })
    expect(result.current.isPasswordVisible).toBe(true)
  })

  it("validazione: email richiesta / email invalida / password corta", async () => {
    const { result } = renderHook(() => useLoginForm())

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })
    expect(result.current.emailError).toContain("Email is required")

    act(() => {
      result.current.handleEmailChange({ target: { value: "not-an-email" } } as any)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as any)
    })
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })
    expect(result.current.emailError).toContain("Invalid email")

    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as any)
      result.current.handlePasswordChange({ target: { value: "123" } } as any)
    })
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })
    expect(result.current.passwordError).toContain("at least 8 characters")
  })

  it("submit successo: chiama setToken e naviga home", async () => {
    mocked.loginPost.mockResolvedValueOnce(loginResponse({ token: "jwt-token", expiresIn: "15m" }))

    const { result } = renderHook(() => useLoginForm())
    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as any)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as any)
    })

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })

    expect(mocked.loginPost).toHaveBeenCalledWith({ json: { email: "a@b.com", password: TEST_PASS } })
    expect(mocked.setToken).toHaveBeenCalledWith("jwt-token")
    expect(mocked.navigate).toHaveBeenCalledWith("/", { replace: true })
  })

  it("submit errore 401: mostra messaggio credenziali", async () => {
    mocked.loginPost.mockRejectedValueOnce(new ApiError(401, { error: "Invalid credentials" }))

    const { result } = renderHook(() => useLoginForm())
    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as any)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as any)
    })

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })

    expect(result.current.passwordError).toBe("Invalid email or password")
  })

  it("a 429 on a site without password reset only asks to wait", async () => {
    mocked.loginPost.mockRejectedValueOnce(new ApiError(429, { error: "Too many requests" }))
    const { result } = renderHook(() => useLoginForm({ isPasswordResetOff: true }))
    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as unknown as ChangeEvent<HTMLInputElement>)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as unknown as ChangeEvent<HTMLInputElement>)
    })

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>)
    })

    expect(result.current.passwordError).toBe("Too many sign-in attempts. Wait up to 15 minutes, then try again.")
  })

  it("a 429 on the password step points to waiting or resetting the password and stores no token", async () => {
    mocked.loginPost.mockRejectedValueOnce(new ApiError(429, { error: "Too many requests" }))
    const { result } = renderHook(() => useLoginForm())
    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as unknown as ChangeEvent<HTMLInputElement>)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as unknown as ChangeEvent<HTMLInputElement>)
    })

    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>)
    })

    expect(result.current.step).toBe("password")
    expect(result.current.passwordError).toBe("Too many sign-in attempts. Wait up to 15 minutes, or choose “Forgot your password?” to sign in now.")
    expect(mocked.setToken).not.toHaveBeenCalled()
  })

  type LoginHook = ReturnType<typeof renderHook<ReturnType<typeof useLoginForm>, unknown>>

  /** Signs in with a password until the server answers with a challenge, leaving the hook on the code step. */
  async function reachCodeStep(): Promise<LoginHook> {
    mocked.loginPost.mockResolvedValueOnce(loginResponse({ mfaRequired: true, challenge: "signed-challenge", expiresIn: "5m" }))
    const hook = renderHook(() => useLoginForm())
    act(() => {
      hook.result.current.handleEmailChange({ target: { value: "a@b.com" } } as unknown as ChangeEvent<HTMLInputElement>)
      hook.result.current.handlePasswordChange({ target: { value: TEST_PASS } } as unknown as ChangeEvent<HTMLInputElement>)
    })
    await act(async () => {
      await hook.result.current.handleSubmit({ preventDefault: vi.fn() } as unknown as FormEvent<HTMLFormElement>)
    })
    return hook
  }

  const submitCode = (hook: LoginHook) =>
    act(async () => {
      await hook.result.current.handleCodeSubmit()
    })

  it("a challenge body switches to the code step, clears the password and neither stores a token nor navigates", async () => {
    const { result } = await reachCodeStep()

    expect(result.current.step).toBe("code")
    expect(result.current.passwordValue).toBe("")
    expect(result.current.emailValue).toBe("a@b.com")
    expect(mocked.setToken).not.toHaveBeenCalled()
    expect(mocked.navigate).not.toHaveBeenCalled()
  })

  it("a code submit posts the challenge and the code, then stores the token and follows returnTo", async () => {
    mocked.returnTo = "/oauth/consent?client_id=beech-mcp-cli"
    mocked.verifyPost.mockResolvedValueOnce(loginResponse({ token: "mfa-token", expiresIn: "15m" }))
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("123456"))

    await submitCode(hook)

    expect(mocked.verifyPost).toHaveBeenCalledWith({ json: { challenge: "signed-challenge", code: "123456" } })
    expect(mocked.setToken).toHaveBeenCalledWith("mfa-token")
    expect(mocked.navigate).toHaveBeenCalledWith("/oauth/consent?client_id=beech-mcp-cli", { replace: true })
  })

  it("a 401 on verify keeps the code step, clears the code and sets the code error", async () => {
    mocked.verifyPost.mockRejectedValueOnce(new ApiError(401, { error: "Invalid code", code: "mfa_invalid" }))
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("123456"))

    await submitCode(hook)

    expect(hook.result.current.step).toBe("code")
    expect(hook.result.current.codeValue).toBe("")
    expect(hook.result.current.codeError).toBe("That code is wrong or your sign-in expired. Try again or start over.")
    expect(mocked.setToken).not.toHaveBeenCalled()
  })

  it("a 429 on verify returns to the password step and a following code submit posts nothing", async () => {
    mocked.verifyPost.mockRejectedValueOnce(new ApiError(429, { error: "Too many attempts" }))
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("123456"))
    await submitCode(hook)
    act(() => hook.result.current.handleCodeChange("654321"))

    await submitCode(hook)

    expect(hook.result.current.step).toBe("password")
    expect(hook.result.current.passwordError).toBe("Too many attempts. Wait a few minutes, then sign in again.")
    expect(mocked.verifyPost).toHaveBeenCalledTimes(1)
  })

  it("a 503 on verify sets the code error and stays on the code step", async () => {
    mocked.verifyPost.mockRejectedValueOnce(new ApiError(503, { error: "Unavailable", code: "mfa_unavailable" }))
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("123456"))

    await submitCode(hook)

    expect(hook.result.current.step).toBe("code")
    expect(hook.result.current.codeError).toBe("Two-factor sign-in is unavailable right now. Try again later.")
  })

  it("a code submit with fewer than 6 digits posts nothing", async () => {
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("12345"))

    await submitCode(hook)

    expect(mocked.verifyPost).not.toHaveBeenCalled()
  })

  it("start over returns to the password step, keeps the email and drops the challenge", async () => {
    const hook = await reachCodeStep()
    act(() => hook.result.current.handleCodeChange("123456"))

    act(() => hook.result.current.startOver())
    await submitCode(hook)

    expect(hook.result.current.step).toBe("password")
    expect(hook.result.current.emailValue).toBe("a@b.com")
    expect(hook.result.current.codeValue).toBe("")
    expect(mocked.verifyPost).not.toHaveBeenCalled()
  })

  it("navigates to a validated returnTo path after login", async () => {
    mocked.returnTo = "/oauth/consent?client_id=beech-mcp-cli"
    mocked.loginPost.mockResolvedValueOnce(loginResponse({ token: "jwt-token", expiresIn: "15m" }))

    const { result } = renderHook(() => useLoginForm())
    act(() => {
      result.current.handleEmailChange({ target: { value: "a@b.com" } } as any)
      result.current.handlePasswordChange({ target: { value: TEST_PASS } } as any)
    })
    await act(async () => {
      await result.current.handleSubmit({ preventDefault: vi.fn() } as any)
    })

    expect(mocked.navigate).toHaveBeenCalledWith("/oauth/consent?client_id=beech-mcp-cli", { replace: true })
  })
})

describe("safeReturnTo", () => {
  it("falls back to '/' for null, protocol-relative, and absolute URLs", () => {
    expect(safeReturnTo(null)).toBe("/")
    expect(safeReturnTo("//evil.tld")).toBe("/")
    expect(safeReturnTo("https://evil.tld")).toBe("/")
    expect(safeReturnTo("not-a-path")).toBe("/")
  })

  it("accepts a single-slash same-origin path", () => {
    expect(safeReturnTo("/oauth/consent?client_id=x")).toBe("/oauth/consent?client_id=x")
  })
})
