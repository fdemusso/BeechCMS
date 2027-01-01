// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

export type CronPreset = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'advanced'

/** What the schedule controls show for an expression; one that no preset can write reads as `advanced`. */
export function parseCronToState(cron: string) {
  if (!cron.trim()) {
    return { preset: 'advanced' as CronPreset, hour: '09', minute: '00', dayOfWeek: '1', dayOfMonth: '1' }
  }
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) {
    return { preset: 'advanced' as CronPreset, hour: '09', minute: '00', dayOfWeek: '1', dayOfMonth: '1' }
  }
  const [min, hr, dom, mon, dow] = parts

  if (min === '0' && hr === '*' && dom === '*' && mon === '*' && dow === '*') {
    return { preset: 'hourly' as CronPreset, hour: '00', minute: '00', dayOfWeek: '1', dayOfMonth: '1' }
  }

  const isNumericMin = /^\d+$/.test(min)
  const isNumericHr = /^\d+$/.test(hr)
  const paddedMin = isNumericMin ? min.padStart(2, '0') : '00'
  const paddedHr = isNumericHr ? hr.padStart(2, '0') : '09'

  if (isNumericMin && isNumericHr && dom === '*' && mon === '*' && dow === '*') {
    return { preset: 'daily' as CronPreset, hour: paddedHr, minute: paddedMin, dayOfWeek: '1', dayOfMonth: '1' }
  }

  if (isNumericMin && isNumericHr && dom === '*' && mon === '*' && /^\d+$/.test(dow)) {
    return { preset: 'weekly' as CronPreset, hour: paddedHr, minute: paddedMin, dayOfWeek: dow, dayOfMonth: '1' }
  }

  if (isNumericMin && isNumericHr && /^\d+$/.test(dom) && mon === '*' && dow === '*') {
    return { preset: 'monthly' as CronPreset, hour: paddedHr, minute: paddedMin, dayOfWeek: '1', dayOfMonth: dom }
  }

  return { preset: 'advanced' as CronPreset, hour: paddedHr, minute: paddedMin, dayOfWeek: '1', dayOfMonth: '1' }
}

export type CronState = ReturnType<typeof parseCronToState>

/** Cron expression of a preset; `null` for the advanced mode, where the user writes it. */
export function buildCron({ preset, hour, minute, dayOfWeek, dayOfMonth }: CronState): string | null {
  const time = `${Number(minute)} ${Number(hour)}`
  switch (preset) {
    case 'hourly':
      return '0 * * * *'
    case 'daily':
      return `${time} * * *`
    case 'weekly':
      return `${time} * * ${dayOfWeek}`
    case 'monthly':
      return `${time} ${dayOfMonth} * *`
    case 'advanced':
      return null
  }
}
