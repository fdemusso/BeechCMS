// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { AuthContext, useAuthSession } from "@/lib/auth-context"

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  return <AuthContext.Provider value={useAuthSession()}>{children}</AuthContext.Provider>
}
