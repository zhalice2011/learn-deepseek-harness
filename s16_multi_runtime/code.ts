/**
 * s16: Multi-Runtime — 一棵树，多种形态
 *
 * 演示：
 * 1. base bundle —— 所有形态共享的核心插件
 * 2. web-app bundle —— WebServer + API 端点
 * 3. headless bundle —— 一次性 runner
 * 4. sdk bundle —— JSON-RPC 服务器
 * 5. 同一棵树通过不同 bundle 产出不同形态
 *
 * 运行：npx tsx s16_multi_runtime/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

// ============================================================
// 类型定义
// ============================================================

interface BundleEntry {
  id: string
  plugin: any
  config: Record<string, any>
}

interface Bundle {
  id: string
  entries: BundleEntry[]
}

// ============================================================
// Context 类型扩展
// ============================================================

declare module '../shared/cordis' {
  interface Context {
    session: SessionService
    tools: ToolsService
    agentLoop: AgentLoopService
    webServer: WebServerService
    runner: RunnerService
    rpcServer: RpcServerService
  }
  interface Events {
    'runtime/start'(): void
    'runtime/shutdown'(): void
  }
}

// ============================================================
// Base 层插件 —— 所有形态共享
// ============================================================

class SessionService extends Service {
  events: any[] = []
  constructor(ctx: Context) { super(ctx, 'session') }
  start() { log('session', '启动 (append-only 事件日志)') }
}

class ToolsService extends Service {
  registered = new Map<string, any>()
  constructor(ctx: Context) { super(ctx, 'tools') }
  start() { log('tools', `启动 (已注册 ${this.registered.size} 个工具)`) }
  register(name: string, executor: any) {
    this.registered.set(name, executor)
    this.ctx.effect(() => this.registered.delete(name))
  }
}

class AgentLoopService extends Service {
  constructor(ctx: Context) { super(ctx, 'agentLoop') }
  start() { log('agentLoop', '启动 (可替换的 loop 插件)') }

  async runTurn(agent: string, input: string): Promise<string> {
    log('agentLoop', `\n--- turn (agent=${agent}) ---`)
    log('agentLoop', `input: ${input}`)
    // 教学版：模拟一次模型调用 + 工具执行
    const result = `已处理: ${input}`
    log('agentLoop', `output: ${result}`)
    return result
  }
}

// ============================================================
// Web bundle 插件
// ============================================================

class WebServerService extends Service {
  port = 3000
  routes = new Map<string, Function>()
  running = false
  constructor(ctx: Context) { super(ctx, 'webServer') }
  start() {
    log('webServer', `启动 (port=${this.port})`)
    this.running = true
  }
  registerRoute(path: string, handler: Function) {
    this.routes.set(path, handler)
    log('webServer', `  注册路由 ${path}`)
  }
  async handleRequest(path: string, body: any): Promise<string> {
    const handler = this.routes.get(path)
    if (!handler) return '404 Not Found'
    return handler(body)
  }
}

const apiRoutePlugin = {
  name: 'apiRoute',
  inject: ['webServer', 'agentLoop'],
  apply(ctx: Context) {
    ctx.webServer.registerRoute('/api/chat', async (body: any) => {
      log('api', `收到请求: ${JSON.stringify(body)}`)
      const result = await ctx.agentLoop.runTurn('web-agent', body.input)
      return JSON.stringify({ ok: true, result })
    })
    log('apiRoute', 'API 路由已注册到 webServer')
  },
}

// ============================================================
// Headless bundle 插件
// ============================================================

class RunnerService extends Service {
  mode: 'oneshot' | 'daemon' = 'oneshot'
  constructor(ctx: Context) { super(ctx, 'runner') }
  start() { log('runner', `启动 (mode=${this.mode})`) }

  async runOnce(input: string): Promise<void> {
    log('runner', `一次性执行: ${input}`)
    // 调 agent loop 跑一个 turn，然后退出
    await this.ctx.agentLoop.runTurn('headless-agent', input)
    log('runner', '执行完毕，进程退出')
  }
}

const headlessRunnerPlugin = {
  name: 'headlessRunner',
  inject: ['runner', 'agentLoop'],
  apply(ctx: Context) {
    // runner 启动后自动执行
    log('headless', 'headless runner 插件已挂载')
  },
}

// ============================================================
// SDK bundle 插件
// ============================================================

class RpcServerService extends Service {
  protocol = 'jsonrpc'
  methods = new Map<string, Function>()
  constructor(ctx: Context) { super(ctx, 'rpcServer') }
  start() { log('rpcServer', `启动 (protocol=${this.protocol})`) }
  registerMethod(name: string, handler: Function) {
    this.methods.set(name, handler)
    log('rpcServer', `  注册方法 ${name}`)
  }
  async handleRpc(method: string, params: any): Promise<any> {
    const handler = this.methods.get(method)
    if (!handler) throw new Error(`未知方法: ${method}`)
    return handler(params)
  }
}

const sdkRpcPlugin = {
  name: 'sdkRpc',
  inject: ['rpcServer', 'agentLoop'],
  apply(ctx: Context) {
    ctx.rpcServer.registerMethod('chat', async (params: any) => {
      log('rpc', `收到 RPC chat: ${JSON.stringify(params)}`)
      return ctx.agentLoop.runTurn('sdk-agent', params.input)
    })
    ctx.rpcServer.registerMethod('tools.list', async () => {
      return [...ctx.tools.registered.keys()]
    })
    log('sdkRpc', 'RPC 方法已注册到 rpcServer')
  },
}

// ============================================================
// Bundle 定义
// ============================================================

// base bundle —— 所有形态的第一层
const baseBundle: Bundle = {
  id: 'base',
  entries: [
    { id: 'session', plugin: SessionService, config: {} },
    { id: 'tools', plugin: ToolsService, config: {} },
    { id: 'agentLoop', plugin: AgentLoopService, config: {} },
  ],
}

// web-app bundle —— Web 形态独有
const webAppBundle: Bundle = {
  id: 'web-app',
  entries: [
    { id: 'webServer', plugin: WebServerService, config: { port: 3000 } },
    { id: 'apiRoute', plugin: apiRoutePlugin, config: {} },
  ],
}

// headless bundle —— 无头 runner
const headlessBundle: Bundle = {
  id: 'headless',
  entries: [
    { id: 'runner', plugin: RunnerService, config: { mode: 'oneshot' } },
    { id: 'headlessRunner', plugin: headlessRunnerPlugin, config: {} },
  ],
}

// sdk bundle —— JSON-RPC 服务器
const sdkBundle: Bundle = {
  id: 'sdk',
  entries: [
    { id: 'rpcServer', plugin: RpcServerService, config: { protocol: 'jsonrpc' } },
    { id: 'sdkRpc', plugin: sdkRpcPlugin, config: {} },
  ],
}

// ============================================================
// Profile loader —— 从空根叠加 bundle
// ============================================================

function loadProfile(profileName: string, bundles: Bundle[]): Context {
  log('loader', `\n加载 profile "${profileName}"`)

  const ctx = new Context()
  const loadedPlugins = new Set<string>()

  for (const bundle of bundles) {
    log('loader', `  叠加 bundle: ${bundle.id}`)
    for (const entry of bundle.entries) {
      log('loader', `    挂载 ${entry.id}`)
      ctx.plugin(entry.plugin)
      // config 注入
      const service = ctx.get(entry.id)
      if (service) {
        Object.assign(service, entry.config)
      }
      loadedPlugins.add(entry.id)
    }
  }

  log('loader', `  插件树: ${[...loadedPlugins].join(' → ')}`)
  return ctx
}

// ============================================================
// 主程序 —— 演示三种形态
// ============================================================

async function main() {
  log('s16', '=== Multi-Runtime: 一棵树，多种形态 ===\n')

  // ---- 形态 1: Web ----
  log('s16', '═══════════════════════════════════════')
  log('s16', '形态 1: Web 应用')
  log('s16', '═══════════════════════════════════════')

  const webCtx = loadProfile('web', [baseBundle, webAppBundle])
  log('s16', '\n模拟浏览器请求:')
  const webResult = await webCtx.webServer.handleRequest('/api/chat', { input: '帮我分析数据' })
  log('s16', `HTTP 响应: ${webResult}`)

  // ---- 形态 2: Headless ----
  log('s16', '\n═══════════════════════════════════════')
  log('s16', '形态 2: Headless Runner')
  log('s16', '═══════════════════════════════════════')

  const headlessCtx = loadProfile('headless', [baseBundle, headlessBundle])
  log('s16', '\n模拟 CLI 执行:')
  await headlessCtx.runner.runOnce('生成测试报告')

  // ---- 形态 3: SDK ----
  log('s16', '\n═══════════════════════════════════════')
  log('s16', '形态 3: JSON-RPC SDK')
  log('s16', '═══════════════════════════════════════')

  const sdkCtx = loadProfile('sdk', [baseBundle, sdkBundle])
  log('s16', '\n模拟 RPC 调用:')
  const rpcResult = await sdkCtx.rpcServer.handleRpc('chat', { input: '检查代码风格' })
  log('s16', `RPC 响应: ${rpcResult}`)
  const toolsList = await sdkCtx.rpcServer.handleRpc('tools.list', {})
  log('s16', `RPC tools.list: ${toolsList}`)

  // ---- 对比 ----
  log('s16', '\n═══════════════════════════════════════')
  log('s16', '对比总结')
  log('s16', '═══════════════════════════════════════')
  log('s16', 'base 层（session + tools + agentLoop）在三种形态中完全一致')
  log('s16', 'web-app:  + webServer + apiRoute  → HTTP 服务')
  log('s16', 'headless: + runner               → 一次性执行')
  log('s16', 'sdk:      + rpcServer + sdkRpc   → JSON-RPC 协议')
  log('s16', '换 bundle 不换代码，这就是"一棵树，多种形态"')

  log('s16', '\n=== Multi-Runtime 演示完成 ===')
}

main().catch(console.error)
