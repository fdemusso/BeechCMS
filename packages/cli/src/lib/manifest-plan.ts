// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import pc from 'picocolors'
import type { ManifestSeed } from '@beechcms/core/schema'
import { createControlPlane, type ControlPlane } from './control-plane.js'
import { CliError } from './d1-context.js'
import { DEFAULT_MANIFEST_PATH, loadManifest } from './manifest-loader.js'
import { orderSeedsForApply } from './manifest-order.js'

/** The manifest's seeds in the order they can be applied, and the API they are planned against. */
export interface ManifestPlanTarget {
  ordered: ManifestSeed[]
  controlPlane: ControlPlane
}

/**
 * The opening steps of `schema plan` and `schema apply`: loads the manifest, orders its seeds by
 * relation, connects to the control plane and prints what is planned against what.
 *
 * @throws CliError when the seeds' relations form a cycle, which no order can satisfy.
 */
export async function openManifestPlan(args: { manifest?: string; apiUrl?: string }): Promise<ManifestPlanTarget> {
  const manifestPath = args.manifest ?? DEFAULT_MANIFEST_PATH
  const manifest = await loadManifest(manifestPath)
  const { ordered, cycles } = orderSeedsForApply(manifest.seeds)

  if (cycles.length > 0) {
    throw new CliError(
      `Relation cycle in ${manifestPath}: ${cycles.map(cycle => cycle.join(' → ')).join('; ')}.`,
      'Apply one of these seeds without its relation branch first, then add the branch and apply again.',
    )
  }

  const controlPlane = createControlPlane({ apiUrl: args.apiUrl })
  console.log(pc.cyan(`\n  Plan for ${manifestPath} against ${controlPlane.baseUrl}\n`))
  return { ordered, controlPlane }
}
