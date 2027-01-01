import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DefaultTheme, SiteConfig } from 'vitepress'
import { linkToPath, pageMeta, renderLlmsFull, renderLlmsTxt, toPlainMarkdown } from '../../scripts/lib/docs-markdown.mjs'
import { FRAMEWORKS, HOME_INTRO } from './theme/home'

const bash = (command: string) => `\`\`\`bash\n${command}\n\`\`\``

/** Plain Markdown of each theme component. A component used in a page and missing here fails the build. */
const COMPONENTS: Record<string, (props: Record<string, string>) => string> = {
  Flow: (props) =>
    [...props[':steps'].matchAll(/title: '([^']*)'(?:, detail: '([^']*)')?/g)]
      .map(([, title, detail], index) => `${index + 1}. ${title}${detail ? `: ${detail}` : ''}`)
      .join('\n'),
  FrameworkGrid: () => FRAMEWORKS.map(({ name, link }) => `- [${name}](${link})`).join('\n'),
  HomeHero: () => `# BeechCMS documentation\n\n${HOME_INTRO}\n\n${bash('npx @beechcms/cms@latest my-app')}`,
  // The prompt repeats the client SDK rules for a person to paste into a chat. An assistant can read the page itself.
  LlmPromptNode: () => 'Every query method, filter and result shape is in the [client SDK reference](/reference/client-sdk).',
  PackageManagerTabs: ({ command }) => bash(`npm install ${command}`),
  Shot: ({ name, alt }) => `![${alt}](/images/dashboard/${name}-light.webp)`,
}

function sidebarLinks(items: DefaultTheme.SidebarItem[]): string[] {
  return items.flatMap((item) => [...(item.link ? [item.link] : []), ...sidebarLinks(item.items ?? [])])
}

/** Writes the `.md` version of every page, `llms.txt` and `llms-full.txt` into the build output. */
export function writeLlmsFiles(config: SiteConfig<DefaultTheme.Config>, baseUrl: string) {
  const { srcDir, outDir, pages, site } = config
  const sources = new Map(pages.map((path) => [path, readFileSync(join(srcDir, path), 'utf-8')]))
  const markdown = new Map<string, string>()
  for (const [path, source] of sources) {
    const text = toPlainMarkdown(source, { path, baseUrl, components: COMPONENTS })
    markdown.set(path, text)
    mkdirSync(dirname(join(outDir, path)), { recursive: true })
    writeFileSync(join(outDir, path), text)
  }

  const isApi = (path: string) => path.startsWith('api/')
  const listed = new Set(['index.md'])
  const entry = (path: string) => {
    listed.add(path)
    const source = sources.get(path)
    if (source === undefined) throw new Error(`The sidebar links to ${path}, which is not a page`)
    return { path, ...pageMeta(source, path) }
  }

  // Same order as the site: one section for each item of the top menu, then whatever no sidebar lists.
  const nav = site.themeConfig.nav as DefaultTheme.NavItemWithLink[]
  const sidebar = site.themeConfig.sidebar as Record<string, DefaultTheme.SidebarItem[]>
  const guides = nav.map(({ text, link }) => ({
    title: text,
    pages: sidebarLinks(sidebar[link])
      .map(linkToPath)
      .filter((path) => !isApi(path) && !listed.has(path))
      .map(entry),
  }))
  const unlisted = pages.filter((path) => !isApi(path) && !listed.has(path))
  if (unlisted.length > 0) guides.push({ title: 'Other pages', pages: unlisted.map(entry) })

  const title = site.title
  const summary = HOME_INTRO
  writeFileSync(
    join(outDir, 'llms.txt'),
    renderLlmsTxt({
      title,
      summary,
      notes: [
        `Every page has a Markdown version: add \`.md\` to its address, or \`index.md\` if the address ends with a slash. All the guides are also in one file, [llms-full.txt](${new URL('llms-full.txt', baseUrl).href}).`,
      ],
      sections: [
        ...guides,
        {
          title: 'TypeScript API (TypeDoc)',
          intro: 'Generated from the source: the signature of every exported symbol. Each page lists the symbols of one package. These pages are not in llms-full.txt.',
          pages: pages.filter((path) => /^api\/(@beechcms\/[^/]+\/)?index\.md$/.test(path)).map(entry),
        },
      ],
      baseUrl,
    })
  )
  writeFileSync(
    join(outDir, 'llms-full.txt'),
    renderLlmsFull({
      title,
      summary,
      pages: guides.flatMap((section) => section.pages.map(({ path }) => ({ path, markdown: markdown.get(path)! }))),
      baseUrl,
    })
  )
}
