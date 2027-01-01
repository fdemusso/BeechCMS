// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * The right side of an `IN` over a list of values. D1 allows 100 bound parameters per statement, so the
 * whole list is one parameter, built with {@link valueListParam}, whatever its length.
 */
export const VALUE_LIST_SQL = '(SELECT value FROM json_each(?))'

/** The parameter {@link VALUE_LIST_SQL} reads. */
export function valueListParam(values: readonly (string | number | boolean)[]): string {
  return JSON.stringify(values)
}
