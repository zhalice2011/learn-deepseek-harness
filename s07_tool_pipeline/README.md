# s07: Tool Pipeline — 五段管道，插件只挂其中一段

[s06](../s06_capability_seam/) → [s07](.) → [s08](../s08_system_prompt/)

> *"五段管道，插件只挂其中一段"* — 工具执行不是"调用 → 返回"

**Harness 层**: 工具管道 —— dsh 的工具执行复杂度远超 claude-code 的 dispatch map。

---

## 问题

claude-code 的工具执行是 `TOOL_HANDLERS[name](**input)` —— 一个 dispatch map，调用即返回。

dsh 的工具执行是一条**五段管道**：
- `tools/pre-execute` → `guard` → `tools/execute` → `tools/post-execute` → `finalizeContent` → `tools/result`

为什么？因为生产环境需要：
- **策略门控**：deny/ask/allow，deny 不可被后续翻转
- **包装**：timeout / retry / metrics
- **结果检查**：检查/替换结果，附加 context
- **内容不变式**：确保最终内容格式正确
- **最终观察**：日志、metrics

每段都是扩展点——插件只挂其中一段，不污染其他段。

---

## 解决方案

理解五段管道的完整流程和每段的职责。

### 五段管道

```
模型请求调用 read_file
         │
         ▼
┌─────────────────────┐
│ tools/pre-execute   │  waterfall —— 可重排序的 allow/deny/ask 门
│ (策略：谁能调？)     │
└────────┬────────────┘
         │ allow
         ▼
┌─────────────────────┐
│ ctx.tools.guard()   │  同步 guard —— deny 不可被后续翻转为 allow
│ (单调策略)           │
└────────┬────────────┘
         │ pass
         ▼
┌─────────────────────┐
│ tools/execute       │  waterfall —— around-dispatch 包装
│ (timeout/retry/...)  │
└────────┬────────────┘
         │ result
         ▼
┌─────────────────────┐
│ tools/post-execute  │  waterfall —— 检查/替换结果
│ (结果检查)           │
└────────┬────────────┘
         │
         ▼
┌─────────────────────┐
│ finalizeContent     │  definition-owned —— 最后的内容不变式
└────────┬────────────┘
         │
         ▼
┌─────────────────────┐
│ tools/result        │  observe-only —— 最终观察
└─────────────────────┘
```

### 并行执行

- `isConcurrencySafe(args)` 返回 `true` 的工具进入 bounded rolling pool
- exclusive 调用是 ordering barrier

---

## 工作原理

### 第 1 步：注册工具

```typescript
ctx.tools.register({
  name: 'read_file',
  description: '读取文件',
  schema: { path: { type: 'string' } },
  executor: async (args) => {
    return { content: fs.readFileSync(args.path) }
  },
  isConcurrencySafe: () => true,
})
```

### 第 2 步：在 pre-execute 挂载 deny 策略

```typescript
ctx.on('tools/pre-execute', async (call, next) => {
  if (call.name === 'rm' && call.args.recursive) {
    return { decision: 'deny', reason: '禁止递归删除' }
  }
  return next(call)
})
```

### 第 3 步：在 execute 挂载 timeout 包装

```typescript
ctx.on('tools/execute', async (call, next) => {
  const timeout = setTimeout(() => {
    throw new Error('工具执行超时')
  }, 5000)
  try {
    return await next(call)
  } finally {
    clearTimeout(timeout)
  }
})
```

### 第 4 步：在 post-execute 挂载结果替换

```typescript
ctx.on('tools/post-execute', async (result, next) => {
  if (result.tool === 'read_file') {
    result.content = result.content.slice(0, 1000) // 限制长度
  }
  return next(result)
})
```

---

## 试一下

```sh
npx tsx s07_tool_pipeline/code.ts
```

观察重点：
- 五段管道按顺序执行
- pre-execute 的 deny 策略短路后续管道
- post-execute 的结果替换改变最终输出
- 并行 vs exclusive 执行

---

## 接下来

工具管道解决了"怎么执行工具"，但模型看到的 system prompt 是怎么组装的？

[s08 System Prompt](../s08_system_prompt/) → 运行时从多个 section 拼接。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/core/tools/README.md` — 完整设计文档（32.5KB）
- `packages/core/tools/src/index.ts` — 注册表与管道实现（86.3KB）
- `docs/tool-execution-pipeline.md` — 管道时序图

**生产实现的关键机制**：
- `ctx.tools.guard()` 是单调同步 guard——deny 不可被翻转为 allow
- `finalizeContent` 是 definition-owned（工具定义自带，不是扩展点）
- Code Mode：`run_code` 传输 + 生成的 SDK，模型写代码调用工具
- `presentCall()` / `presentResult()` 返回 render intent（generic/terminal/diff/search/read/web）

</details>
