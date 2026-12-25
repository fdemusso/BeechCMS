import { defineScript } from '@beechcms/cli/sdk'

// Read-only: the test operator's assignments, with the derived active flag and the role's permissions.
export default defineScript(async (beech) => {
  type User = { id: string; email: string }
  const usersAnswer = (await beech.users.list()) as { users?: User[] } | User[]
  const users = Array.isArray(usersAnswer) ? usersAnswer : (usersAnswer.users ?? [])
  const user = users.find((candidate) => candidate.email === 'operatore.test@example.com')
  if (!user) throw new Error('operator not found')
  const answer = (await beech.users.assignments(user.id)) as { assignments: { scope: string; active: boolean; roleName: string; permissions: string[] }[] }
  return answer.assignments.map((row) => `${row.roleName} @ ${row.scope} active=${row.active} [${row.permissions.join(',')}]`)
})
