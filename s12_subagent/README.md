# s12: Subagent — 子 agent 是另一个 provider

[s11](../s11_compaction/) → [s12](.) → [s13](../s13_preset_composition/)

> *"子 agent 是另一个 provider"* — 从 fresh child 到 delegated turn，同一个接口

**Harness 层**: 高级机制 —— 子 agent 的 provider 抽象。

---

## 问题

claude-code 的子 agent 是"在同一个 loop 里开一个新 context"——fresh messages，独立上下文窗口。

dsh 的子 agent 不是这样——它通过 `ctx.subagents` provider 实现。从 fresh child agent 到 delegated turn in another product，都藏在同一个接口后面。

---

## 解决方案

理解 subagent seam——一个接口，多种 provider。

### Provider 类型

```
ctx.subagents（Service Definition）
  │
  ├── in-process provider
  │   用 ctx.agents.create() 创建子 agent
  │   owned AgentHandle teardown
  │   子 agent 有自己的 session、scope、工具集
  │
  └── delegation provider
      在另一个产品中委托一个 turn
      parent 通过 agent.inject() 注入 context
```

### 关键概念

- 子 agent 有自己的 session、自己的 scope、自己的工具集
- parent 通过 `agent.inject()` 向 child 注入 context
- `delegationDepth` 防止无限递归
- `ctx.jobs` + `dsh-tool-subagent` 后台收集

---

## 工作原理

### 第 1 步：定义 subagents seam

```typescript
abstract class SubagentsService extends Service {
  abstract create(options): Promise<AgentHandle>
  abstract delegate(parent, task): Promise<string>
}
```

### 第 2 步：实现 in-process provider

```typescript
class InProcessSubagentProvider extends SubagentsService {
  async create(options) {
    // 用 ctx.agents.create() 创建子 agent
    const child = await ctx.agents.create({ sessionId: 'child-1', ... })
    return child
  }
}
```

### 第 3 步：实现 delegation tool

```typescript
// parent 调用 child，child 返回结果
const delegateTool = {
  inject: ['subagents'],
  apply(ctx) {
    ctx.on('tool/delegate', async (task) => {
      const child = await ctx.subagents.create({ task })
      const result = await child.run(task)
      await child.dispose()
      return result
    })
  },
}
```

---

## 试一下

```sh
npx tsx s12_subagent/code.ts
```

观察重点：
- 子 agent 有独立的 session
- parent 通过 delegate 调用 child
- AgentHandle 的 teardown

---

## 接下来

不同任务需要不同的能力组合。怎么按需组合？

[s13 Preset Composition](../s13_preset_composition/) → per-session 能力组合。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`docs/subsystems/subagent.md`（50KB）/ `packages/subagent/` — `ctx.subagents` / `ctx.agents.create()` / `AgentHandle` / `delegationDepth` / `agent.inject()`

</details>
