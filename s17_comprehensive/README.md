# s17: Comprehensive — 所有插件，一棵树

[s16](../s16_multi_runtime/) → [s17](.)

> *"所有插件，一棵树"* — 从空根到完整 dsh，全景回顾

**Harness 层**: 全景层 —— 组合 vs 叠加的终极对比。

---

## 问题

把前 16 课的所有插件挂到同一棵树上，会是什么样子？一条完整的请求从进入系统到返回结果，经过哪些插件、哪些事件、哪些管道？

---

## 解决方案

组装一个完整的迷你 dsh：Cordis + session + agent-loop + tools + llm + fs + shell + sandbox + compaction + preset，运行一个真实任务。

### 完整插件树

```
root
├── session          (s04) — append-only 事件日志
├── agentLoop        (s05) — 可替换的 loop 插件
├── tools            (s07) — 五段管道
│   └── read_file / write_file / list_files
├── systemPrompt     (s08) — 运行时组装
├── llm              (s09) — LLM adapter seam
│   └── mockAdapter
├── fs               (s10) — 文件系统 seam
│   └── memoryProvider
├── sandbox          (s10) — 沙箱包装
├── compaction       (s11) — surface replacement
├── preset           (s13) — per-session 能力组合
│   └── code-agent preset
├── hooks            (s14) — 事件扩展点
└── selfMod          (s15) — agent 自修改
```

### 一条请求的完整旅程

```
用户输入 → turn/start → agent/pre-step(waterfall)
  → step/start → deriveMessages() → system-prompt/assemble
  → agent/request → llm/stream → assistant/message
  → tool/call → tools/pre-execute → guard → tools/execute → tools/post-execute → tools/result
  → step/end → [continue or] turn/end
```

---

## 工作原理

### 第 1 步：组装插件树

```typescript
const app = new App()
app.use(
  SessionService,        // s04: 数据面
  ToolsService,          // s07: 工具管道
  SystemPromptService,   // s08: prompt 组装
  LLMService,            // s09: LLM seam
  MockLLMAdapter,        // s09: mock provider
  FsService,             // s10: 文件系统
  SandboxService,        // s10: 沙箱
  CompactionService,     // s11: 压缩
  PresetService,         // s13: preset
  AgentLoopService,      // s05: agent loop（最后挂，依赖前面所有服务）
)
```

### 第 2 步：注册工具

```typescript
ctx.tools.register('read_file', { executor: (args) => ctx.fs.read(args.path) })
ctx.tools.register('write_file', { executor: (args) => ctx.fs.write(args.path, args.content) })
```

工具通过 capability seam（s06）消费 fs 服务，切换 provider 不改工具代码。

### 第 3 步：应用 preset

```typescript
ctx.preset.apply('code-agent')  // bash + fs + 工具呈现 = native
```

Preset 限制 agent 可见工具集，设置呈现模式。

### 第 4 步：运行完整 turn

```typescript
await ctx.agentLoop.runTurn('main-agent', '读取 config.json 并更新版本号')
```

Loop 内部：调模型 → 模型返回工具调用 → 五段管道执行 → 结果回写 → 继续调模型 → 直到无工具调用。

---

## 试一下

```sh
npx tsx s17_comprehensive/code.ts
```

观察重点：
- 所有 16 课的插件在同一棵树上协同工作
- 一条请求经过完整的 turn/step 生命周期
- 工具调用经过五段管道（pre-execute → execute → post-execute）
- System prompt 在运行时组装
- Mock LLM 返回预设的工具调用序列
- Preset 限制工具可见性
- 压缩在压力时触发（surface replacement）

---

## 组合 vs 叠加：终极对比

| 维度 | claude-code | dsh |
|---|---|---|
| **loop 地位** | 不可变内核 | 可替换插件 |
| **扩展方式** | 在 loop 上加代码 | 挂载新插件，不改 loop |
| **数据面** | 隐式 | session log 单一事实源 |
| **能力抽象** | 直接实现 | Capability seam 三件套 |
| **配置方式** | 代码硬编码 | profile + bundle + patch |
| **压缩** | 改消息列表 | surface replacement 不改日志 |
| **子 agent** | fresh messages | provider seam |
| **多形态** | 单一形态 | 一棵树多形态 |

**核心洞察**：claude-code 教你"造一辆车"——loop 是引擎，机制是轮子。dsh 教你"造一个造车的工厂"——每个零件都是可插拔模块，连引擎都能换。

---

## 三条核心不变式回顾

1. **一切皆插件** — 没有特权内核。模型适配器、工具注册表、会话日志、agent loop 本身，全部是可替换的 Cordis 插件。注册是 effect，卸载即回滚。
2. **Model-visible ⟺ Logged** — 凡是进模型的必须能从 session log 重建。这不是约定，是运行时断言。
3. **Capability Seam 三件套** — 每个可替换能力 = Service Definition + Service Provider + Consumer。换一个 provider 就换整个产品行为。

---

## 17 课回顾

| 课 | 主题 | 核心概念 |
|---|---|---|
| s01 | Cordis Primer | ctx / effect / event / waterfall |
| s02 | Plugin Model | 注册即 effect，卸载即回滚 |
| s03 | Profile & Bundle | 分层叠出整棵树 |
| s04 | Session Log | 模型可见 ⟺ 已记录 |
| s05 | Agent Loop | 连 loop 都是插件 |
| s06 | Capability Seam | 三件套：声明、实现、使用 |
| s07 | Tool Pipeline | 五段管道 |
| s08 | System Prompt | 运行时组装 |
| s09 | LLM Adapter | 一个 seam，换 provider 换整个产品 |
| s10 | Execution World | fs + subprocess + sandbox 联动迁移 |
| s11 | Compaction | 压缩不改日志，只改投影 |
| s12 | Subagent | 子 agent 是另一个 provider |
| s13 | Preset Composition | 每会话能力组合 |
| s14 | Hooks & Events | 事件是扩展点，不改 loop |
| s15 | Self-Modification | agent 改自己的运行时 |
| s16 | Multi-Runtime | 一棵树，多种形态 |
| s17 | Comprehensive | 所有插件，一棵树 |

---

## 接下来

你已经走完了从空根到完整 dsh 的全部 17 课。接下来：

- 精读 `docs/architecture.md` — 全景架构文档
- 运行 `dsh --dump-config` — 查看生产环境的实际组合树
- 阅读 `AGENTS.md` — 工程规范
- 尝试写自己的插件，挂到树上

> *插件化 agent 平台的精髓：不是写一个强大的 agent，而是让每个零件都可替换。*

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：

- `docs/architecture.md` — 全景架构文档，所有子系统的关系图
- `AGENTS.md` — 工程规范（Registrations are effects / Model-visible ⟺ logged）
- `dsh --dump-config` — 实际组合树，profile + bundle + patch 的最终结果

**生产实现与教学版的差异**：
- 生产版 dsh 有 100+ 个包，教学版只覆盖核心 17 课的概念
- 生产版 agent loop 包含完整的重试、超时、错误恢复、context overflow 处理
- 生产版工具管道包含 Code Mode、工具 UI 渲染、并行执行池
- 生产版 session log 支持 fork、replay、跨进程同步
- 生产版 compaction 有多种策略（basic / tool-result-pruner / context-overflow-fix）

</details>
