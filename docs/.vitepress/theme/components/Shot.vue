<script setup lang="ts">
import { computed } from 'vue'
import { withBase } from 'vitepress'
import sizes from '../shots.json'

/** A Dashboard screenshot in both themes. The files and `shots.json` are written by `pnpm docs:shots`. */
const props = defineProps<{
  name: string
  alt: string
  caption?: string
  /** Load at once: for an image visible without scrolling. */
  eager?: boolean
}>()

const size = computed(() => (sizes as Record<string, { width: number; height: number }>)[props.name])
const source = (theme: 'light' | 'dark') => withBase(`/images/dashboard/${props.name}-${theme}.webp`)
</script>

<template>
  <figure class="shot">
    <img
      class="shot-image shot-light"
      :src="source('light')"
      :alt="alt"
      :width="size.width"
      :height="size.height"
      :loading="eager ? 'eager' : 'lazy'"
      :style="{ maxWidth: `min(100%, ${size.width}px)` }"
    />
    <!-- Not a second <img>: text extractors would read the same alternative text twice. -->
    <span
      class="shot-image shot-dark"
      role="img"
      :aria-label="alt"
      :style="{
        maxWidth: `min(100%, ${size.width}px)`,
        aspectRatio: `${size.width} / ${size.height}`,
        backgroundImage: `url(${source('dark')})`,
      }"
    />
    <figcaption v-if="caption">{{ caption }}</figcaption>
  </figure>
</template>

<style scoped>
.shot {
  margin: 24px 0;
}

.shot-image {
  height: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}

.shot-dark {
  width: 100%;
  background-size: 100% 100%;
}

.shot-dark,
.dark .shot-light {
  display: none;
}

.dark .shot-dark {
  display: block;
}

figcaption {
  margin-top: 8px;
  color: var(--muted-foreground);
  font-size: 0.889rem;
}
</style>
