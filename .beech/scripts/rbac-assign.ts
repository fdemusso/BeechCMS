import { defineScript } from '@beechcms/cli/sdk'

// Assigns "Operatore banco" to the test operator on the remaining seeds. Every assignment waits as an intent.
export default defineScript(async (beech) => {
  type User = { id: string; email: string }
  type Role = { id: string; name: string }
  const usersAnswer = (await beech.users.list()) as { users?: User[] } | User[]
  const users = Array.isArray(usersAnswer) ? usersAnswer : (usersAnswer.users ?? [])
  const rolesAnswer = (await beech.roles.list()) as { roles?: Role[] } | Role[]
  const roles = Array.isArray(rolesAnswer) ? rolesAnswer : (rolesAnswer.roles ?? [])

  const user = users.find((candidate) => candidate.email === 'operatore.test@example.com')
  const role = roles.find((candidate) => candidate.name === 'Operatore banco')
  if (!user || !role) throw new Error(`missing: user=${Boolean(user)} role=${Boolean(role)}`)

  const outcomes: Record<string, string> = {}
  for (const scope of ['clienti', 'veicoli', 'righe_intervento', 'deposito_pneumatici']) {
    const outcome = await beech.assignments.create({ userId: user.id, roleId: role.id, scope })
    outcomes[scope] = outcome.kind
  }
  return { userId: user.id, outcomes }
})
