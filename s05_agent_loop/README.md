# s05: Agent Loop — 连 loop 都是插件，可整体替换

[s04](../s04_session_log/) → [s05](.) → [s06](../s06_capability_seam/)

> *"连 loop 都是插件，可整体替换"* — turn/step 生命周期，loop 只做"调模型 → 跑工具 → 重复"

**Harness 层**: 核心 loop —— dsh 与 claude-code 的根本差异所在。

---

## 问题

在 claude-code 中，`while True` 循环是不变的内核，所有机制都叠加在这个循环上，循环本身从未改变。

在 dsh 中，循环本身是一个**可替换的插件**——注册在 `ctx.agentLoop` 的服务。这意味着：
- 你可以换一个完全不同的 loop 实现
- 所有行为通过事件扩展点挂载，loop 本身只做"调模型 → 跑工具 → 重复"
- 新增行为走文档化扩展点，不改 loop 代码

---

## 解决方案

理解 dsh 的 turn/step 生命周期，以及为什么 loop 可以被替换而不影响其他插件。

### Turn / Step 生命周期

```
turn/start
  │
  │ claim 输入（从 inbox）
  ▼
agent/pre-step (waterfall，可改写/拒绝)
  │
  │ step/start
  ▼
deriveMessages() → agent/request → llm/stream
  │
  │ assistant/message
  ▼
tool/call → 工具管道 → tool/result
  │
  │ step/end
  ▼
（还有 tool call？）──→ 是 → 回到 agent/pre-step
  │
  │ 否
  ▼
turn/end
```

### Inbox：统一的 send() 原语

| 方法 | 行为 |
|---|---|
| `followup()` | 追加到 next-turn FIFO，唤醒 driver |
| `steer()` | 追加到 next-step inbox，唤醒 driver |
| `inject()` | 追加到 next-step inbox，不唤醒 |

### durable vs live 事件

- **durable session 事件**：`turn/*` / `step/*` / `user/message` / `assistant/*` / `tool/*` —— 必须存活 reload
- **live 扩展点**：`agent/*` —— carry live Agent，不持久化

### 为什么 loop 可替换

所有行为通过事件扩展点挂载：
- 压缩 → `agent/pre-step` 检测压力
- 工具策略 → `tools/pre-execute` / `tools/execute` / `tools/post-execute`
- 模型请求恢复 → `agent/request-error`
- 子 agent → `ctx.subagents` provider（不在 loop 内）

loop 本身只做三件事：**调模型 → 跑工具 → 重复**。

---

## 工作原理

### 第 1 步：实现最小 agent loop 插件

```typescript
class AgentLoopService extends Service {
  constructor(ctx: Context) { super(ctx, 'agentLoop') }

  start() {}

  async runTurn(agent: Agent, input: string) {
    // turn/start
    this.ctx.emit('turn/start', { agent })

    let step = 0
    let pendingInput = input

    while (true) {
      // agent/pre-step waterfall（可改写/拒绝）
      const stepInput = await this.ctx.waterfall(
        'agent/pre-step',
        { agent, input: pendingInput, step },
        async () => ({ input: pendingInput, step }),
      )

      if (stepInput === null) break // 被拒绝

      // step/start
      this.ctx.emit('step/start', { step })

      // 调模型
      const response = await this.requestModel(agent, stepInput)
      this.ctx.emit('assistant/message', { content: response.text })

      // 跑工具
      if (response.toolCalls?.length) {
        for (const call of response.toolCalls) {
          this.ctx.emit('tool/call', call)
          const result = await this.runTool(call)
          this.ctx.emit('tool/result', result)
        }
        pendingInput = '' // 工具结果已入日志
        step++
        continue
      }

      // 没有工具调用 → turn 结束
      break
    }

    this.ctx.emit('turn/end', { agent })
  }
}
```

### 第 2 步：演示 agent/pre-step 的拒绝和改写

```typescript
// 挂载一个 pre-step listener，可以拒绝或改写
ctx.on('agent/pre-step', async (data, next) => {
  if (data.step >= 10) return null // 拒绝：超过 10 步
  return next({ ...data, input: `[steered] ${data.input}` }) // 改写
})
```

---

## 试一下

```sh
npx tsx s05_agent_loop/code.ts
```

观察重点：
- loop 只做"调模型 → 跑工具 → 重复"
- `agent/pre-step` waterfall 可以拒绝或改写 step
- turn/step 生命周期事件被正确触发
- loop 本身没有任何策略逻辑——全在扩展点

---

## 接下来

loop 可替换，但"换一个 provider 换整个产品行为"是怎么做到的？什么是 capability seam？

[s06 Capability Seam](../s06_capability_seam/) → 三件套：Service Definition + Provider + Consumer。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/core/agent-loop/README.md` — 完整设计文档（17.9KB）
- `packages/core/agent-loop/src/agent.ts` — 具体驱动实现（19.2KB）
- `packages/core/agent-loop/src/index.ts` — 插件注册与服务定义（28.9KB）
- `packages/core/agent-loop/src/tool-calls.ts` — 工具调用调度（11.1KB）
- `docs/agent-lifecycle.md` — 时序图

**生产实现的关键机制**：
- `ReactLoopAgent` 是 package-internal 的——外部只能通过 `ctx.agents` 创建
- inbox 的 `followup`/`steer`/`inject` 是 `send()` 的预设别名
- exclusive calls form barriers；parallel-safe calls 用 bounded rolling pool
- 插件失败结束当前 turn，不结束 loop
- `agent/request-error` 接收 retry policy

</details>
