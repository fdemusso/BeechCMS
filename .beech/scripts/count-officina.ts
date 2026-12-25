import { defineScript } from '@beechcms/cli/sdk'

// Read-only: entry count per seed, plus the stock of the tyres whose giacenza the import lowered.
export default defineScript(async (beech) => {
  const counts: Record<string, number> = {}
  for (const slug of ['clienti', 'veicoli', 'servizi', 'pneumatici', 'interventi', 'righe_intervento', 'deposito_pneumatici']) {
    counts[slug] = (await beech.content.list(slug as never, { limit: 1 })).total
  }
  const tyres = await beech.content.listAll('pneumatici' as never)
  const lowStock = tyres
    .map((tyre) => tyre.data as { descrizione: string; giacenza: number; scorta_minima: number })
    .filter((tyre) => tyre.giacenza <= tyre.scorta_minima)
    .map((tyre) => `${tyre.descrizione}: ${tyre.giacenza}/${tyre.scorta_minima}`)
  return { counts, lowStock }
})
