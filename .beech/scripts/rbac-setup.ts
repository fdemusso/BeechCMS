import { defineScript } from '@beechcms/cli/sdk'

// Creates the workshop roles (idempotent by name) and invites one test operator. Role creation needs no approval.
export default defineScript(async (beech) => {
  type Role = { id: string; name: string; permissions?: string[] }
  const listed = (await beech.roles.list()) as unknown
  const roles: Role[] = Array.isArray(listed) ? (listed as Role[]) : ((listed as { roles: Role[] }).roles ?? [])

  const wanted = [
    { name: 'Operatore banco', description: 'Registra clienti, veicoli e interventi. Non può cancellare.', icon: 'Wrench', permissions: ['content:read', 'content:create', 'content:update'] },
    { name: 'Magazziniere', description: 'Gestisce inventario e deposito pneumatici. Non può cancellare.', icon: 'Package', permissions: ['content:read', 'content:create', 'content:update'] },
  ]

  const roleIds: Record<string, string> = {}
  const created: string[] = []
  for (const role of wanted) {
    const existing = roles.find((candidate) => candidate.name === role.name)
    if (existing) { roleIds[role.name] = existing.id; continue }
    const outcome = await beech.roles.create(role)
    if (outcome.kind !== 'executed') throw new Error(`roles.create ${role.name}: ${outcome.kind}`)
    roleIds[role.name] = (outcome.data as { id: string }).id
    created.push(role.name)
  }

  let invitation: unknown
  try {
    const outcome = await beech.invitations.create({ email: 'operatore.test@example.com', roleId: roleIds['Operatore banco'], scope: 'interventi', locale: 'it' })
    invitation = outcome.kind === 'executed' ? outcome.data : outcome.kind
  } catch (error) {
    invitation = `ERROR ${error instanceof Error ? error.message.slice(0, 200) : String(error)}`
  }
  return { roleIds, created, invitation }
})
