# s02: Plugin Model — 注册即 effect，卸载即回滚

[s01](../s01_cordis_primer/) → [s02](.) → [s03](../s03_profile_bundle/)

> *"注册即 effect，卸载即回滚"* — 插件生命周期：加载 → 注册 → 卸载 → 回滚

**Harness 层**: Plugin Model —— dsh 说"一切皆插件"，这一课展示插件到底长什么样。

---

## 问题

s01 展示了 Cordis 的五个概念，但还有几个关键问题没有回答：

- 插件到底长什么样？函数？类？对象？
- 注册一个插件时**发生了什么**？谁记录了什么？
- 卸载一个插件时**怎么回滚**？如果它注册了 3 个工具、2 个 listener、1 个定时器？
- 两个插件，A 依赖 B 的服务——加载顺序由什么决定？
- `scope` 隔离是什么？为什么 dsh 需要 per-agent 的 scoped-registration？

---

## 解决方案

用 Cordis 写两个插件——一个 `ToolRegistry`（注册服务+工具），一个 `ToolConsumer`（消费服务）——演示完整的插件生命周期：加载顺序、注册回滚、scope 隔离。

### 插件生命周期的关键事实

```
加载阶段                          卸载阶段
───────                          ────────
PENDING (等依赖)                  UNLOADING
  ↓ (依赖就绪)                      ↓
LOADING (运行 apply)              逆序执行 disposer
  ↓                                ↓
ACTIVE (服务可用)                 DISPOSED
                                   ↓
                                 移除 service
                                 移除 listener
                                 清理 effect
```

### 插件的两种形态

```typescript
// 形态 1: 函数式（最常见）
function myPlugin(ctx: Context) {
  ctx.effect(() => { /* ... */ return () => { /* cleanup */ } })
}
myPlugin.inject = ['tools']  // 声明依赖

// 形态 2: 类式（需要暴露 service 时）
class MyService extends Service {
  constructor(ctx: Context) { super(ctx, 'myService') }
  start() {}
}
```

---

## 工作原理

### 第 1 步：定义 ToolRegistry 插件（注册服务 + 注册工具）

```typescript
class ToolRegistryService extends Service {
  private tools = new Map<string, Function>()

  constructor(ctx: Context) {
    super(ctx, 'toolRegistry')
  }

  start() {}

  register(name: string, handler: Function) {
    this.tools.set(name, handler)
    // 注册工具也是 effect —— 卸载自动移除
    this.ctx.effect(() => {
      return () => this.tools.delete(name)
    })
  }

  call(name: string, ...args: any[]) {
    return this.tools.get(name)?.(...args)
  }
}
```

### 第 2 步：定义 ToolConsumer 插件（inject 依赖 ToolRegistry）

```typescript
const toolConsumer = {
  name: 'toolConsumer',
  inject: ['toolRegistry'],  // 加载顺序由此决定，而非文件顺序
  apply(ctx: Context) {
    // 注册一个工具
    ctx.toolRegistry.register('echo', (msg: string) => `[echo] ${msg}`)

    // 调用工具
    const result = ctx.toolRegistry.call('echo', 'hello')
    console.log(result)  // → "[echo] hello"
  },
}
```

**关键**：即使 `cordis.yml` 里 consumer 写在 registry 前面，Cordis 也保证 registry 先加载——因为 consumer `inject: ['toolRegistry']`。

### 第 3 步：演示卸载回滚

```typescript
const fiber = ctx.plugin(toolConsumer)
// ... consumer 注册了 'echo' 工具

await ctx.dispose(fiber)
// 回滚发生：
// 1. consumer 的 disposer 逆序执行 → 'echo' 从 registry 移除
// 2. consumer 的 listener 移除
// 3. consumer 的 effect 清理
```

### 第 4 步：scope 隔离

dsh 的 `packages/core/scope/` 提供 per-agent scoped-registration——不同 agent 看到不同的工具集、不同的 prompt section。教学版用 isolate group 演示这个概念。

---

## 试一下

```sh
npx tsx s02_plugin_model/code.ts
```

观察重点：
- consumer 即使写在 registry 前面，也能正确加载（inject 决定顺序）
- 卸载 consumer 后，它注册的工具自动消失
- scope 隔离：两个 isolate group 各自看到不同的工具

---

## 接下来

现在你知道插件怎么注册和回滚了。但 dsh 没有特权内核——运行中的 `dsh` 是怎么组合出来的？`dsh --profile web` 和 `dsh --profile headless` 的区别在哪？

[s03 Profile & Bundle](../s03_profile_bundle/) → 理解 profile → bundle → patch 的三层组合模型。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/core/agent/` — `Agent` 接口与 live registry（`src/index.ts` 31KB）
- `packages/core/scope/` — per-agent scoped-registration primitive（`src/index.ts` 8KB）
- `packages/core/agent/src/dispatch.ts` — agent 调度（8.4KB）

**生产实现的关键保护机制**：
- `Agent` 注册是事务性的：create/resume 是一个 rollback-covered transaction
- scope 的 `isolate` realm 让每个 agent 有独立的服务实例
- 卸载顺序严格：后注册先卸载，同一 effect 内 disposal 按声明逆序
- async disposer 并发执行——如果需要顺序，放在一个 disposer 里 await

</details>
