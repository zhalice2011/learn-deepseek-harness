import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'Learn DeepSeek Harness',
  description: '插件化 Agent 平台架构学习 — 用插件组合出一整个可替换的 agent 平台',
  lang: 'zh-CN',
  cleanUrls: true,
  lastUpdated: true,

  head: [
    ['meta', { name: 'theme-color', content: '#3c81f6' }],
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
  ],

  themeConfig: {
    logo: '/favicon.svg',

    nav: [
      { text: '首页', link: '/' },
      { text: '课程', link: '/lessons/s01' },
      { text: 'GitHub', link: 'https://github.com/zhalice2011/learn-deepseek-harness' },
    ],

    sidebar: {
      '/lessons/': [
        {
          text: '基础',
          items: [
            { text: 's01 Cordis Primer', link: '/lessons/s01' },
            { text: 's02 Plugin Model', link: '/lessons/s02' },
            { text: 's03 Profile & Bundle', link: '/lessons/s03' },
            { text: 's04 Session Log', link: '/lessons/s04' },
          ],
        },
        {
          text: '核心',
          items: [
            { text: 's05 Agent Loop', link: '/lessons/s05' },
            { text: 's06 Capability Seam', link: '/lessons/s06' },
            { text: 's07 Tool Pipeline', link: '/lessons/s07' },
            { text: 's08 System Prompt', link: '/lessons/s08' },
            { text: 's09 LLM Adapter', link: '/lessons/s09' },
            { text: 's10 Execution World', link: '/lessons/s10' },
          ],
        },
        {
          text: '高级',
          items: [
            { text: 's11 Compaction', link: '/lessons/s11' },
            { text: 's12 Subagent', link: '/lessons/s12' },
            { text: 's13 Preset Composition', link: '/lessons/s13' },
            { text: 's14 Hooks & Events', link: '/lessons/s14' },
            { text: 's15 Self-Modification', link: '/lessons/s15' },
            { text: 's16 Multi-Runtime', link: '/lessons/s16' },
            { text: 's17 Comprehensive', link: '/lessons/s17' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/zhalice2011/learn-deepseek-harness' },
    ],

    outline: {
      label: '本页目录',
      level: [2, 3],
    },

    docFooter: {
      prev: '上一课',
      next: '下一课',
    },

    lastUpdatedText: '最后更新',

    search: {
      provider: 'local',
      options: {
        translations: {
          button: {
            buttonText: '搜索',
            buttonAriaLabel: '搜索文档',
          },
          modal: {
            noResultsText: '无法找到相关结果',
            resetButtonTitle: '清除查询条件',
            footer: {
              selectText: '选择',
              navigateText: '切换',
            },
          },
        },
      },
    },

    footer: {
      message: '基于 MIT 许可发布',
      copyright: 'Copyright © 2024 Learn DeepSeek Harness',
    },
  },
})
