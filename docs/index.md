---
layout: home

hero:
  name: "DeepSeek Harness"
  text: "插件化 Agent 平台架构学习"
  tagline: 用插件组合出一整个可替换的 agent 平台。连 agent loop 本身都是可替换的插件。
  actions:
    - theme: brand
      text: 开始学习
      link: /lessons/s01
    - theme: alt
      text: 项目介绍
      link: /about

features:
  - icon: 🧩
    title: 一切皆插件
    details: 没有特权内核。模型适配器、工具注册表、会话日志、agent loop 本身，全部是可替换的 Cordis 插件。注册是 effect，卸载即回滚。
  - icon: 📝
    title: Model-visible ⟺ Logged
    details: 凡是进模型的必须能从 session log 重建。这不是约定，是运行时断言。
  - icon: 🔌
    title: Capability Seam 三件套
    details: 每个可替换能力 = Service Definition（声明接口）+ Service Provider（实现）+ Consumer（使用）。换一个 provider 就换整个产品行为。
  - icon: 🔄
    title: 连 loop 都是插件
    details: agent loop 本身是注册的一个插件——它可以被整体替换。所有行为通过事件扩展点挂载，loop 只做"调模型 → 跑工具 → 重复"。
  - icon: 📚
    title: 17 课渐进式学习
    details: 从 Cordis 基础到全景综合，每课挂载一类插件，每课有一个 motto，每课代码可独立运行。
  - icon: 🚀
    title: 零依赖起步
    details: 每课 code.ts 可独立运行，无需 API key（使用 mock LLM adapter），开箱即用。
---
