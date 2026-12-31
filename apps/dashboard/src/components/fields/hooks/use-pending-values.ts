// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { createContext, use, useCallback, useEffect, useState } from "react"

type ReportPending = (change: 1 | -1) => void

/** Where the fields below report that their value is still on the way. The default ignores the reports. */
export const PendingValuesContext = createContext<ReportPending>(() => {})

/**
 * Tells the form around a field that its value is still on the way (an upload, a link being checked). The report is
 * withdrawn when the work ends or the field unmounts.
 */
export function useReportPendingValue(isPending: boolean): void {
  const report = use(PendingValuesContext)
  useEffect(() => {
    if (!isPending) return
    report(1)
    return () => report(-1)
  }, [isPending, report])
}

/** For the form: `hasPending` while a field that reads `report` from {@link PendingValuesContext} is still working. */
export function usePendingValues(): { hasPending: boolean; report: ReportPending } {
  const [count, setCount] = useState(0)
  const report = useCallback<ReportPending>((change) => setCount((current) => current + change), [])
  return { hasPending: count > 0, report }
}
