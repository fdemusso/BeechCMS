import { defineScript } from '@beechcms/cli/sdk'

// Probes the widget data sources on the workshop schema, then tries to save a dashboard home.
// Run: pnpm beech run home-officina --dry-run --json   (then without --dry-run)

const widget = (id: string, type: string, config: Record<string, unknown>, title?: string) => ({ id, type, config, ...(title ? { title } : {}) })

const LAYOUT = {
  version: 1,
  pages: [
    {
      id: 'page-officina',
      slug: 'officina',
      label: 'Officina',
      icon: 'LayoutDashboard',
      sections: [
        {
          id: 'sec-kpi',
          columnSpans: [4, 4, 4],
          columns: [
            { id: 'col-kpi-1', widgets: [widget('w-fatturato', 'core/stat', { seedSlug: 'interventi', formula: { op: 'sum', column: 'totale' }, window: 'all', label: 'Fatturato' })] },
            { id: 'col-kpi-2', widgets: [widget('w-lavorazione', 'core/stat', { seedSlug: 'interventi', formula: { op: 'countWhere', column: 'stato', value: 'in_lavorazione' }, window: 'all', label: 'In lavorazione' })] },
            { id: 'col-kpi-3', widgets: [widget('w-magazzino', 'core/stat', { seedSlug: 'pneumatici', formula: { op: 'sum', column: 'giacenza' }, window: 'all', label: 'Pneumatici a magazzino' })] },
          ],
        },
        {
          id: 'sec-operativo',
          columnSpans: [8, 4],
          columns: [
            { id: 'col-op-1', widgets: [widget('w-interventi', 'core/data-table', { seedSlug: 'interventi', columns: ['riferimento', 'data', 'stato', 'totale'], pageSize: 6, orderByColumn: 'data', orderDirection: 'DESC' }, 'Ultimi interventi')] },
            { id: 'col-op-2', widgets: [widget('w-stati', 'core/pie-chart', { seedSlug: 'interventi', column: 'stato', window: 'all', donut: true }, 'Interventi per stato')] },
          ],
        },
        {
          id: 'sec-magazzino',
          columnSpans: [6, 6],
          columns: [
            { id: 'col-mag-1', widgets: [widget('w-scorte', 'core/data-table', { seedSlug: 'pneumatici', columns: ['descrizione', 'giacenza', 'scorta_minima'], pageSize: 6, orderByColumn: 'giacenza', orderDirection: 'ASC' }, 'Pneumatici con meno scorte')] },
            { id: 'col-mag-2', widgets: [widget('w-andamento', 'core/bar-chart', { seedSlug: 'interventi', formula: { op: 'sum', column: 'totale' }, window: 'all', groupColumn: 'data' }, 'Fatturato per giorno')] },
          ],
        },
      ],
    },
  ],
}

export default defineScript(async (beech) => {
  const safe = async (label: string, run: () => Promise<unknown>) => {
    try { return { [label]: await run() } } catch (error) { return { [label]: `ERROR ${error instanceof Error ? error.message.slice(0, 200) : String(error)}` } }
  }

  const probes = Object.assign({},
    await safe('fatturato sum totale', () => beech.widgets.aggregate('interventi', { formula: { op: 'sum', column: 'totale' }, window: 'all' })),
    await safe('countWhere stato=in_lavorazione', () => beech.widgets.aggregate('interventi', { formula: { op: 'countWhere', column: 'stato', value: 'in_lavorazione' }, window: 'all' })),
    await safe('distribution stato', () => beech.widgets.distribution('interventi', { column: 'stato', window: 'all' })),
    await safe('timeseries per data', () => beech.widgets.timeseries('interventi', { valueColumn: 'totale', groupColumn: 'data', formula: 'sum', window: 'all' })),
    await safe('leaderboard giacenza asc', () => beech.widgets.leaderboard('pneumatici', { scoreColumn: 'giacenza', orderDir: 'asc', limit: 3 })),
  )

  const stored = (await beech.layout.get()) as { layout: unknown; updatedAt: number | null }
  const saved = await safe('layout.update', () => beech.layout.update(LAYOUT, { ifMatch: stored.updatedAt }))
  const after = await safe('layout dopo il salvataggio', async () => {
    const reread = (await beech.layout.get()) as { layout: { pages: { id: string; label: string }[] } | null; updatedAt: number | null }
    return { updatedAt: reread.updatedAt, pagine: reread.layout?.pages.map((page) => page.label) ?? null }
  })

  return { probes: Object.keys(probes), before: { updatedAt: stored.updatedAt, hadLayout: stored.layout !== null }, saved, after }
})
