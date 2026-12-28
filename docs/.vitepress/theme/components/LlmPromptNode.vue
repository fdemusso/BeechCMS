<script setup lang="ts">
import { ref, computed } from 'vue'
import { useData } from 'vitepress'

const props = withDefaults(
  defineProps<{
    prompt?: string
    framework?: string
    title?: string
    description?: string
    baseUrl?: string
  }>(),
  {
    title: 'Prompt for an AI assistant',
    description: 'Gives the assistant the client SDK rules it needs to write the integration.'
  }
)

const { site, theme } = useData()
const copied = ref(false)

const docBaseUrl = computed(() => {
  // 1. Explicit prop override
  if (props.baseUrl) {
    return props.baseUrl.endsWith('/') ? props.baseUrl : `${props.baseUrl}/`
  }

  // 2. Configured in themeConfig (docs/.vitepress/config.mts) or DOCS_BASE_URL env var
  const configured = (theme.value as Record<string, any>)?.docsBaseUrl
  if (configured) {
    return configured.endsWith('/') ? configured : `${configured}/`
  }

  // 3. Fallback to current browser origin if in browser
  if (typeof window !== 'undefined' && window.location.origin) {
    const base = site.value.base || '/'
    const cleanBase = base.endsWith('/') ? base : `${base}/`
    return `${window.location.origin}${cleanBase}`
  }

  return 'https://docs.beechcms.com/'
})

const defaultPrompt = computed(() => {
  const fw = props.framework ? ` a ${props.framework}` : ' your web'
  return `You are an expert full-stack developer integrating BeechCMS into${fw} application.
BeechCMS is a headless CMS that runs on Cloudflare Workers, D1, and R2.

Documentation Base: ${docBaseUrl.value}
Official Client SDK: @beechcms/client
Forms SDK: @beechcms/forms-react
Search Client: @beechcms/search-client

Key Architecture Guidelines:
- Client SDK: Use createBeechBrowserClient / createBeechServerClient from '@beechcms/client/browser' or '@beechcms/client/server' with baseUrl and publishableKey (browser) or secretKey (server).
- Content Querying: Every read starts at beech.collection('seedSlug') and returns a fluent query builder. Chain .where({ field: value }) or .where({ field: { gte: 10 } }), .logic('AND' | 'OR'), .orderBy('created_at', 'desc'), .search(term), .select([...]), .include([...]), .limit(n) (at most 100), .page(n), .latest(n), then terminate with .list(), .listAll() (every page), .first() or .firstOrError(). With generated types, .where() rejects unknown field names at compile time. Example: beech.collection('seedSlug').orderBy('created_at', 'desc').limit(10).list(), or beech.collection('seedSlug').where({ slug }).first().
- Relations: .include(['author']) expands related entries in the same request under entry._includes.author (depth 1, max 3 branches); with generated types it accepts only public relations. .whereRelation('author', { where: { name: 'Jane' } }) filters through the relation target server-side. Never issue N+1 follow-up requests.
- Result Shape: every call resolves to { data, error }, so there is no result.data.data. .list() puts the rows at result.data and the pagination at result.meta. .first() puts the row at result.data, or null when nothing matches (not an error). .firstOrError() returns a 404 BeechProblem in result.error when nothing matches. create() and update() put the stored row at result.data; with generated types, create() requires the required fields. Handle failures via result.error.
- Types: Generate the seed registry with 'npx beech types generate' and pass it as the client generic: createBeechBrowserClient<BeechDatabase>({ ... }).
- RichText: Render TipTap body AST via renderRichText(post.body) from '@beechcms/client/richtext'.
- Content Models: A Seed defines a content type, a Branch is one of its fields, an entry is one saved item.
- Drafts: unpublished changes never appear in the Public API.

Generate the integration code with strict TypeScript types, and handle result.error in every call.`
})

const resolvedPrompt = computed(() => {
  if (props.prompt) {
    return props.prompt.replace(/\$\{DOCS_URL\}/g, docBaseUrl.value)
  }
  return defaultPrompt.value
})

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(resolvedPrompt.value)
    copied.value = true
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    // Fallback
  }
}
</script>

<template>
  <div class="llm-prompt-node">
    <div class="llm-header">
      <div class="llm-meta">
        <div class="llm-badge">
          <svg class="sparkle-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2v4m0 12v4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M2 12h4m12 0h4M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"/>
          </svg>
          <span>{{ title }}</span>
        </div>
        <p class="llm-desc">{{ description }}</p>
      </div>

      <button
        type="button"
        class="llm-copy-btn"
        :class="{ copied }"
        @click="copyPrompt"
      >
        <svg v-if="!copied" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect width="14" height="14" x="8" y="8" rx="2" ry="2"/>
          <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
        </svg>
        <svg v-else xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
        <span>{{ copied ? 'Copied' : 'Copy' }}</span>
      </button>
    </div>

    <div class="llm-body">
      <pre><code>{{ resolvedPrompt }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.llm-prompt-node {
  margin: 18px 0;
  border-radius: var(--radius-lg);
  border: 1px solid var(--border);
  background: var(--card);
  overflow: hidden;
}

.llm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  background: var(--muted);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.llm-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.llm-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.889rem;
  font-weight: 500;
  color: var(--foreground);
}

.sparkle-icon {
  color: var(--foreground);
}

.llm-desc {
  margin: 0 !important;
  font-size: 0.889rem;
  color: var(--muted-foreground);
}

.llm-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 0.889rem;
  font-weight: 500;
  color: var(--foreground);
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  cursor: pointer;
  transition: background-color var(--duration-enter);
}

.llm-copy-btn:hover {
  color: var(--foreground);
  border-color: var(--foreground);
  background: var(--muted);
}

.llm-copy-btn.copied {
  color: var(--status-live-foreground);
  border-color: var(--status-live-foreground);
  background: var(--status-live-soft);
}

.llm-body {
  padding: 16px;
  background: var(--card);
  overflow-x: auto;
  font-family: var(--vp-font-family-mono);
  font-size: 0.889rem;
  line-height: 1.6;
}

.llm-body pre {
  margin: 0;
  padding: 0;
  white-space: pre-wrap;
  word-break: break-word;
  background: transparent;
}

.llm-body code {
  color: var(--foreground) !important;
  background: transparent !important;
  padding: 0 !important;
}
</style>
