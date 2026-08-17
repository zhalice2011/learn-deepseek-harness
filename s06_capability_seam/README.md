# s06: Capability Seam — 三件套：声明、实现、使用

[s05](../s05_agent_loop/) → [s06](.) → [s07](../s07_tool_pipeline/)

> *"三件套：声明、实现、使用"* — 换一个 provider 换整个产品行为

**Harness 层**: 能力抽象 —— dsh 的第三条不变式。

---

## 问题

dsh 说"换一个 provider 就换整个产品行为"。这个"换"是怎么做到的？

- 把 fs/subprocess provider 指向远程沙箱，Bash/PTY/LSP 随之迁移——无需 provider forks
- 把 LLM provider 从 DeepSeek 换成 Claude Code，整个模型行为变了
- 把 subagent provider 从 in-process 换成 delegation，子 agent 的运行方式完全不同

答案在 **Capability Seam** —— 三件套模型。

---

## 解决方案

理解 Service Definition / Service Provider / Consumer 三件套模型。

### 三件套

```
Service Definition（声明接口）
  "ctx.storage 有 get/set/delete 方法"
         │
         ├── Service Provider A（LocalStorage）
         │   "我用 localStorage 实现 ctx.storage"
         │
         ├── Service Provider B（MemoryStorage）
         │   "我用 Map 实现 ctx.storage"
         │
         └── Consumer（工具 / 其他插件）
             "我通过 ctx.storage 读写，不关心谁是 provider"
```

**一个 seam 完整才有意义**——单独一个角色不是 seam。换 provider 不改 consumer 代码。

### dsh 中的 seam

| Seam | Service Definition | Provider 示例 | Consumer |
|---|---|---|---|
| LLM | `ctx.llm` | DeepSeek / Pi-AI / Claude | agent loop |
| 文件系统 | `ctx.fs` | local / remote-sandbox | read_file 工具 |
| Shell | `ctx.shell` | local-bash / pwsh | bash 工具 |
| 子进程 | `ctx.subprocess` | local-process-tree | PTY/LSP |
| 沙箱 | `ctx.sandbox` | bwrap / Landlock / Seatbelt | fs-sandbox |
| 子 agent | `ctx.subagents` | in-process / delegation | subagent 工具 |

---

## 工作原理

### 第 1 步：定义 Service Definition（声明接口）

```typescript
// 声明 ctx.storage 接口
declare module '../shared/cordis' {
  interface Context {
    storage: StorageService
  }
}

// 抽象基类定义接口
abstract class StorageService extends Service {
  abstract get(key: string): Promise<string | null>
  abstract set(key: string, value: string): Promise<void>
  abstract delete(key: string): Promise<void>
}
```

### 第 2 步：实现两个 Provider

```typescript
// Provider A: 本地存储
class LocalStorageProvider extends StorageService {
  constructor(ctx: Context) { super(ctx, 'storage') }
  start() {}
  async get(key) { /* localStorage */ }
  async set(key, val) { /* localStorage */ }
}

// Provider B: 内存存储
class MemoryStorageProvider extends StorageService {
  private map = new Map<string, string>()
  constructor(ctx: Context) { super(ctx, 'storage') }
  start() {}
  async get(key) { return this.map.get(key) ?? null }
  async set(key, val) { this.map.set(key, val) }
}
```

### 第 3 步：实现 Consumer（通过 ctx.storage，不 import provider）

```typescript
// 一个工具通过 ctx.storage 读写
const storageTool = {
  inject: ['storage'],
  apply(ctx: Context) {
    // consumer 不关心谁是 provider
    ctx.on('tool/call', async (call) => {
      if (call.tool === 'save') {
        await ctx.storage.set(call.args.key, call.args.value)
      }
    })
  },
}
```

### 第 4 步：演示切换 provider 不改 consumer

```typescript
// 用 LocalStorageProvider
ctx.plugin(LocalStorageProvider)
ctx.plugin(storageTool)
// → 数据存到 localStorage

// 换成 MemoryStorageProvider
ctx.dispose(storageToolFiber)
ctx.dispose(localStorageFiber)
ctx.plugin(MemoryStorageProvider)
ctx.plugin(storageTool)
// → 同样的 consumer 代码，数据存到 Map
```

---

## 试一下

```sh
npx tsx s06_capability_seam/code.ts
```

观察重点：
- 切换 provider 时，consumer 代码完全不变
- 不同 provider 产出不同的存储行为
- Consumer 只依赖 `ctx.storage`，不 import 具体实现

---

## 接下来

有了 capability seam，但 dsh 的工具执行不是"调用 → 返回"，而是一条五段管道。为什么？

[s07 Tool Pipeline](../s07_tool_pipeline/) → `tools/pre-execute` → `guard` → `tools/execute` → `tools/post-execute` → `finalizeContent` → `tools/result`。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `docs/architecture.md` — "Capability seams" 章节
- `docs/capability-seams.md` — 能力图（37.9KB）
- `packages/llm/llm/README.md` — LLM seam 的 Service Definition（20KB）
- `packages/fs/` — 文件系统 seam
- `packages/shell/` — Shell seam

**生产实现的关键机制**：
- Provider 切换 = unload 旧 provider + mount 新 provider
- `inject` 的依赖追踪：provider 消失时，所有 consumer 自动卸载并重载
- `isolate` realm 让不同 agent 看到不同 provider 实例
- fs 和 subprocess provider 共享执行世界——指向远程沙箱时联动迁移

</details>
