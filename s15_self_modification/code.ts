/**
 * s15: Self-Modification — agent 改自己的运行时
 *
 * 演示：
 * 1. list_plugins 工具（agent 查看当前已挂载的插件）
 * 2. mount_plugin 工具（agent 运行时挂载新插件）
 * 3. unmount_plugin 工具（agent 运行时卸载插件）
 * 4. 挂载/卸载的可逆性（effect 回滚）
 *
 * 运行：npx tsx s15_self_modification/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    selfMod: SelfModificationService
  }
  interface Events {
    'tool/list_plugins'(): void
    'tool/mount_plugin'(data: { pluginName: string }): void
    'tool/unmount_plugin'(data: { pluginName: string }): void
  }
}

// ============================================================
// 动态可挂载的插件（示例）
// ============================================================

const weatherPlugin = {
  name: 'weather',
  apply(ctx: Context) {
    ctx.on('weather/query', (city: string) => {
      log('weather', `${city}: 晴天 25°C`)
    })
    log('weather', 'weather 插件已挂载')
  },
}

const calculatorPlugin = {
  name: 'calculator',
  apply(ctx: Context) {
    ctx.on('calc/add', (a: number, b: number) => {
      log('calc', `${a} + ${b} = ${a + b}`)
    })
    log('calc', 'calculator 插件已挂载')
  },
}

// 可用插件注册表
const availablePlugins = new Map<string, any>([
  ['weather', weatherPlugin],
  ['calculator', calculatorPlugin],
])

// ============================================================
// SelfModificationService
// ============================================================

class SelfModificationService extends Service {
  private mountedByAgent = new Map<string, any>() // agent 挂载的 fiber

  constructor(ctx: Context) { super(ctx, 'selfMod') }
  start() {}

  /** 列出当前所有已挂载的插件 */
  listPlugins(): Array<{ name: string; state: string }> {
    const result: Array<{ name: string; state: string }> = []
    for (const [name, info] of this.ctx.registry.entries()) {
      for (const fiber of info.fibers) {
        result.push({ name, state: fiber.state })
      }
    }
    return result
  }

  /** 运行时挂载新插件 */
  mountPlugin(pluginName: string): string {
    const plugin = availablePlugins.get(pluginName)
    if (!plugin) return `错误：未知插件 "${pluginName}"`

    const fiber = this.ctx.plugin(plugin)
    this.mountedByAgent.set(pluginName, fiber)
    return `已挂载 ${pluginName}`
  }

  /** 运行时卸载插件 */
  async unmountPlugin(pluginName: string): Promise<string> {
    const fiber = this.mountedByAgent.get(pluginName)
    if (!fiber) return `错误：${pluginName} 不是 agent 挂载的或已卸载`

    await this.ctx.dispose(fiber) // effect 回滚
    this.mountedByAgent.delete(pluginName)
    return `已卸载 ${pluginName}（所有 effect 已回滚）`
  }
}

// ============================================================
// 自修改工具插件 —— 把三个操作注册为工具
// ============================================================

const selfModToolsPlugin = {
  name: 'selfModTools',
  inject: ['selfMod'],
  apply(ctx: Context) {
    // list_plugins 工具
    ctx.on('tool/list_plugins', () => {
      log('agent', '调用 list_plugins')
      const plugins = ctx.selfMod.listPlugins()
      for (const p of plugins) {
        log('agent', `  - ${p.name} (${p.state})`)
      }
    })

    // mount_plugin 工具
    ctx.on('tool/mount_plugin', (data: { pluginName: string }) => {
      log('agent', `调用 mount_plugin("${data.pluginName}")`)
      const result = ctx.selfMod.mountPlugin(data.pluginName)
      log('agent', `  ${result}`)
    })

    // unmount_plugin 工具
    ctx.on('tool/unmount_plugin', async (data: { pluginName: string }) => {
      log('agent', `调用 unmount_plugin("${data.pluginName}")`)
      const result = await ctx.selfMod.unmountPlugin(data.pluginName)
      log('agent', `  ${result}`)
    })
  },
}

// ============================================================
// 主程序 —— 模拟 agent 自修改
// ============================================================

async function main() {
  log('s15', '=== Self-Modification: agent 改自己的运行时 ===\n')

  const app = new App()
  app.use(SelfModificationService, selfModToolsPlugin)
  const ctx = app.ctx

  // 1. agent 查看当前插件
  log('s15', '--- agent 调用 list_plugins ---')
  ctx.emit('tool/list_plugins')
  log('s15', '')

  // 2. agent 挂载 weather 插件
  log('s15', '--- agent 调用 mount_plugin("weather") ---')
  ctx.emit('tool/mount_plugin', { pluginName: 'weather' })
  log('s15', '')

  // 3. 使用新挂载的插件
  log('s15', '--- 使用 weather 插件 ---')
  ctx.emit('weather/query', '北京')
  log('s15', '')

  // 4. agent 挂载 calculator
  log('s15', '--- agent 调用 mount_plugin("calculator") ---')
  ctx.emit('tool/mount_plugin', { pluginName: 'calculator' })
  ctx.emit('calc/add', 3, 5)
  log('s15', '')

  // 5. 再次列出
  log('s15', '--- agent 再次调用 list_plugins ---')
  ctx.emit('tool/list_plugins')
  log('s15', '')

  // 6. agent 卸载 weather（effect 回滚）
  log('s15', '--- agent 调用 unmount_plugin("weather") ---')
  await new Promise<void>((resolve) => {
    ctx.on('tool/unmount_plugin', async () => {
      // 这个 listener 只是为了让 emit 能 await
    })
    resolve()
  })
  const fiber = (ctx.selfMod as any).mountedByAgent.get('weather')
  if (fiber) {
    const result = await ctx.selfMod.unmountPlugin('weather')
    log('s15', result)
  }
  log('s15', '')

  // 7. 验证 weather 已卸载
  log('s15', '--- 验证 weather 已卸载 ---')
  ctx.emit('weather/query', '上海') // 不应有输出
  log('s15', '(weather listener 已被移除，无输出)')

  log('s15', '\n=== Self-Modification 演示完成 ===')
  log('s15', '关键点：agent 通过工具调用挂载/卸载插件，effect 保证可逆')
}

main().catch(console.error)
