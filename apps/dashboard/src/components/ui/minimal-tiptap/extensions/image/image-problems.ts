// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"
import type { ImageProblem } from "./image-uploads"

const REASON_KEYS = {
  type: "editor.imageProblem.type",
  size: "editor.imageProblem.size",
  empty: "editor.imageProblem.empty",
  unreadable: "editor.imageProblem.unreadable",
} as const

/** One line for each reason, with the files it applies to. */
export function describeImageProblems(problems: readonly ImageProblem[], t: TFunction, maxFileSize: number): string {
  const reasons = [...new Set(problems.map(({ reason }) => reason))]
  return reasons
    .map((reason) => {
      const names = problems.flatMap((problem) => (problem.reason === reason && problem.name ? [problem.name] : []))
      const label = t(REASON_KEYS[reason], { max: Math.floor(maxFileSize / 1024 / 1024) })
      return names.length > 0 ? `${names.join(", ")}: ${label}` : label
    })
    .join("\n")
}
