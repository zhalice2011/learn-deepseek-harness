# s04: Session Log — 模型可见 ⟺ 已记录

[s03](../s03_profile_bundle/) → [s04](.) → [s05](../s05_agent_loop/)

> *"模型可见 ⟺ 已记录"* — append-only 事件日志是单一事实源

**Harness 层**: 数据面 —— dsh 的第二条不变式。

---

## 问题

dsh 说"凡是进模型的必须能从 session log 重建"。这听起来像一句口号，但它是运行时断言：

- 模型这一步看到的消息历史，必须能从 session log 完全重建
- 如果不能重建，说明有"隐形状态"——这是 bug
- 压缩不删除日志，只改投影——raw log 永远完整

为什么这个不变式重要？因为它保证了：
- **可回放**：任何时刻可以从日志重建完整对话
- **可审计**：所有模型可见的内容都有记录
- **可 fork**：从任意 boundary 切出子会话

---

## 解决方案

实现 append-only `SessionEvent` 日志和 `deriveMessages()` 投影，以及 surface 层的 `replace` 操作。

### 核心架构

```
SessionEvent 日志（append-only，不可变）
  │
  │ deriveMessages() 投影
  ▼
Surface（有序投影，支持 replace）
  │
  │ 投影
  ▼
模型可见的消息历史
```

### SessionEvent 类型

```
turn/start     turn/end       —— turn 边界
step/start     step/end       —— step 边界
user/message                  —— 用户消息
assistant/chunk  assistant/message —— 模型输出
tool/call      tool/result    —— 工具调用
request/header                —— 请求元数据
```

### Surface replace（压缩的关键）

压缩不删除日志事件，而是向 surface 追加 replacement 事件：
- `sourceEventSeqs` —— 标记被 shadow 的旧事件
- `replaceGeneration` —— 每次 surface rewrite 递增
- raw log 保持完整，`deriveMessages()` 自动排除被 shadow 的旧条目

---

## 工作原理

### 第 1 步：实现 append-only 事件日志

```typescript
class Session {
  private events: SessionEvent[] = []
  private seq = 0

  append(type: string, data: any): number {
    const seq = this.seq++
    this.events.push({ seq, type, data, timestamp: Date.now() })
    return seq
  }
}
```

### 第 2 步：实现 deriveMessages() 投影

```typescript
function deriveMessages(session: Session): Message[] {
  const messages: Message[] = []
  for (const event of session.events) {
    if (event.type === 'user/message') {
      messages.push({ role: 'user', content: event.data.content })
    } else if (event.type === 'assistant/message') {
      messages.push({ role: 'assistant', content: event.data.content })
    }
    // tool/call, tool/result 等...
  }
  return messages
}
```

### 第 3 步：演示 surface replace（压缩不删日志）

```typescript
// 压缩：追加 replacement 事件，不删旧事件
session.append('user/message', {
  content: '（摘要：之前的对话讨论了...）',
  surfaceOp: 'replace',
  sourceEventSeqs: [2, 3, 4, 5], // shadow 这些旧事件
})
```

### 第 4 步：演示 fork

从 boundary 切出子会话——新 session 继承 boundary 之前的所有事件。

---

## 试一下

```sh
npx tsx s04_session_log/code.ts
```

观察重点：
- `deriveMessages()` 从日志投影出模型可见的消息
- surface replace 后，投影排除被 shadow 的旧条目
- raw log 始终完整可回放
- fork 生成继承前缀的子会话

---

## 接下来

现在有了数据面，但谁来驱动"调模型 → 跑工具 → 重复"？在 claude-code 中，`while True` 是不变内核。在 dsh 中，循环本身是插件。

[s05 Agent Loop](../s05_agent_loop/) → 理解 turn/step 生命周期，以及为什么 loop 可以被替换。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/core/session/README.md` — 完整设计文档（16.5KB）
- `packages/core/session/src/index.ts` — Session 类与 SessionStore（50.7KB）
- `packages/core/session/src/surface.ts` — Surface 投影管理（17.5KB）
- `packages/core/session/src/types.ts` — 事件类型定义（18.7KB）

**生产实现的关键机制**：
- `SESSION_FORMAT_VERSION` —— 日志格式版本化
- `SessionEventMap` 通过 declaration merging 扩展（插件添加自己的事件类型）
- `sourceEventSeqs` / `surfaceOp` / `ignorable` 三个元数据字段
- 运行时不变式断言：`deriveMessages()` 结果必须与日志一致

</details>
