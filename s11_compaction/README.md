# s11: Compaction — 压缩不改日志，只改投影

[s10](../s10_execution_world/) → [s11](.) → [s12](../s12_subagent/)

> *"压缩不改日志，只改投影"* — surface replacement，raw log 永远完整

**Harness 层**: 高级机制 —— 上下文压缩的 dsh 方式。

---

## 问题

上下文总会满。dsh 怎么压缩？压缩会不会破坏 session log 的不可变性？

claude-code 的压缩是删除旧消息、注入摘要——改的是消息列表本身。

dsh 的压缩是**向 surface 追加 replacement 事件**——不删旧事件，只改投影。raw log 保持完整，支持回放和审计。

---

## 解决方案

理解 dsh 的压缩策略——压缩不删除日志事件，而是向 surface 追加 replacement 事件。

### 压缩机制

```
Session Log（不可变）          Surface（可变投影）
───────────────              ──────────────────
seq 2: user/msg "读取文件"    ← 被 shadow
seq 3: assistant/msg "..."    ← 被 shadow
seq 4: tool/call read_file    ← 被 shadow
seq 5: tool/result "hello"    ← 被 shadow
seq 6: assistant/msg "..."    ← 被 shadow
                              ──────────────────
seq 7: user/msg "（摘要）"     ← replacement（surfaceOp=replace）
       sourceEventSeqs: [2,3,4,5,6]
       replaceGeneration: 1
```

`deriveMessages()` 投影时自动排除被 shadow 的旧条目。

### 压缩触发

- `agent/pre-step` 检测压力（token 数接近上限）
- `agent/request-error` 上的 canonical context overflow 修复
- `dsh-compaction-tool-result-pruner`：替换冗长的 tool/result

---

## 工作原理

### 第 1 步：实现 surface replacement

```typescript
function compact(session: Session, shadowSeqs: number[], summary: string) {
  session.append('user/message', {
    content: summary,
  }, {
    surfaceOp: 'replace',
    sourceEventSeqs: shadowSeqs,
  })
}
```

### 第 2 步：agent/pre-step 压力检测

```typescript
ctx.on('agent/pre-step', async (data, next) => {
  const tokenCount = estimateTokens(session)
  if (tokenCount > THRESHOLD) {
    compact(session, [2, 3, 4, 5], '（摘要：用户读取了文件）')
  }
  return next(data)
})
```

---

## 试一下

```sh
npx tsx s11_compaction/code.ts
```

观察重点：
- 压缩后 `deriveMessages()` 投影排除被 shadow 的旧条目
- raw log 始终完整可回放
- `replaceGeneration` 递增

---

## 接下来

压缩解决了上下文上限，但子 agent 怎么工作？dsh 的子 agent 不是"开一个新 context"，而是通过 provider seam。

[s12 Subagent](../s12_subagent/) → 子 agent 是另一个 provider。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`docs/subsystems/compaction.md` / `packages/compaction/` — `dsh-compaction-basic` / `dsh-compaction-tool-result-pruner`

</details>
