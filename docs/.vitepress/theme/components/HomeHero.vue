<script setup lang="ts">
import { withBase } from 'vitepress'
import PackageManagerTabs from './PackageManagerTabs.vue'
import Shot from './Shot.vue'
</script>

<template>
  <section class="hero">
    <div class="hero-text">
      <h1><span class="hero-name">BeechCMS</span> documentation</h1>
      <p>
        BeechCMS is a headless CMS that runs on Cloudflare Workers, D1 and R2. You define the content, it creates the
        tables, the API and the Dashboard to edit it.
      </p>
      <div class="hero-actions">
        <a class="card-link action-primary" :href="withBase('/start/first-project')">Build your first project</a>
        <a class="card-link action-outline" :href="withBase('/manage/')">Use the Dashboard</a>
      </div>
      <PackageManagerTabs
        npm="npx @beechcms/cms@latest my-app"
        pnpm="pnpm dlx @beechcms/cms@latest my-app"
        yarn="yarn dlx @beechcms/cms@latest my-app"
        bun="bunx @beechcms/cms@latest my-app"
      />
    </div>
    <Shot class="hero-shot" name="home" alt="The Dashboard home page with statistics, a table and a chart" eager />
  </section>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: minmax(340px, 26rem) minmax(0, 1fr);
  gap: 56px;
  align-items: center;
  padding: 48px 0 24px;
}

.hero-text {
  min-width: 0;
}

.vp-doc .hero h1 {
  margin: 0;
  font-size: 2.027rem;
  line-height: 1.2;
}

.hero-name {
  display: block;
  font-size: 2.566rem;
}

.vp-doc .hero-text p {
  margin: 16px 0 0;
  color: var(--muted-foreground);
  font-weight: 400;
  text-align: justify;
  hyphens: auto;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 24px 0 0;
}

.vp-doc .hero-actions a {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  font-size: 0.889rem;
  font-weight: 500;
  text-decoration: none;
}

.vp-doc .hero-actions .action-primary {
  background: var(--primary);
  color: var(--primary-foreground);
}

.vp-doc .hero-actions .action-outline {
  border-color: var(--border);
  color: var(--foreground);
}

.vp-doc .hero-actions .action-outline:hover {
  background: var(--muted-strong);
}

.hero-shot {
  margin: 0;
}

.hero-text :deep(.package-manager-tabs) {
  margin: 20px 0 0;
}

.hero-text :deep(.tab-trigger) {
  padding: 8px 10px;
}

@media (max-width: 960px) {
  .hero {
    grid-template-columns: 1fr;
    gap: 32px;
    padding-top: 32px;
  }
}
</style>
