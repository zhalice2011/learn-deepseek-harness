/**
 * s06: Capability Seam — 三件套：声明、实现、使用
 *
 * 演示：
 * 1. Service Definition（声明 ctx.storage 接口）
 * 2. 两个 Provider（LocalStorage / MemoryStorage）
 * 3. Consumer（通过 ctx.storage 读写，不 import provider）
 * 4. 切换 provider 不改 consumer 代码
 *
 * 运行：npx tsx s06_capability_seam/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

// ============================================================
// Service Definition —— 声明 ctx.storage 接口
// ============================================================

declare module '../shared/cordis' {
  interface Context {
    storage: StorageService
  }
}

abstract class StorageService extends Service {
  abstract get(key: string): Promise<string | null>
  abstract set(key: string, value: string): Promise<void>
  abstract delete(key: string): Promise<void>
  abstract backend(): string // 标识当前 provider
}

// ============================================================
// Provider A: MemoryStorage —— 用 Map 实现
// ============================================================

class MemoryStorageProvider extends StorageService {
  private map = new Map<string, string>()

  constructor(ctx: Context) { super(ctx, 'storage') }
  start() {}

  async get(key: string): Promise<string | null> {
    return this.map.get(key) ?? null
  }
  async set(key: string, value: string): Promise<void> {
    this.map.set(key, value)
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key)
  }
  backend(): string { return 'MemoryMap' }
}

// ============================================================
// Provider B: FileStorage —— 模拟文件存储（教学版用内存模拟）
// ============================================================

class FileStorageProvider extends StorageService {
  private files = new Map<string, string>()

  constructor(ctx: Context) { super(ctx, 'storage') }
  start() {}

  async get(key: string): Promise<string | null> {
    // 模拟文件读取
    return this.files.get(`file://${key}`) ?? null
  }
  async set(key: string, value: string): Promise<void> {
    // 模拟文件写入
    this.files.set(`file://${key}`, value)
    log('FileStorage', `写入文件 file://${key}`)
  }
  async delete(key: string): Promise<void> {
    this.files.delete(`file://${key}`)
  }
  backend(): string { return 'FileSystem' }
}

// ============================================================
// Consumer —— 一个存储工具，通过 ctx.storage 读写
// ============================================================

const storageToolPlugin = {
  name: 'storageTool',
  inject: ['storage'],
  apply(ctx: Context) {
    log('consumer', `storageTool 加载，当前 backend: ${ctx.storage.backend()}`)

    // 注册一个 "save" 工具的调用处理器
    ctx.on('tool/save', async (data: { key: string; value: string }) => {
      await ctx.storage.set(data.key, data.value)
      log('consumer', `save("${data.key}") → 已存储到 ${ctx.storage.backend()}`)
    })

    ctx.on('tool/load', async (data: { key: string }) => {
      const value = await ctx.storage.get(data.key)
      log('consumer', `load("${data.key}") → ${value} (from ${ctx.storage.backend()})`)
    })
  },
}

// ============================================================
// 主程序 —— 演示切换 provider
// ============================================================

async function main() {
  log('s06', '=== Capability Seam: 三件套 ===\n')

  const app = new App()
  const ctx = app.ctx

  // --- 场景 1: 使用 MemoryStorageProvider ---
  log('s06', '--- 场景 1: MemoryStorageProvider ---')
  ctx.plugin(MemoryStorageProvider)
  const toolFiber1 = ctx.plugin(storageToolPlugin)

  // 触发工具调用
  ctx.emit('tool/save', { key: 'name', value: 'dsh' })
  ctx.emit('tool/load', { key: 'name' })

  // --- 切换到 FileStorageProvider ---
  log('s06', '\n--- 切换到 FileStorageProvider ---')
  // 卸载旧 provider 和 consumer
  await ctx.dispose(toolFiber1)
  // 卸载 memory storage
  const memoryFiber = ctx.registry.get('storage')?.fibers[0]
  if (memoryFiber) await ctx.dispose(memoryFiber)

  // 挂载新 provider 和同一个 consumer（代码不变）
  ctx.plugin(FileStorageProvider)
  ctx.plugin(storageToolPlugin)

  // 同样的工具调用
  ctx.emit('tool/save', { key: 'name', value: 'dsh-v2' })
  ctx.emit('tool/load', { key: 'name' })

  log('s06', '\n=== Capability Seam 演示完成 ===')
  log('s06', '关键点：consumer 代码不变，切换 provider 换了整个存储行为')
}

main().catch(console.error)
