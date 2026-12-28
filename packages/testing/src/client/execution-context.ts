// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * `ExecutionContext` that keeps what is handed to `waitUntil`, so a test can run code that needs one
 * (the edge cache, the waitUntil-backed scheduler) and await the background work before asserting.
 */
export class CollectingExecutionContext {
  readonly props: Record<string, unknown> = {}
  private readonly pending: Promise<void>[] = []
  private readonly failures: unknown[] = []

  waitUntil(promise: Promise<unknown>): void {
    // Handled here so a rejection waits for `settle()` instead of failing whichever test is running.
    this.pending.push(promise.then(() => undefined, (reason: unknown) => { this.failures.push(reason) }))
  }

  passThroughOnException(): void {}

  /**
   * Resolves once everything collected has finished, including work registered while settling.
   * Throws an `AggregateError` when any of it rejected; a rejection is reported once.
   */
  async settle(): Promise<void> {
    // By index: a promise that registers more work grows the array while it is being drained.
    for (let index = 0; index < this.pending.length; index += 1) await this.pending[index]
    this.pending.length = 0

    const failures = this.failures.splice(0)
    if (failures.length > 0) {
      throw new AggregateError(failures, `waitUntil work rejected: ${failures.map(String).join('; ')}`)
    }
  }
}
