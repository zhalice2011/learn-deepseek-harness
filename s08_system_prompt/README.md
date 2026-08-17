# s08: System Prompt Assembly — 运行时组装，按需拼接

[s07](../s07_tool_pipeline/) → [s08](.) → [s09](../s09_llm_adapter/)

> *"运行时组装，按需拼接"* — system prompt 不是硬编码字符串

**Harness 层**: 组装面 —— 模型看到的第一段文字是怎么来的。

---

## 问题

claude-code 的 system prompt 是一段硬编码字符串（加上运行时注入的 tool schema）。

dsh 的 system prompt 是**运行时从多个 section 拼接**出来的：
- persona section（"你是一个编程助手"）
- tools section（工具 schema 自动注入）
- env section（当前环境信息）
- skills section（可用技能）
- goals section（当前目标）
- todos section（待办事项）

每个 section 带有 `order`，通过 `system-prompt/assemble` waterfall 运行时组装。listener 可以替换最终结果。

---

## 解决方案

理解 `ctx.systemPrompt` 的 section 注册和 waterfall 组装机制。

### 组装流程

```
ctx.systemPrompt.section('persona', { order: 0, content: '...' })
ctx.systemPrompt.section('env', { order: 10, content: '...' })
ctx.systemPrompt.section('tools', { order: 20, content: schemas })
         │
         ▼
system-prompt/assemble (waterfall)
         │
         ▼
最终 system prompt（按 order 排序拼接）
```

### per-agent scoping

不同 agent 看到不同的 section 组合——通过 scope 隔离实现。

---

## 工作原理

### 第 1 步：注册 section

```typescript
ctx.systemPrompt.section('persona', {
  order: 0,
  content: '你是一个编程助手，帮助用户完成代码任务。',
})

ctx.systemPrompt.section('env', {
  order: 10,
  content: `当前目录: ${process.cwd()}\n平台: ${process.platform}`,
})
```

### 第 2 步：工具 schema 自动注入

```typescript
// tools section 在组装时自动从 ctx.tools.schemas() 生成
ctx.systemPrompt.section('tools', {
  order: 20,
  content: ctx.tools.schemas(), // 自动注入
})
```

### 第 3 步：waterfall 组装

```typescript
const prompt = await ctx.waterfall(
  'system-prompt/assemble',
  sections,
  async () => sections.sort((a, b) => a.order - b.order).map(s => s.content).join('\n\n'),
)
```

---

## 试一下

```sh
npx tsx s08_system_prompt/code.ts
```

观察重点：
- section 按 order 排序拼接
- waterfall listener 可以替换最终结果
- per-agent scoping 让不同 agent 看到不同 prompt

---

## 接下来

prompt 组装好了，但模型请求怎么发？换一个 LLM provider 怎么做到不改 loop？

[s09 LLM Adapter](../s09_llm_adapter/) → 一个 seam，换 provider 换整个产品。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/core/system-prompt/README.md`（11.2KB）
- `packages/core/system-prompt/src/index.ts` — 组装实现（22.8KB）

**关键机制**：`ctx.systemPrompt.section()` / `system-prompt/assemble` waterfall / `tools:sdk` section（Code Mode 生成 SDK 文本）/ per-agent scoping

</details>
