<script setup lang="ts">
/** A short sequence of parts, left to right on wide screens and top to bottom on narrow ones. */
defineProps<{ steps: { title: string; detail?: string }[] }>()
</script>

<template>
  <ol class="flow">
    <li v-for="step in steps" :key="step.title">
      <strong>{{ step.title }}</strong>
      <span v-if="step.detail">{{ step.detail }}</span>
    </li>
  </ol>
</template>

<style scoped>
.vp-doc .flow {
  display: flex;
  gap: 28px;
  margin: 24px 0;
  padding: 0;
  list-style: none;
}

.flow li {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--card);
  font-size: 0.889rem;
  line-height: 1.5;
}

.flow li:not(:last-child)::after {
  position: absolute;
  top: 50%;
  right: -21px;
  width: 8px;
  height: 8px;
  border: solid var(--muted-foreground);
  border-width: 2px 2px 0 0;
  corner-shape: round;
  content: '';
  transform: translateY(-50%) rotate(45deg);
}

.flow strong {
  display: block;
  font-weight: 500;
}

.flow span {
  color: var(--muted-foreground);
}

@media (max-width: 768px) {
  .vp-doc .flow {
    flex-direction: column;
  }

  .flow li:not(:last-child)::after {
    top: auto;
    right: 50%;
    bottom: -19px;
    transform: translateX(50%) rotate(135deg);
  }
}
</style>
