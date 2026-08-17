# s13: Preset Composition — 每会话能力组合

[s12](../s12_subagent/) → [s13](.) → [s14](../s14_hooks_events/)

> *"每会话能力组合"* — 不同任务，不同能力

**Harness 层**: 高级机制 —— per-session 的能力组合。

---

## 问题

不同任务需要不同的能力组合。一个 agent 需要 bash + fs，另一个只需要 web search。怎么按需组合？

---

## 解决方案

理解 agent preset——per-session 的能力组合，通过 cordis.yml 文件声明。

### Preset 机制

```
Preset（cordis.yml）
  ├── provider/model
  ├── 工具集（restrict / allow）
  ├── prompt section
  └── subagent provider

agent.ctx —— per-agent scoped context
  注册只对该 agent 可见

ctx.tools.restrict() —— agent-scoped allow/deny mask
ctx.tools.presentAs() —— per-agent 工具呈现模式
```

---

## 工作原理

### 第 1 步：定义两个 preset

```typescript
// code agent: bash + fs
const codeAgentPreset = {
  tools: ['bash', 'read_file', 'write_file'],
  presentAs: 'native',
}

// research agent: web search only
const researchAgentPreset = {
  tools: ['web_search'],
  presentAs: 'code',
}
```

### 第 2 步：restrict 限制工具可见性

```typescript
ctx.tools.restrict(agentId, { allow: ['bash', 'read_file'] })
```

### 第 3 步：agent.ctx 注册 agent-scoped 工具

---

## 试一下

```sh
npx tsx s13_preset_composition/code.ts
```

---

## 接下来

有了 preset，但"新增行为走文档化扩展点，不改 loop"——具体有哪些扩展点？

[s14 Hooks & Events](../s14_hooks_events/) → 三大事件域和四种分发模式。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`packages/preset/` / `packages/core/agent-tool-presentation/` / `packages/core/scope/README.md`

</details>
