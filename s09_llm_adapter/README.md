# s09: LLM Adapter — 一个 seam，换 provider 换整个产品

[s08](../s08_system_prompt/) → [s09](.) → [s10](../s10_execution_world/)

> *"一个 seam，换 provider 换整个产品"* — agent/request → llm/stream → assistant/message

**Harness 层**: 组装面 —— 模型请求的完整调用链。

---

## 问题

dsh 默认用 DeepSeek 模型，但也支持 Claude Code / Codex 作为 host provider。怎么做到的？

答案在 LLM seam —— 消息/流词汇 + 适配器注册表。换一个 adapter，整个模型行为变了，但 loop 代码不变。

---

## 解决方案

理解 LLM seam 的消息/流词汇 + 适配器注册表，以及 `agent/request` → `llm/stream` → `assistant/message` 的调用链。

### 调用链

```
agent/request (waterfall)
  "组装请求 config（provider, model, messages, tools）"
         │
         ▼
ctx.llm.prepareCall()
  "验证 adapter 字段，materialize 默认值"
         │
         ▼
llm/stream (waterfall)
  "流式调用模型，emit assistant/chunk"
         │
         ▼
assistant/chunk × N
         │
         ▼
assistant/message
  "完整响应入 session log"
```

### 消息词汇

- `UserMessage` / `AssistantMessage` / `ToolCall` / `ToolResult`
- 流词汇：`StreamChunk`（text / usage / tool_call / finish）

### 适配器注册表

```typescript
ctx.llm.registerAdapter({
  name: 'mock',
  async stream(request, emit) {
    emit({ type: 'text', content: 'Hello!' })
    emit({ type: 'finish' })
  },
})
```

---

## 工作原理

### 第 1 步：定义 mock LLM adapter

```typescript
const mockAdapter = {
  name: 'mock',
  async stream(request, emit) {
    // 返回固定响应
    emit({ type: 'text', content: '我来帮你处理这个任务。' })
    emit({ type: 'tool_call', name: 'read_file', args: { path: '/tmp/test' } })
    emit({ type: 'finish', usage: { input: 100, output: 20 } })
  },
}
```

### 第 2 步：注册到 ctx.llm

```typescript
ctx.llm.registerAdapter(mockAdapter)
```

### 第 3 步：实现调用链

```typescript
// agent/request waterfall → llm/stream waterfall → assistant/chunk → assistant/message
const request = await ctx.waterfall('agent/request', { provider: 'mock', messages }, async () => ({ provider: 'mock', messages }))
await ctx.waterfall('llm/stream', request, async () => {
  await adapter.stream(request, (chunk) => ctx.emit('assistant/chunk', chunk))
})
ctx.emit('assistant/message', { content: assembledContent })
```

### 第 4 步：演示切换 adapter

换一个 adapter，同样的 loop 代码产出不同响应。

---

## 试一下

```sh
npx tsx s09_llm_adapter/code.ts
```

观察重点：
- agent/request → llm/stream → assistant/message 完整链路
- 切换 adapter 不改 loop 代码
- StreamChunk 的 text / tool_call / finish 类型

---

## 接下来

LLM 可替换了，但文件系统、Shell、子进程怎么联动迁移到远程沙箱？

[s10 Execution World](../s10_execution_world/) → fs + subprocess + sandbox 联动。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/llm/llm/README.md` — LLM seam 定义（20KB）
- `packages/llm/llm/src/index.ts` — 服务实现（40KB）
- `packages/llm/llm-deepseek/src/adapter.ts` — DeepSeek adapter
- `packages/llm/llm-retry/` — retry 策略

**关键机制**：`ctx.llm.registerAdapter()` / `prepareCall()` / `agent/request-error` 上的 retry / `dsh-llm-deepseek` / `dsh-llm-pi-ai`

</details>
