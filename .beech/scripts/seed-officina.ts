import { defineScript } from '@beechcms/cli/sdk'

// Demo data for "Michele Luce Service Gomme". All people, plates and tax ids are invented.
// Run: pnpm beech run seed-officina --dry-run --json   (then without --dry-run)
//
// Notes on the data model this script depends on:
// - Entry fields are sent flat; `tags` branches take an array of strings, even single-choice ones.
// - `slug` is generated from the display-name branch, so a duplicate plate or reference answers 409.
// - Stock is NOT decremented by the engine: the script lowers `pneumatici.giacenza` for every tyre line.
// - `totale_riga` = qty * unit price * (1 - discount%) * (1 + VAT%); `interventi.totale` is the sum of its lines.

type Id = string | null

export default defineScript(async (beech, { log }) => {
  let dryCounter = 0
  const pendingKeys: string[] = []

  // Idempotent: an entry that already exists (same display name) is reused, so a half-finished run can be repeated.
  const DISPLAY: Record<string, string> = {
    servizi: 'nome', pneumatici: 'descrizione', clienti: 'nominativo', veicoli: 'targa',
    interventi: 'riferimento', deposito_pneumatici: 'descrizione',
  }
  type Existing = { id: string; data: Record<string, unknown> }
  const existingCache = new Map<string, Existing[]>()
  async function existing(slug: string): Promise<Existing[]> {
    if (!existingCache.has(slug)) {
      const items = await beech.content.listAll(slug as never)
      existingCache.set(slug, items.map((item) => ({ id: item.id, data: item.data as Record<string, unknown> })))
    }
    return existingCache.get(slug) as Existing[]
  }

  /** Creates one entry and returns its id; reuses a match; a dry run has no id, so it returns a placeholder. */
  async function create(slug: string, key: string, body: Record<string, unknown>, match?: (data: Record<string, unknown>) => boolean): Promise<Id> {
    const alias = DISPLAY[slug]
    const found = (await existing(slug)).find((entry) => (match ? match(entry.data) : entry.data[alias] === body[alias]))
    if (found) return found.id
    const outcome = await beech.content.create(slug as never, { status: 'published', ...body } as never)
    if (outcome.kind === 'executed') return (outcome.data as { id: string }).id
    if (outcome.kind === 'dry-run') return `dry-run-${slug}-${++dryCounter}`
    pendingKeys.push(`${slug}:${key}`)
    return null
  }

  const money = (value: number) => Math.round(value * 100) / 100

  // ── servizi ──────────────────────────────────────────────────────────────
  const servizi = {
    montaggio: { nome: 'Montaggio e equilibratura 4 ruote', categoria: ['montaggio'], prezzo_base: 40, durata_minuti: 60 },
    stagionale: { nome: 'Cambio gomme stagionale', categoria: ['stagionale'], prezzo_base: 30, durata_minuti: 45 },
    equilibratura: { nome: 'Equilibratura singola', categoria: ['equilibratura'], prezzo_base: 8, durata_minuti: 10 },
    convergenza: { nome: 'Convergenza', categoria: ['convergenza'], prezzo_base: 50, durata_minuti: 45 },
    foratura: { nome: 'Riparazione foratura', categoria: ['riparazione'], prezzo_base: 15, durata_minuti: 20 },
    tpms: { nome: 'Sostituzione valvola TPMS', categoria: ['altro'], prezzo_base: 12, durata_minuti: 10 },
    smaltimento: { nome: 'Smaltimento pneumatico', categoria: ['altro'], prezzo_base: 3, durata_minuti: 5 },
    deposito: { nome: 'Deposito stagionale 4 pneumatici', categoria: ['stagionale'], prezzo_base: 40, durata_minuti: 10 },
  } as const
  const servizioId: Record<string, Id> = {}
  for (const [key, servizio] of Object.entries(servizi)) {
    servizioId[key] = await create('servizi', key, { ...servizio, attivo: true })
  }

  // ── pneumatici (inventario) ──────────────────────────────────────────────
  const pneumatici = {
    pilotSport: { descrizione: 'Michelin Pilot Sport 5 225/45 R17 94Y', marca: 'Michelin', modello: 'Pilot Sport 5', larghezza: 225, spalla: 45, cerchio: 17, indice_carico: '94', indice_velocita: 'Y', stagione: ['estivo'], giacenza: 8, prezzo_acquisto: 118, prezzo_vendita: 162 },
    crossClimate: { descrizione: 'Michelin CrossClimate 2 205/55 R16 94V', marca: 'Michelin', modello: 'CrossClimate 2', larghezza: 205, spalla: 55, cerchio: 16, indice_carico: '94', indice_velocita: 'V', stagione: ['4stagioni'], giacenza: 8, prezzo_acquisto: 96, prezzo_vendita: 134 },
    cinturato: { descrizione: 'Pirelli Cinturato P7 205/55 R16 91V', marca: 'Pirelli', modello: 'Cinturato P7', larghezza: 205, spalla: 55, cerchio: 16, indice_carico: '91', indice_velocita: 'V', stagione: ['estivo'], giacenza: 12, prezzo_acquisto: 82, prezzo_vendita: 115 },
    blizzak: { descrizione: 'Bridgestone Blizzak LM005 205/55 R16 91H', marca: 'Bridgestone', modello: 'Blizzak LM005', larghezza: 205, spalla: 55, cerchio: 16, indice_carico: '91', indice_velocita: 'H', stagione: ['invernale'], giacenza: 16, prezzo_acquisto: 88, prezzo_vendita: 124 },
    winterContact: { descrizione: 'Continental WinterContact TS 870 185/65 R15 88T', marca: 'Continental', modello: 'WinterContact TS 870', larghezza: 185, spalla: 65, cerchio: 15, indice_carico: '88', indice_velocita: 'T', stagione: ['invernale'], giacenza: 2, prezzo_acquisto: 64, prezzo_vendita: 91 },
    vector4s: { descrizione: 'Goodyear Vector 4Seasons Gen-3 185/65 R15 92V', marca: 'Goodyear', modello: 'Vector 4Seasons Gen-3', larghezza: 185, spalla: 65, cerchio: 15, indice_carico: '92', indice_velocita: 'V', stagione: ['4stagioni'], giacenza: 7, prezzo_acquisto: 70, prezzo_vendita: 99 },
    kinergy: { descrizione: 'Hankook Kinergy 4S2 175/65 R15 84H', marca: 'Hankook', modello: 'Kinergy 4S2', larghezza: 175, spalla: 65, cerchio: 15, indice_carico: '84', indice_velocita: 'H', stagione: ['4stagioni'], giacenza: 9, prezzo_acquisto: 58, prezzo_vendita: 82 },
    nblue: { descrizione: "Nexen N'Blue HD Plus 195/55 R16 87V", marca: 'Nexen', modello: "N'Blue HD Plus", larghezza: 195, spalla: 55, cerchio: 16, indice_carico: '87', indice_velocita: 'V', stagione: ['estivo'], giacenza: 10, prezzo_acquisto: 55, prezzo_vendita: 78 },
    agilis: { descrizione: 'Michelin Agilis CrossClimate 235/65 R16C 121/119R', marca: 'Michelin', modello: 'Agilis CrossClimate', larghezza: 235, spalla: 65, cerchio: 16, indice_carico: '121/119', indice_velocita: 'R', stagione: ['4stagioni'], giacenza: 6, prezzo_acquisto: 128, prezzo_vendita: 176 },
    vanContact: { descrizione: 'Continental VanContact 4Season 225/75 R16C 118/116R', marca: 'Continental', modello: 'VanContact 4Season', larghezza: 225, spalla: 75, cerchio: 16, indice_carico: '118/116', indice_velocita: 'R', stagione: ['4stagioni'], giacenza: 4, prezzo_acquisto: 119, prezzo_vendita: 165 },
    powergy: { descrizione: 'Pirelli Powergy 225/45 R17 94Y', marca: 'Pirelli', modello: 'Powergy', larghezza: 225, spalla: 45, cerchio: 17, indice_carico: '94', indice_velocita: 'Y', stagione: ['estivo'], giacenza: 6, prezzo_acquisto: 92, prezzo_vendita: 128 },
    krisalp: { descrizione: 'Kleber Krisalp HP3 175/65 R15 84T', marca: 'Kleber', modello: 'Krisalp HP3', larghezza: 175, spalla: 65, cerchio: 15, indice_carico: '84', indice_velocita: 'T', stagione: ['invernale'], giacenza: 10, prezzo_acquisto: 49, prezzo_vendita: 71 },
  } as const
  type TyreKey = keyof typeof pneumatici
  const pneumaticoId: Record<string, Id> = {}
  const stock: Record<string, number> = {}
  for (const [key, tyre] of Object.entries(pneumatici)) {
    stock[key] = tyre.giacenza
    pneumaticoId[key] = await create('pneumatici', key, { ...tyre, runflat: false, scorta_minima: 4, ubicazione: 'Magazzino principale' })
  }

  // ── clienti ──────────────────────────────────────────────────────────────
  const clienti = {
    bianchi: { nominativo: 'Marco Bianchi', tipo: ['privato'], telefono: '333 1234567', email: 'marco.bianchi@example.com', codice_fiscale: 'BNCMRC80A01H501Z', indirizzo: [{ via: 'Via Roma 12', citta: 'Napoli', cap: '80100' }], consenso_marketing: true, cliente_dal: '2022-03-14' },
    ferri: { nominativo: 'Giulia Ferri', tipo: ['privato'], telefono: '347 9876543', email: 'giulia.ferri@example.com', indirizzo: [{ via: 'Corso Umberto 88', citta: 'Napoli', cap: '80138' }], consenso_marketing: true, cliente_dal: '2023-06-02' },
    romano: { nominativo: 'Luca Romano', tipo: ['privato'], telefono: '320 5551122', email: 'luca.romano@example.com', consenso_marketing: false, cliente_dal: '2024-01-20' },
    esposito: { nominativo: 'Trasporti Esposito S.r.l.', tipo: ['azienda'], telefono: '081 5550101', email: 'officina@trasportiesposito.example.com', partita_iva: '12345678903', indirizzo: [{ via: 'Zona Industriale ASI 4', citta: 'Caivano', cap: '80023' }], consenso_marketing: false, cliente_dal: '2021-09-10' },
    greco: { nominativo: 'Edilizia Greco S.n.c.', tipo: ['flotta'], telefono: '081 5550202', email: 'amministrazione@ediliziagreco.example.com', partita_iva: '98765432109', indirizzo: [{ via: 'Via dei Fabbri 31', citta: 'Afragola', cap: '80021' }], consenso_marketing: false, cliente_dal: '2022-11-05' },
    conti: { nominativo: 'Anna Conti', tipo: ['privato'], telefono: '339 4443322', email: 'anna.conti@example.com', consenso_marketing: true, cliente_dal: '2025-02-18' },
  } as const
  const clienteId: Record<string, Id> = {}
  for (const [key, cliente] of Object.entries(clienti)) {
    clienteId[key] = await create('clienti', key, { ...cliente })
  }

  // ── veicoli ──────────────────────────────────────────────────────────────
  const veicoli = {
    panda: { targa: 'FA123BC', marca: 'Fiat', modello: 'Panda', anno: 2019, alimentazione: ['benzina'], misura_pneumatici_std: '175/65 R15', scadenza_revisione: '2027-03-31', proprietario: 'bianchi' },
    golf: { targa: 'GH456JK', marca: 'Volkswagen', modello: 'Golf', anno: 2018, alimentazione: ['diesel'], misura_pneumatici_std: '205/55 R16', scadenza_revisione: '2026-12-15', proprietario: 'ferri' },
    yaris: { targa: 'EB789LM', marca: 'Toyota', modello: 'Yaris', anno: 2021, alimentazione: ['ibrida'], misura_pneumatici_std: '185/65 R15', scadenza_revisione: '2027-07-20', proprietario: 'ferri' },
    clio: { targa: 'FZ321NP', marca: 'Renault', modello: 'Clio', anno: 2017, alimentazione: ['gpl'], misura_pneumatici_std: '195/55 R16', scadenza_revisione: '2026-11-30', proprietario: 'romano' },
    transit: { targa: 'GC654QR', marca: 'Ford', modello: 'Transit', anno: 2020, alimentazione: ['diesel'], misura_pneumatici_std: '235/65 R16C', scadenza_revisione: '2027-02-28', proprietario: 'esposito' },
    daily: { targa: 'GD987ST', marca: 'Iveco', modello: 'Daily', anno: 2019, alimentazione: ['diesel'], misura_pneumatici_std: '225/75 R16C', scadenza_revisione: '2026-12-31', proprietario: 'esposito' },
    ducato: { targa: 'FY246UV', marca: 'Fiat', modello: 'Ducato', anno: 2018, alimentazione: ['diesel'], misura_pneumatici_std: '225/75 R16C', scadenza_revisione: '2027-05-10', proprietario: 'greco' },
    serie1: { targa: 'EZ135WX', marca: 'BMW', modello: 'Serie 1', anno: 2020, alimentazione: ['benzina'], misura_pneumatici_std: '225/45 R17', scadenza_revisione: '2027-09-05', proprietario: 'conti' },
  } as const
  type CarKey = keyof typeof veicoli
  const veicoloId: Record<string, Id> = {}
  for (const [key, { proprietario, ...car }] of Object.entries(veicoli)) {
    const owner = clienteId[proprietario]
    if (owner === null) { log(`skipped veicolo ${key}: owner is pending approval`); continue }
    veicoloId[key] = await create('veicoli', key, { ...car, proprietario: owner })
  }

  // ── interventi + righe ───────────────────────────────────────────────────
  type Line =
    | { servizio: keyof typeof servizi; quantita: number; sconto?: number }
    | { pneumatico: TyreKey; quantita: number; sconto?: number }
  const interventi: {
    riferimento: string; data: string; stato: string; veicolo: CarKey; cliente: keyof typeof clienti
    km: number; pagato: boolean; righe: Line[]
  }[] = [
    { riferimento: '2026-0101', data: '2026-10-28T09:30:00Z', stato: 'consegnato', veicolo: 'panda', cliente: 'bianchi', km: 84200, pagato: true,
      righe: [{ pneumatico: 'krisalp', quantita: 4 }, { servizio: 'montaggio', quantita: 1 }, { servizio: 'smaltimento', quantita: 4 }] },
    { riferimento: '2026-0102', data: '2026-11-05T15:00:00Z', stato: 'consegnato', veicolo: 'golf', cliente: 'ferri', km: 112450, pagato: true,
      righe: [{ pneumatico: 'crossClimate', quantita: 4, sconto: 5 }, { servizio: 'montaggio', quantita: 1 }, { servizio: 'convergenza', quantita: 1 }] },
    { riferimento: '2026-0103', data: '2026-11-12T08:00:00Z', stato: 'pronto', veicolo: 'transit', cliente: 'esposito', km: 98300, pagato: false,
      righe: [{ pneumatico: 'agilis', quantita: 2 }, { servizio: 'montaggio', quantita: 1 }, { servizio: 'tpms', quantita: 2 }] },
    { riferimento: '2026-0104', data: '2026-11-18T10:15:00Z', stato: 'in_lavorazione', veicolo: 'serie1', cliente: 'conti', km: 61800, pagato: false,
      righe: [{ pneumatico: 'powergy', quantita: 2 }, { servizio: 'equilibratura', quantita: 2 }, { servizio: 'tpms', quantita: 2 }] },
    { riferimento: '2026-0105', data: '2026-11-24T09:00:00Z', stato: 'prenotato', veicolo: 'clio', cliente: 'romano', km: 143900, pagato: false,
      righe: [{ servizio: 'stagionale', quantita: 1 }] },
    { riferimento: '2026-0106', data: '2026-11-19T17:20:00Z', stato: 'consegnato', veicolo: 'yaris', cliente: 'ferri', km: 38700, pagato: true,
      righe: [{ servizio: 'foratura', quantita: 1 }] },
  ]
  const IVA = 22
  const totals: Record<string, number> = {}

  for (const intervento of interventi) {
    const veicolo = veicoloId[intervento.veicolo]
    const cliente = clienteId[intervento.cliente]
    if (!veicolo || !cliente) { log(`skipped intervento ${intervento.riferimento}: dependency pending`); continue }

    const priced = intervento.righe.map((line) => {
      const sconto = line.sconto ?? 0
      if ('servizio' in line) {
        const servizio = servizi[line.servizio]
        const totale = money(line.quantita * servizio.prezzo_base * (1 - sconto / 100) * (1 + IVA / 100))
        return { line, tipo: 'servizio', descrizione: servizio.nome, unitario: servizio.prezzo_base, sconto, totale }
      }
      const tyre = pneumatici[line.pneumatico]
      const totale = money(line.quantita * tyre.prezzo_vendita * (1 - sconto / 100) * (1 + IVA / 100))
      return { line, tipo: 'pneumatico', descrizione: tyre.descrizione, unitario: tyre.prezzo_vendita, sconto, totale }
    })
    const totale = money(priced.reduce((sum, row) => sum + row.totale, 0))
    totals[intervento.riferimento] = totale

    const interventoId = await create('interventi', intervento.riferimento, {
      riferimento: intervento.riferimento, data: intervento.data, stato: [intervento.stato], veicolo, cliente,
      km: intervento.km, totale, pagato: intervento.pagato,
    })
    if (!interventoId) continue

    let index = 0
    for (const row of priced) {
      index += 1
      const link: Record<string, unknown> = {}
      if ('servizio' in row.line) link.servizio = servizioId[row.line.servizio]
      else link.pneumatico = pneumaticoId[row.line.pneumatico]
      // Slugs are cut to 15 characters by the engine, so the explicit one stays short and unique per line.
      await create('righe_intervento', `${intervento.riferimento}-${index}`, {
        slug: `r${intervento.riferimento.slice(-4)}-${index}`,
        descrizione: row.descrizione, intervento: interventoId, tipo: [row.tipo], ...link,
        quantita: row.line.quantita, prezzo_unitario: row.unitario, sconto_percentuale: row.sconto,
        iva_percentuale: IVA, totale_riga: row.totale,
      }, (data) => data.descrizione === row.descrizione && JSON.stringify(data.intervento ?? '').includes(interventoId))
      if ('pneumatico' in row.line && intervento.stato !== 'prenotato') {
        stock[row.line.pneumatico] -= row.line.quantita
      }
    }
  }

  // ── magazzino: scarico dei pneumatici montati ────────────────────────────
  const stockUpdates: Record<string, number> = {}
  for (const [key, tyre] of Object.entries(pneumatici)) {
    const id = pneumaticoId[key]
    if (id && stock[key] !== tyre.giacenza) {
      await beech.content.update('pneumatici' as never, id, { giacenza: stock[key] } as never)
      stockUpdates[tyre.descrizione] = stock[key]
    }
  }

  // ── deposito stagionale ──────────────────────────────────────────────────
  const depositi = [
    { descrizione: 'Panda Bianchi: 4 estivi 175/65 R15', cliente: 'bianchi', veicolo: 'panda', stagione: ['estivo'], quantita: 4, battistrada: 5.5, usura: ['buono'], posizione: 'Scaffale B3', data: '2026-10-28' },
    { descrizione: 'Golf Ferri: 4 estivi 205/55 R16', cliente: 'ferri', veicolo: 'golf', stagione: ['estivo'], quantita: 4, battistrada: 4.0, usura: ['buono'], posizione: 'Scaffale B4', data: '2026-11-05' },
    { descrizione: 'Serie 1 Conti: 4 estivi 225/45 R17', cliente: 'conti', veicolo: 'serie1', stagione: ['estivo'], quantita: 4, battistrada: 2.8, usura: ['da_controllare'], posizione: 'Scaffale C1', data: '2026-11-18' },
  ]
  for (const deposito of depositi) {
    const cliente = clienteId[deposito.cliente]
    const veicolo = veicoloId[deposito.veicolo]
    if (!cliente) continue
    await create('deposito_pneumatici', deposito.descrizione, {
      descrizione: deposito.descrizione, cliente, ...(veicolo ? { veicolo } : {}),
      stagione: deposito.stagione, quantita: deposito.quantita, profondita_battistrada_mm: deposito.battistrada,
      stato_usura: deposito.usura, posizione_magazzino: deposito.posizione, data_deposito: deposito.data, in_deposito: true,
    })
  }

  return {
    created: {
      servizi: Object.keys(servizi).length, pneumatici: Object.keys(pneumatici).length, clienti: Object.keys(clienti).length,
      veicoli: Object.keys(veicoloId).length, interventi: Object.keys(totals).length, deposito_pneumatici: depositi.length,
    },
    totaliInterventi: totals,
    giacenzeAggiornate: stockUpdates,
    pending: pendingKeys,
  }
})
