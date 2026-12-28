import DefaultTheme from 'vitepress/theme-without-fonts'
import './custom.css'
import type { Theme } from 'vitepress'
import Flow from './components/Flow.vue'
import FrameworkGrid from './components/FrameworkGrid.vue'
import HomeHero from './components/HomeHero.vue'
import LlmPromptNode from './components/LlmPromptNode.vue'
import PackageManagerTabs from './components/PackageManagerTabs.vue'
import Shot from './components/Shot.vue'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Flow', Flow)
    app.component('FrameworkGrid', FrameworkGrid)
    app.component('HomeHero', HomeHero)
    app.component('LlmPromptNode', LlmPromptNode)
    app.component('PackageManagerTabs', PackageManagerTabs)
    app.component('Shot', Shot)
  },
} satisfies Theme
