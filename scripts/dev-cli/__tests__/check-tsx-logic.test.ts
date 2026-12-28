import { describe, expect, it } from 'vitest'
import { compareWithBaseline, countViolations, findTsxLogic, shrinkBaseline } from '../../check-tsx-logic.mjs'

const COMPONENT_FILE = 'apps/dashboard/src/features/posts/components/post-card.tsx'
const HOOK_FILE = 'apps/dashboard/src/features/posts/hooks/use-post.tsx'
const LONG_BODY = Array.from({ length: 8 }, (_, index) => `  value += ${index}`).join('\n')

const rulesIn = (source: string, file = COMPONENT_FILE) =>
  findTsxLogic(source, file).map(({ rule, name }) => `${rule} ${name}`)

describe('findTsxLogic', () => {
  it.each([
    ['a query', 'const Card = () => { const q = useQuery({}); return <p /> }', 'L2 useQuery'],
    ['an rpc call', 'const Card = () => { rpc.api.content[":slug"].$get({}).then(show); return <p /> }', 'L2 rpc'],
    ['a hook', 'export function usePost() { return 1 }', 'L3 usePost'],
    ['a hook in a variable', 'export const usePost = () => 1', 'L3 usePost'],
    ['a long function that renders nothing', `function buildPayload(value) {\n${LONG_BODY}\n}`, 'L4 buildPayload'],
    ['an async action', 'const Card = () => { const save = async () => { try { go() } catch {} }; return <p /> }', 'L5 save'],
  ])('reports %s', (_case, source, violation) => {
    expect(rulesIn(source)).toEqual([violation])
  })

  it.each([
    ['local UI state', 'const Card = () => { const [open, setOpen] = useState(false); return <p>{open}</p> }'],
    ['a call to a custom hook', 'const Card = () => { const post = usePost(); return <p>{post}</p> }'],
    ['a short helper', 'const label = (post) => post.title'],
    ['a long function that renders', `function renderRow(value) {\n${LONG_BODY}\n  return <p />\n}`],
    ['a long component that renders nothing', `function Effects(value) {\n${LONG_BODY}\n  return null\n}`],
    ['a comment or a string', '// useQuery()\nconst text = "useQuery()"'],
  ])('ignores %s', (_case, source) => {
    expect(rulesIn(source)).toEqual([])
  })

  it('reports a .tsx file in a hooks folder', () => {
    expect(rulesIn('export const value = 1', HOOK_FILE)).toEqual(['L1 use-post.tsx'])
  })

  it('accepts an exception only when its comment gives a reason', () => {
    const hook = 'export const useOpen = () => 1'

    expect(rulesIn(`// tsx-logic-ok: UI state only\n${hook}`)).toEqual([])
    expect(rulesIn(`// tsx-logic-ok:\n${hook}`)).toEqual(['L3 useOpen'])
    expect(rulesIn('// tsx-logic-ok: context provider\nexport const value = 1', HOOK_FILE)).toEqual([])
  })
})

describe('baseline', () => {
  const query = { file: COMPONENT_FILE, line: 3, rule: 'L2', name: 'useQuery' }
  const baseline = countViolations([query])

  it('accepts a known violation that moved to another line', () => {
    expect(compareWithBaseline([{ ...query, line: 90 }], baseline)).toEqual({ added: [], fixed: [] })
  })

  it('reports a second occurrence of a known violation', () => {
    const { added } = compareWithBaseline([query, { ...query, line: 9 }], baseline)

    expect(added).toHaveLength(2)
  })

  it('reports a baseline entry whose violation is gone', () => {
    expect(compareWithBaseline([], baseline).fixed).toEqual(Object.keys(baseline))
  })

  it('shrinks without ever adding', () => {
    const counts = countViolations([{ ...query, name: 'fetch' }])

    expect(shrinkBaseline(baseline, counts)).toEqual({})
  })
})
