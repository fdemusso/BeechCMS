import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vitepress'
import { writeLlmsFiles } from './llms'

/**
 * Public documentation base URL for AI prompts and external references.
 * The docs are served from the root of docs.beechcms.com (GitHub Pages custom domain).
 * DOCS_BASE_URL and DOCS_BASE_PATH override the two values at build time.
 */
export const DOCS_BASE_URL = process.env.DOCS_BASE_URL || 'https://docs.beechcms.com/'
export const DOCS_BASE_PATH = process.env.DOCS_BASE_PATH || '/'

/** Date of the commit that is being built. */
const commitDate = () => execFileSync('git', ['log', '-1', '--format=%cI'], { encoding: 'utf-8' }).trim()

export default defineConfig({
  title: "BeechCMS",
  base: DOCS_BASE_PATH,
  // GitHub Pages serves /page from page.html, so old links with .html still open the same file.
  cleanUrls: true,
  // Dates come from Git: a build needs the full history (`fetch-depth: 0` in the workflows).
  lastUpdated: true,
  sitemap: {
    hostname: DOCS_BASE_URL,
    // The build regenerates docs/api, so a page can exist before it is committed. Its source is the commit being built.
    transformItems: (items) => {
      const fallback = items.some((item) => !item.lastmod) ? commitDate() : undefined
      return items.map((item) => ({ ...item, lastmod: item.lastmod ?? fallback }))
    },
  },
  transformPageData: (pageData) => {
    // No commit, no date: the theme cannot format NaN.
    if (Number.isNaN(pageData.lastUpdated)) pageData.lastUpdated = undefined
    const packageName = pageData.relativePath.match(/^api\/(@beechcms\/[\w-]+)\/[\w-]+\//)?.[1]
    if (packageName) {
      const symbol = pageData.title.replaceAll('~', '').replace(/(<|&lt;).*$/, '')
      pageData.description = `${symbol}. Signature and description from the source of ${packageName}.`
    }
  },
  description: "Documentation of BeechCMS, a headless CMS for Cloudflare Workers, D1 and R2",
  lang: 'en-US',
  srcExclude: ['Sprints/**', 'personal/**', 'examples/**', 'ci/**'],
  ignoreDeadLinks: [
    /^https?:\/\/localhost/,
  ],
  // The page hash map and the site data go in one cached script instead of inside every page.
  metaChunk: true,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${DOCS_BASE_PATH.endsWith('/') ? DOCS_BASE_PATH : `${DOCS_BASE_PATH}/`}images/BeechLogo.svg` }]
  ],
  vite: {
    build: {
      target: 'esnext'
    },
    esbuild: {
      target: 'esnext'
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'esnext'
      }
    }
  },
  buildEnd: (siteConfig) => writeLlmsFiles(siteConfig, DOCS_BASE_URL),
  transformHead: ({ page }) => {
    if (page === '404.md') return []
    const path = page.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '')
    return [
      ['link', { rel: 'canonical', href: new URL(path, DOCS_BASE_URL).href }],
      ['link', { rel: 'alternate', type: 'text/markdown', href: new URL(page, DOCS_BASE_URL).href }],
    ]
  },
  // Cloudflare rewrites every address in an HTML page to "[email protected]", code samples included. These comments turn
  // that off for the whole body. They sit outside #app, so Vue does not see them.
  transformHtml: (html) =>
    html.replace('<body>', '<body><!--email_off-->').replace(/<\/body>(?![^]*<\/body>)/, '<!--/email_off--></body>'),
  markdown: {
    config: (md) => {
      // Templates such as `{{today}}` in inline code are text to show, not Vue expressions.
      const renderInlineCode = md.renderer.rules.code_inline!
      md.renderer.rules.code_inline = (tokens, index, options, env, self) => {
        tokens[index].attrSet('v-pre', '')
        return renderInlineCode(tokens, index, options, env, self)
      }
      // The frame scrolls, not the table: a scrolling table no longer stretches its columns to the full width.
      md.renderer.rules.table_open = () => '<div class="table-frame" tabindex="0"><table>\n'
      md.renderer.rules.table_close = () => '</table></div>\n'
    },
  },

  themeConfig: {
    docsBaseUrl: DOCS_BASE_URL,
    outline: {
      level: [2, 3],
      label: 'On this page'
    },
    logo: {
      light: '/images/LightBeech.svg',
      dark: '/images/DarkBeech.svg',
      alt: 'BeechCMS'
    },
    siteTitle: 'BeechCMS',
    search: {
      provider: 'local'
    },
    nav: [
      { text: 'Start', link: '/start/' },
      { text: 'Build', link: '/build/' },
      { text: 'Manage', link: '/manage/' },
      { text: 'How it works', link: '/features/' },
      { text: 'Reference', link: '/reference/' },
      { text: 'Contribute', link: '/resources/' }
    ],
    sidebar: {
      '/start/': [
        {
          text: 'Get started',
          items: [
            { text: 'Overview', link: '/start/' },
            { text: 'Build your first project', link: '/start/first-project' },
            { text: 'Connect an AI assistant', link: '/start/mcp' }
          ]
        },
        {
          text: 'Connect a framework',
          items: [
            { text: 'React', link: '/start/frameworks/react' },
            { text: 'Next.js', link: '/start/frameworks/nextjs' },
            { text: 'Astro', link: '/start/frameworks/astro' },
            { text: 'Vue', link: '/start/frameworks/vue' },
            { text: 'Nuxt', link: '/start/frameworks/nuxt' },
            { text: 'Remix', link: '/start/frameworks/remix' },
            { text: 'SvelteKit', link: '/start/frameworks/sveltekit' },
            { text: 'Hono', link: '/start/frameworks/hono' }
          ]
        }
      ],
      '/build/': [
        {
          text: 'Build',
          items: [
            { text: 'Overview', link: '/build/' }
          ]
        },
        {
          text: 'Model content',
          items: [
            { text: 'Model Seeds and Branches', link: '/build/schema-modeling' },
            { text: 'Choose the right field type', link: '/build/choosing-field-structure' },
            { text: 'Manage the schema in code', link: '/build/schema-manifest' },
            { text: 'Set field policies', link: '/build/field-policies' },
            { text: 'Localize content', link: '/build/localize-content' }
          ]
        },
        {
          text: 'Show content on a site',
          items: [
            { text: 'Set up SEO and alt text', link: '/build/seo-and-images' },
            { text: 'Serve images and files', link: '/build/serve-media' },
            { text: 'Add a form', link: '/build/add-forms' },
            { text: 'Add search', link: '/build/add-search' }
          ]
        },
        {
          text: 'Extend',
          items: [
            { text: 'Write lifecycle hooks', link: '/build/business-rules' },
            { text: 'Create automations', link: '/build/create-automations' },
            { text: 'Verify webhook signatures', link: '/build/verify-webhooks' },
            { text: 'Prepare entry templates', link: '/build/entry-templates' },
            { text: 'Build a custom widget', link: '/build/custom-widgets' }
          ]
        },
        {
          text: 'Deploy and operate',
          items: [
            { text: 'Deploy a project', link: '/build/deploy' },
            { text: 'Upgrade a project', link: '/build/upgrade' },
            { text: 'Back up and restore', link: '/build/backup-and-restore' },
            { text: 'Configure email', link: '/build/configure-email' },
            { text: 'Fix common problems', link: '/build/troubleshoot' }
          ]
        },
        {
          text: 'Tools',
          items: [
            { text: 'CLI commands', link: '/build/cli-workflows' },
            { text: 'Work with an AI agent', link: '/build/local-agent' }
          ]
        },
        {
          text: 'Contribute',
          items: [
            { text: 'Add a feature slice', link: '/build/vertical-slice-architecture' }
          ]
        }
      ],
      '/manage/': [
        {
          text: 'Daily work',
          items: [
            { text: 'Overview', link: '/manage/' },
            { text: 'Write and publish entries', link: '/manage/content-editor' },
            { text: 'Views and filters', link: '/manage/views-and-filters' },
            { text: 'Drafts', link: '/manage/drafts' },
            { text: 'Alt text and search texts', link: '/manage/seo-and-alt-text' },
            { text: 'Media library', link: '/manage/media-library' },
            { text: 'Import and export', link: '/manage/import-and-export' },
            { text: 'Entry templates', link: '/manage/use-templates' },
            { text: 'Trash', link: '/manage/trash' },
            { text: 'Home page', link: '/manage/home-dashboard' },
            { text: 'Your account', link: '/manage/account' },
            { text: 'Two-factor authentication', link: '/manage/two-factor-authentication' }
          ]
        },
        {
          text: 'Administration',
          items: [
            { text: 'Content types', link: '/manage/content-types' },
            { text: 'Automations', link: '/manage/automations' },
            { text: 'Users, roles and permissions', link: '/manage/roles-permissions' },
            { text: 'Site settings', link: '/manage/site-settings' }
          ]
        },
        {
          text: 'For the site owner',
          items: [
            { text: 'Personal data requests', link: '/manage/data-handling' },
            { text: 'Separate environments', link: '/manage/environments' }
          ]
        }
      ],
      '/features/': [
        {
          text: 'How it works',
          items: [
            { text: 'Overview', link: '/features/' }
          ]
        },
        {
          text: 'Content',
          items: [
            { text: 'Drafts', link: '/features/drafts' },
            { text: 'Trash', link: '/features/trash' },
            { text: 'Media', link: '/features/media-engine' },
            { text: 'Relations and references', link: '/features/backrefs' },
            { text: 'Rich text', link: '/features/richtext-editor' },
            { text: 'Localization', link: '/features/localization' },
            { text: 'Confidential data', link: '/features/confidential-data' }
          ]
        },
        {
          text: 'Editing',
          items: [
            { text: 'Table, board and gallery', link: '/features/editorial-views' },
            { text: 'Command palette', link: '/features/command-palette' }
          ]
        },
        {
          text: 'Events and delivery',
          items: [
            { text: 'Automations', link: '/features/automations' },
            { text: 'Webhooks', link: '/features/webhooks' },
            { text: 'Email', link: '/features/email-module' },
            { text: 'Forms and bot protection', link: '/features/forms' },
            { text: 'Search', link: '/features/search' },
            { text: 'Notifications and logs', link: '/features/observability' },
            { text: 'Usage data', link: '/features/analytics' }
          ]
        },
        {
          text: 'Dashboard design',
          items: [
            { text: 'Entry layout builder', link: '/features/layout-builder' },
            { text: 'Home page builder', link: '/features/dashboard-builder' }
          ]
        }
      ],
      '/reference/': [
        {
          text: 'Reference',
          items: [
            { text: 'Overview', link: '/reference/' }
          ]
        },
        {
          text: 'Configuration',
          items: [
            { text: 'Variables, secrets and bindings', link: '/reference/configuration' },
            { text: 'createBeechApp', link: '/reference/app-config' }
          ]
        },
        {
          text: 'Public API',
          items: [
            { text: 'Public API', link: '/reference/public-api' },
            { text: 'Errors', link: '/reference/error-model' }
          ]
        },
        {
          text: 'Internal API',
          items: [
            { text: 'Authentication', link: '/reference/auth-endpoints' },
            { text: 'OAuth', link: '/reference/oauth-api' },
            { text: 'Account and settings', link: '/reference/account-api' },
            { text: 'Users and roles', link: '/reference/rbac-api' },
            { text: 'Entries', link: '/reference/internal-content' },
            { text: 'Drafts and trash', link: '/reference/drafts-and-trash-api' },
            { text: 'Import and export', link: '/reference/import-export-api' },
            { text: 'Views and notifications', link: '/reference/views-and-notifications-api' },
            { text: 'Media', link: '/reference/media-engine' },
            { text: 'Seeds', link: '/reference/seed-builder' },
            { text: 'Automations', link: '/reference/automations-api' },
            { text: 'Dashboard layout', link: '/reference/dashboard-layout' },
            { text: 'Widget data', link: '/reference/widget-api' }
          ]
        },
        {
          text: 'Packages',
          items: [
            { text: '@beechcms/client', link: '/reference/client-sdk' },
            { text: '@beechcms/forms-react', link: '/reference/forms-react' },
            { text: '@beechcms/search-client', link: '/reference/search-client' },
            { text: '@beechcms/widget-sdk', link: '/reference/widget-sdk' },
            { text: '@beechcms/mcp', link: '/reference/mcp-server' },
            { text: 'TypeScript API (TypeDoc)', link: '/api/' }
          ]
        },
        {
          text: 'Security and internals',
          items: [
            { text: 'Security mechanisms', link: '/reference/security-stack' },
            { text: 'Threat map', link: '/reference/threat-map' },
            { text: 'Request pipeline', link: '/reference/architecture' }
          ]
        }
      ],
      '/resources/': [
        {
          text: 'Resources',
          items: [
            { text: 'Overview', link: '/resources/' },
            { text: 'Logos and examples', link: '/resources/community-assets' }
          ]
        },
        {
          text: 'Contribute',
          items: [
            { text: 'Set up the repository', link: '/resources/development' },
            { text: 'Architecture', link: '/resources/architecture' },
            { text: 'Add a feature slice', link: '/build/vertical-slice-architecture' },
            { text: 'Run and write tests', link: '/testing' }
          ]
        }
      ],
      '/testing': [
        {
          text: 'Resources',
          items: [
            { text: 'Overview', link: '/resources/' },
            { text: 'Logos and examples', link: '/resources/community-assets' }
          ]
        },
        {
          text: 'Contribute',
          items: [
            { text: 'Set up the repository', link: '/resources/development' },
            { text: 'Architecture', link: '/resources/architecture' },
            { text: 'Add a feature slice', link: '/build/vertical-slice-architecture' },
            { text: 'Run and write tests', link: '/testing' }
          ]
        }
      ]
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/fdemusso/BeechCMS' }
    ]
  }
})
