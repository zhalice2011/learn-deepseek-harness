# s01: Cordis Primer — 五个概念，一切的基础

`s00` → [s01](.) → [s02](../s02_plugin_model/)

> *"五个概念，一切的基础"* — ctx / effect / event / waterfall / inject

**Harness 层**: Cordis —— dsh 一切的地基。不理解这五个概念，后面的所有内容都无法展开。

---

## 问题

dsh（DeepSeek Harness）的一切都建立在 Cordis 之上。当你打开 dsh 的源码，你会看到 `ctx.tools`、`ctx.llm`、`ctx.agents`、`ctx.on('agent/pre-step', ...)`、`ctx.waterfall('tools/execute', ...)`——这些不是某个框架的语法糖，而是 Cordis 这个插件框架的核心 API。

不理解 `ctx` / `effect` / `event` / `waterfall` / `inject` 的语义，你无法理解：
- 为什么 dsh 说"一切皆插件"——连 agent loop 都是插件
- 为什么注册一个工具后，卸载插件时工具自动消失
- 为什么 `agent/pre-step` 的 listener 不调 `next()` 就能拒绝一次 step
- 为什么 `cordis.yml` 里插件顺序无所谓——加载顺序由 `inject` 决定

---

## 解决方案

用最小可运行的 Cordis 程序演示五个核心概念，建立后续所有课程的地基。

### 五个概念

```
┌─────────────────────────────────────────────────────────┐
│                    Cordis Context                        │
│                                                         │
│  ┌─────────────┐  inject   ┌─────────────┐             │
│  │  Plugin A   │──────────→│  Service B  │             │
│  │ (consumer)  │  ctx.b    │ (provider)  │             │
│  └─────────────┘           └─────────────┘             │
│         │                        │                      │
│         │ effect                 │ effect               │
│         ▼                        ▼                      │
│  ┌─────────────────────────────────────────┐           │
│  │           Disposer Stack                │           │
│  │  (卸载时逆序执行，自动回滚)              │           │
│  └─────────────────────────────────────────┘           │
│                                                         │
│  ┌─────────────────────────────────────────┐           │
│  │           Event Bus                     │           │
│  │  emit / waterfall / parallel / serial   │           │
│  └─────────────────────────────────────────┘           │
└─────────────────────────────────────────────────────────┘
```

1. **Plugin = Service 实现** — 一个带 `apply(ctx)` 的函数，或 `Service` 子类
2. **Context = 服务仓库** — 通过 `ctx.<key>` 获取服务，而非导入具体实现
3. **inject 声明依赖** — 插件声明所需服务，Cordis 等待它们就绪
4. **Typed Events 通信** — `emit` / `waterfall` / `parallel` / `serial` 四种分发模式
5. **注册是可逆 effect** — `ctx.effect()` / `ctx.on()` 返回 disposer，卸载即回滚

---

## 工作原理

### 第 1 步：定义一个最小 plugin，注册服务

```typescript
import { Service, type Context } from '../shared/cordis'

// 声明 merging：让 ctx.greeting 类型安全
declare module '../shared/cordis' {
  interface Context {
    greeting: GreetingService
  }
}

class GreetingService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'greeting')  // 注册到 ctx.greeting
  }

  start() {}

  hello(name: string) {
    return `Hello, ${name}!`
  }
}
```

`super(ctx, 'greeting')` 把实例注册到 `ctx.greeting`。其他插件通过 `ctx.greeting` 获取，而非 import 具体类。

### 第 2 步：演示 ctx.effect() 的注册与回滚

```typescript
function timerPlugin(ctx: Context) {
  ctx.effect(() => {
    const id = setInterval(() => console.log('tick'), 100)
    return () => {           // disposer
      clearInterval(id)
      console.log('timer cleaned up')
    }
  })
}
```

effect 体在加载时运行，返回的 disposer 在卸载时运行。你永远不手动调 disposer——Cordis 替你调。

### 第 3 步：演示 ctx.on() 监听事件与卸载

```typescript
function listenerPlugin(ctx: Context) {
  ctx.on('greeting/said', (name: string) => {
    console.log(`heard: greeted ${name}`)
  })
}
```

`ctx.on()` 本身就是 effect——插件卸载时 listener 自动移除，无需手动 `removeListener`。

### 第 4 步：演示 ctx.waterfall() 的 next() 委托语义

```typescript
// Listener 1: 包装下游结果
ctx.on('pipeline/process', async (input, next) => {
  const downstream = await next()   // 委托给下一个 listener
  return downstream.toUpperCase()
})

// Listener 2: 可短路
ctx.on('pipeline/process', async (input, next) => {
  if (input.includes('blocked')) return '** blocked **'  // 不调 next = 短路
  return next()
})
```

waterfall 是 around-middleware。调 `next()` 委托给下游，不调则短路。

---

## 试一下

```sh
npx tsx s01_cordis_primer/code.ts
```

观察重点：
- timer effect 注册后 tick 开始打印，dispose 后自动清理
- event listener 在插件卸载后自动移除
- waterfall 的 next() 委托和 short-circuit

---

## 接下来

现在你知道了 Cordis 的五个概念，但"一切皆插件"到底长什么样？注册一个插件时发生了什么？卸载时呢？

[s02 Plugin Model](../s02_plugin_model/) → 用 Cordis 写两个插件——一个注册服务，一个消费服务——演示完整的插件生命周期。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `reference-project/deepseek-harness/docs/cordis-primer.md` — 官方入门（3.9KB）
- `reference-project/deepseek-harness/docs/cordis-tutorial/` — 7 章官方教程
- `vendor/` — vendored Cordis 源码（9 个包）

**Cordis 五个概念在 dsh 中的体现**：
- `ctx.tools`（Tools 服务）、`ctx.llm`（LLM 服务）、`ctx.agents`（Agent 服务）——全是 Service
- `agent/pre-step` / `tools/pre-execute` / `system-prompt/assemble`——全是 waterfall 事件
- 每个包的 `apply(ctx)` 里做的注册全是 effect——HMR 卸载时自动回滚

**教学版与生产版差异**：
- 教学版简化了 PENDING 重试机制（生产版会自动检测服务上线并重载依赖插件）
- 教学版不实现 `isolate` realm（per-agent scoped service instance）
- 教学版的 waterfall 不支持 `prepend: true`（生产版允许 listener 插队到队首）

</details>
