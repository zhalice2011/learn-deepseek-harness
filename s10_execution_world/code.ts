/**
 * s10: Execution World — fs + subprocess + sandbox 联动迁移
 *
 * 演示：
 * 1. ctx.fs 和 ctx.subprocess 两个 seam
 * 2. local provider 和 mock remote provider
 * 3. ctx.sandbox backend 包装 subprocess
 * 4. 切换 provider 后 consumer 自动迁移
 *
 * 运行：npx tsx s10_execution_world/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    fs: FsService
    subprocess: SubprocessService
    sandbox: SandboxService
  }
}

// ============================================================
// Seam: ctx.fs
// ============================================================

abstract class FsService extends Service {
  abstract read(path: string): Promise<string>
  abstract write(path: string, content: string): Promise<void>
  abstract backend(): string
}

class LocalFsProvider extends FsService {
  private files = new Map<string, string>()
  constructor(ctx: Context) { super(ctx, 'fs') }
  start() {}
  async read(path: string) { return this.files.get(path) ?? '(empty)' }
  async write(path: string, content: string) { this.files.set(path, content); log('LocalFs', `写入 ${path}`) }
  backend() { return 'local-fs' }
}

class RemoteFsProvider extends FsService {
  private remoteFiles = new Map<string, string>()
  constructor(ctx: Context) { super(ctx, 'fs') }
  start() {}
  async read(path: string) { log('RemoteFs', `远程读取 ${path}`); return this.remoteFiles.get(path) ?? '(remote empty)' }
  async write(path: string, content: string) { log('RemoteFs', `远程写入 ${path}`); this.remoteFiles.set(path, content) }
  backend() { return 'remote-sandbox-fs' }
}

// ============================================================
// Seam: ctx.subprocess
// ============================================================

abstract class SubprocessService extends Service {
  abstract exec(cmd: string): Promise<{ stdout: string; stderr: string }>
  abstract backend(): string
}

class LocalSubprocessProvider extends SubprocessService {
  constructor(ctx: Context) { super(ctx, 'subprocess') }
  start() {}
  async exec(cmd: string) {
    log('LocalSubprocess', `本地执行: ${cmd}`)
    return { stdout: `local output of "${cmd}"`, stderr: '' }
  }
  backend() { return 'local-process' }
}

class RemoteSubprocessProvider extends SubprocessService {
  constructor(ctx: Context) { super(ctx, 'subprocess') }
  start() {}
  async exec(cmd: string) {
    log('RemoteSubprocess', `远程沙箱执行: ${cmd}`)
    return { stdout: `remote output of "${cmd}"`, stderr: '' }
  }
  backend() { return 'remote-sandbox-process' }
}

// ============================================================
// Seam: ctx.sandbox
// ============================================================

class SandboxService extends Service {
  private policy = new Set<string>() // 被禁止的命令

  constructor(ctx: Context) { super(ctx, 'sandbox') }
  start() {}

  /** 添加策略：禁止某些命令 */
  deny(cmd: string) {
    this.policy.add(cmd)
    log('sandbox', `deny: ${cmd}`)
  }

  /** 包装 subprocess —— 对调用加围栏 */
  wrap(subprocess: SubprocessService): SubprocessService {
    const sandbox = this
    return new (class extends SubprocessService {
      constructor(ctx: Context) { super(ctx, 'subprocess') }
      start() {}
      async exec(cmd: string) {
        if (sandbox.policy.has(cmd)) {
          return { stdout: '', stderr: `sandbox denied: ${cmd}` }
        }
        log('sandbox', `允许执行: ${cmd}`)
        return subprocess.exec(cmd)
      }
      backend() { return `sandboxed(${subprocess.backend()})` }
    })(this.ctx)
  }
}

// ============================================================
// Consumer: Bash 工具（通过 ctx.fs 和 ctx.subprocess）
// ============================================================

const bashToolPlugin = {
  name: 'bashTool',
  inject: ['fs', 'subprocess'],
  apply(ctx: Context) {
    ctx.on('tool/bash', async (data: { command: string }) => {
      log('bashTool', `执行: ${data.command} (fs=${ctx.fs.backend()}, subprocess=${ctx.subprocess.backend()})`)
      const result = await ctx.subprocess.exec(data.command)
      log('bashTool', `结果: ${result.stdout}`)
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s10', '=== Execution World: 联动迁移 ===\n')

  const app = new App()

  // --- 场景 1: Local providers ---
  log('s10', '--- 场景 1: Local providers ---')
  app.use(LocalFsProvider, LocalSubprocessProvider, SandboxService)
  const ctx = app.ctx
  const bashFiber1 = ctx.plugin(bashToolPlugin)

  ctx.emit('tool/bash', { command: 'ls /tmp' })
  await ctx.fs.write('/tmp/test', 'hello')
  log('s10', `fs backend: ${ctx.fs.backend()}\n`)

  // --- 切换到 Remote providers ---
  log('s10', '--- 切换到 Remote sandbox providers ---')
  await ctx.dispose(bashFiber1)
  const oldFs = ctx.registry.get('fs')?.fibers[0]
  const oldSub = ctx.registry.get('subprocess')?.fibers[0]
  if (oldFs) await ctx.dispose(oldFs)
  if (oldSub) await ctx.dispose(oldSub)

  app.use(RemoteFsProvider, RemoteSubprocessProvider)

  // sandbox 包装 subprocess
  const wrapped = ctx.sandbox.wrap(ctx.subprocess)
  // 替换 ctx.subprocess（教学版直接注册）
  ctx.registerService('subprocess', wrapped as any)

  // 同样的 bash 工具（代码不变）
  ctx.plugin(bashToolPlugin)

  ctx.emit('tool/bash', { command: 'ls /tmp' })
  await ctx.fs.write('/tmp/test', 'hello')
  log('s10', `fs backend: ${ctx.fs.backend()}`)
  log('s10', `subprocess backend: ${ctx.subprocess.backend()}\n`)

  // --- sandbox deny 演示 ---
  log('s10', '--- sandbox deny 演示 ---')
  ctx.sandbox.deny('rm -rf')
  ctx.emit('tool/bash', { command: 'rm -rf' })

  log('s10', '\n=== Execution World 演示完成 ===')
  log('s10', '关键点：切换 provider 后，consumer（bash 工具）自动迁移')
}

main().catch(console.error)
