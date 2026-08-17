# s14: Hooks & Events — 事件是扩展点，不改 loop

[s13](../s13_preset_composition/) → [s14](.) → [s15](../s15_self_modification/)

> *"事件是扩展点，不改 loop"* — 三大事件域，四种分发模式

**Harness 层**: 高级机制 —— dsh 说"新增行为走文档化扩展点，不改 loop"。

---

## 问题

dsh 说"新增行为走文档化扩展点，不改 loop"。具体有哪些扩展点？怎么挂载？

---

## 解决方案

理解三大事件域和 waterfall / serial / emit / parallel 四种分发模式。

### 三大事件域

1. **Session events** — durable facts，`session/event` 广播，必须存活 reload
2. **Agent events** (`agent/*`) — carry live Agent：inbox / step / status / request / validation / continuation
3. **Capability events** — attach policy 和 adapter 到 seam（`fs/*` / `tools/*` / `telemetry/*`）

### 四种分发模式

| 模式 | 调用 | 语义 |
|---|---|---|
| emit | `ctx.emit()` | 同步广播，不收集返回值 |
| parallel | `await ctx.parallel()` | 所有 listener 并行，一起 await |
| serial | `await ctx.serial()` | 有序执行，第一个非 null 返回值获胜 |
| waterfall | `ctx.waterfall()` | around-middleware，调 next() 委托 |

### 关键扩展点

- waterfall：`agent/pre-step` / `agent/request` / `llm/stream` / `tools/pre-execute` / `tools/execute` / `tools/post-execute` / `system-prompt/assemble`
- serial：`agent/turn-stopping`（无 `next()`，terminal checkpoint）

---

## 工作原理

### 第 1 步：在 agent/pre-step 挂载请求改写

```typescript
ctx.on('agent/pre-step', async (data, next) => {
  return next({ ...data, input: `[modified] ${data.input}` })
})
```

### 第 2 步：在 tools/pre-execute 挂载 deny

```typescript
ctx.on('tools/pre-execute', async (call, next) => {
  if (isDangerous(call)) return { decision: 'deny' }
  return next()
})
```

### 第 3 步：在 agent/turn-stopping 挂载 serial 检查

```typescript
ctx.on('agent/turn-stopping', async (data) => {
  if (tooManySteps(data)) return { stop: true }
  return null // 不 stop
})
```

---

## 试一下

```sh
npx tsx s14_hooks_events/code.ts
```

观察重点：
- waterfall 的 next() 委托和 short-circuit
- serial 的第一个非 null 返回值获胜
- emit 和 parallel 的区别

---

## 接下来

事件扩展点足够灵活了，但 dsh 有一个更激进的特性——agent 能在运行中改自己的运行时。

[s15 Self-Modification](../s15_self_modification/) → agent 改自己的运行时。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`docs/agent-lifecycle.md` — 完整时序图 / `docs/event-producer-consumer.md`（19.7KB）/ `packages/hooks/` — Claude Code/Codex hook bridges

</details>
