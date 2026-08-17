# s10: Execution World — fs + subprocess + sandbox 联动迁移

[s09](../s09_llm_adapter/) → [s10](.) → [s11](../s11_compaction/)

> *"fs + subprocess + sandbox 联动迁移"* — 把 provider 指向远程沙箱，Bash/PTY/LSP 随之迁移

**Harness 层**: 执行世界 —— 四个 seam 共享一个执行世界。

---

## 问题

dsh 说"把 fs/subprocess provider 指向远程沙箱，Bash/PTY/LSP 随之迁移"。这些能力怎么联动？

- `ctx.fs` — 文件系统 seam
- `ctx.shell` — Shell seam
- `ctx.subprocess` — 子进程 seam
- `ctx.sandbox` — 沙箱 seam

关键是：fs 和 subprocess provider **共享一个执行世界**。指向远程沙箱时，所有 consumer 自动迁移——无需 provider forks。

---

## 解决方案

理解四个 seam 如何共享执行世界，以及切换 provider 时的联动迁移。

### 执行世界联动

```
Local Provider                    Remote Sandbox Provider
─────────────                     ────────────────────────
ctx.fs → local fs                 ctx.fs → remote sandbox fs
ctx.subprocess → local process    ctx.subprocess → remote sandbox
ctx.shell → local bash            ctx.shell → remote sandbox bash
     │                                  │
     └──── Bash/PTY/LSP consumer ───────┘
           （自动跟随 provider 迁移）
```

---

## 工作原理

### 第 1 步：定义 fs 和 subprocess seam

```typescript
abstract class FsService extends Service {
  abstract read(path: string): Promise<string>
  abstract write(path: string, content: string): Promise<void>
}

abstract class SubprocessService extends Service {
  abstract exec(cmd: string): Promise<{ stdout: string; stderr: string }>
}
```

### 第 2 步：实现 local 和 remote provider

```typescript
class LocalFsProvider extends FsService { /* 本地 fs */ }
class RemoteFsProvider extends FsService { /* 远程沙箱 fs */ }
```

### 第 3 步：sandbox backend 包装 subprocess

```typescript
class SandboxService extends Service {
  wrap(subprocess: SubprocessService): SubprocessService {
    // 对 subprocess 的调用加围栏
  }
}
```

### 第 4 步：切换 provider 后所有 consumer 自动迁移

---

## 试一下

```sh
npx tsx s10_execution_world/code.ts
```

观察重点：
- local provider 和 remote provider 产出不同行为
- 切换 provider 后，consumer（bash 工具）自动迁移
- sandbox 包装对 subprocess 加围栏

---

## 接下来

执行世界可迁移了，但上下文总会满。dsh 怎么压缩？压缩会不会破坏 session log 的不可变性？

[s11 Compaction](../s11_compaction/) → 压缩不改日志，只改投影。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`docs/subsystems/filesystem.md` / `shell.md` / `sandbox.md` / `subprocess.md` / `packages/bundle/base/cordis.patch.yml`（平台门控 `!!js process.platform`）

</details>
