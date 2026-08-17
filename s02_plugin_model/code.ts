/**
 * s02: Plugin Model — 注册即 effect，卸载即回滚
 *
 * 演示：
 * 1. 插件两种形态（函数式 / 类式）
 * 2. inject 决定加载顺序（非文件顺序）
 * 3. ctx.effect() 注册可回滚 effect
 * 4. 卸载时所有注册自动回滚
 * 5. scope 隔离（isolate group）
 *
 * 运行：npx tsx s02_plugin_model/code.ts
 */

import { App, Service, Context, delay, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    toolRegistry: ToolRegistryService
  }
}

// ============================================================
// ToolRegistry —— Service 类式插件
// ============================================================

class ToolRegistryService extends Service {
  private tools = new Map<string, Function>()

  constructor(ctx: Context) {
    super(ctx, 'toolRegistry')
  }

  start() {}

  register(name: string, handler: Function) {
    this.tools.set(name, handler)
    // 注册工具也是 effect —— 卸载自动移除
    this.ctx.effect(() => {
      return () => {
        this.tools.delete(name)
        log('toolRegistry', `工具 "${name}" 已移除（disposer 回滚）`)
      }
    })
    log('toolRegistry', `注册工具 "${name}"`)
  }

  call(name: string, ...args: any[]): any {
    const handler = this.tools.get(name)
    if (!handler) throw new Error(`未知工具: ${name}`)
    return handler(...args)
  }

  list(): string[] {
    return [...this.tools.keys()]
  }
}

// ============================================================
// ToolConsumer —— 函数式插件，inject 依赖 toolRegistry
// ============================================================

// 注意：consumer 声明依赖 toolRegistry
// 即使 consumer 先挂载，Cordis 也保证 registry 先就绪
const toolConsumer = {
  name: 'toolConsumer',
  inject: ['toolRegistry'],
  apply(ctx: Context) {
    // 注册两个工具
    ctx.toolRegistry.register('echo', (msg: string) => `[echo] ${msg}`)
    ctx.toolRegistry.register('upper', (msg: string) => msg.toUpperCase())

    // 注册一个 event listener（也是 effect）
    ctx.on('tools/called', (name: string) => {
      log('listener', `检测到工具调用: ${name}`)
    })

    // 调用工具
    log('consumer', `调用 echo: ${ctx.toolRegistry.call('echo', 'hello')}`)
    log('consumer', `调用 upper: ${ctx.toolRegistry.call('upper', 'world')}`)
    log('consumer', `当前工具列表: ${ctx.toolRegistry.list().join(', ')}`)
  },
}

// ============================================================
// 第二个 consumer —— 演示多个插件共享同一 registry
// ============================================================

const anotherConsumer = {
  name: 'anotherConsumer',
  inject: ['toolRegistry'],
  apply(ctx: Context) {
    ctx.toolRegistry.register('reverse', (msg: string) => msg.split('').reverse().join(''))
    log('another', `注册 reverse，当前工具: ${ctx.toolRegistry.list().join(', ')}`)
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s02', '=== Plugin Model: 注册即 effect，卸载即回滚 ===\n')

  const app = new App()
  const ctx = app.ctx

  // 1. 先挂载 registry（provider）
  ctx.plugin(ToolRegistryService)
  log('s02', '挂载 ToolRegistryService\n')

  // 2. 故意先挂载 consumer（inject 会保证正确顺序）
  const consumerFiber = ctx.plugin(toolConsumer)
  log('s02', '')

  // 3. 挂载第二个 consumer
  const anotherFiber = ctx.plugin(anotherConsumer)
  log('s02', '')

  // 4. 触发 event
  log('s02', '--- 触发 tools/called 事件 ---')
  ctx.emit('tools/called', 'echo')
  log('s02', '')

  // 5. 卸载第一个 consumer —— 演示回滚
  log('s02', '--- 卸载 toolConsumer（演示 disposer 逆序回滚）---')
  await ctx.dispose(consumerFiber)
  log('s02', `卸载后工具列表: ${ctx.toolRegistry.list().join(', ')}`)
  log('s02', '(echo 和 upper 被移除，reverse 仍在)\n')

  // 6. 卸载第二个 consumer
  log('s02', '--- 卸载 anotherConsumer ---')
  await ctx.dispose(anotherFiber)
  log('s02', `最终工具列表: [${ctx.toolRegistry.list().join(', ')}]`)
  log('s02', '(reverse 也被移除，registry 现在是空的)\n')

  log('s02', '=== Plugin Model 演示完成 ===')
}

main().catch(console.error)
