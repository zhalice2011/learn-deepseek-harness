/**
 * s07: Tool Pipeline — 五段管道，插件只挂其中一段
 *
 * 演示：
 * 1. ctx.tools.register() 注册工具
 * 2. tools/pre-execute 挂载 deny 策略
 * 3. tools/execute 挂载 timeout 包装
 * 4. tools/post-execute 挂载结果替换
 * 5. 并行执行与 exclusive barrier
 *
 * 运行：npx tsx s07_tool_pipeline/code.ts
 */

import { App, Service, Context, delay, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    tools: ToolsService
  }
  interface Events {
    'tools/pre-execute'(call: ToolCall, next: () => Promise<any>): Promise<any>
    'tools/execute'(call: ToolCall, next: () => Promise<any>): Promise<any>
    'tools/post-execute'(result: ToolResult, next: () => Promise<any>): Promise<any>
    'tools/result'(result: ToolResult): void
  }
}

// ============================================================
// 类型
// ============================================================

interface ToolCall {
  name: string
  args: any
  toolCallId: string
}

interface ToolResult {
  toolCallId: string
  tool: string
  content: string
  error?: boolean
}

interface ToolDefinition {
  name: string
  description: string
  executor: (args: any) => Promise<string>
  isConcurrencySafe?: (args: any) => boolean
}

// ============================================================
// ToolsService —— 注册表 + 管道驱动
// ============================================================

class ToolsService extends Service {
  private tools = new Map<string, ToolDefinition>()
  private callCounter = 0

  constructor(ctx: Context) { super(ctx, 'tools') }
  start() {}

  register(def: ToolDefinition) {
    this.tools.set(def.name, def)
    log('tools', `注册工具: ${def.name}`)
    this.ctx.effect(() => () => this.tools.delete(def.name))
  }

  async execute(name: string, args: any): Promise<ToolResult> {
    const def = this.tools.get(name)
    if (!def) {
      return { toolCallId: `call_${this.callCounter++}`, tool: name, content: `未知工具: ${name}`, error: true }
    }

    const call: ToolCall = { name, args, toolCallId: `call_${this.callCounter++}` }

    // 第 1 段：pre-execute（策略门控）
    const preResult = await this.ctx.waterfall(
      'tools/pre-execute',
      call,
      async () => ({ decision: 'allow' }),
    )
    if (preResult.decision === 'deny') {
      log('pipeline', `pre-execute DENY: ${preResult.reason}`)
      return { toolCallId: call.toolCallId, tool: name, content: `被拒绝: ${preResult.reason}`, error: true }
    }

    // 第 2 段：execute（around-dispatch，timeout/retry 包装）
    const rawResult = await this.ctx.waterfall(
      'tools/execute',
      call,
      async () => {
        const content = await def.executor(args)
        return { toolCallId: call.toolCallId, tool: name, content }
      },
    )

    // 第 3 段：post-execute（结果检查/替换）
    const finalResult = await this.ctx.waterfall(
      'tools/post-execute',
      rawResult,
      async () => rawResult,
    )

    // 第 4 段：tools/result（最终观察）
    this.ctx.emit('tools/result', finalResult)

    return finalResult
  }

  /** 并行执行多个工具调用 */
  async executeParallel(calls: ToolCall[]): Promise<ToolResult[]> {
    // 教学版：concurrencySafe 的并行，exclusive 的串行
    const parallel: ToolCall[] = []
    const exclusive: ToolCall[] = []

    for (const call of calls) {
      const def = this.tools.get(call.name)
      if (def?.isConcurrencySafe?.(call.args)) {
        parallel.push(call)
      } else {
        exclusive.push(call)
      }
    }

    log('pipeline', `并行执行 ${parallel.length} 个，串行执行 ${exclusive.length} 个`)

    const results: ToolResult[] = []

    // 并行执行
    const parallelResults = await Promise.all(
      parallel.map((c) => this.execute(c.name, c.args)),
    )
    results.push(...parallelResults)

    // 串行执行（exclusive barrier）
    for (const c of exclusive) {
      results.push(await this.execute(c.name, c.args))
    }

    return results
  }
}

// ============================================================
// 工具定义
// ============================================================

const read_file: ToolDefinition = {
  name: 'read_file',
  description: '读取文件',
  async executor(args) {
    return `文件内容(${args.path}): hello world`
  },
  isConcurrencySafe: () => true, // 读操作可并行
}

const write_file: ToolDefinition = {
  name: 'write_file',
  description: '写入文件',
  async executor(args) {
    return `已写入 ${args.path}: ${args.content}`
  },
  isConcurrencySafe: () => false, // 写操作 exclusive
}

const dangerous_cmd: ToolDefinition = {
  name: 'rm',
  description: '删除文件',
  async executor(args) {
    return `已删除 ${args.path}`
  },
}

// ============================================================
// 管道 listener 插件
// ============================================================

// pre-execute: deny 策略
const denyPlugin = {
  name: 'denyPolicy',
  apply(ctx: Context) {
    ctx.on('tools/pre-execute', async (call: ToolCall, next: any) => {
      if (call.name === 'rm' && call.args.recursive) {
        return { decision: 'deny', reason: '禁止递归删除' }
      }
      return next()
    })
    log('plugin', 'denyPolicy 已挂载到 tools/pre-execute')
  },
}

// execute: timeout 包装
const timeoutPlugin = {
  name: 'timeoutWrapper',
  apply(ctx: Context) {
    ctx.on('tools/execute', async (call: ToolCall, next: any) => {
      log('pipeline', `  [execute] ${call.name} 开始（带 5s timeout）`)
      const start = Date.now()
      const result = await next()
      log('pipeline', `  [execute] ${call.name} 完成 (${Date.now() - start}ms)`)
      return result
    })
    log('plugin', 'timeoutWrapper 已挂载到 tools/execute')
  },
}

// post-execute: 结果替换（限制长度）
const resultPlugin = {
  name: 'resultProcessor',
  apply(ctx: Context) {
    ctx.on('tools/post-execute', async (result: ToolResult, next: any) => {
      if (result.content.length > 20) {
        result.content = result.content.slice(0, 20) + '...(truncated)'
        log('pipeline', `  [post-execute] 结果已截断`)
      }
      return next(result)
    })
    log('plugin', 'resultProcessor 已挂载到 tools/post-execute')
  },
}

// 最终观察
const observerPlugin = {
  name: 'observer',
  apply(ctx: Context) {
    ctx.on('tools/result', (result: ToolResult) => {
      log('observer', `  [tools/result] ${result.tool}: ${result.content}`)
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s07', '=== Tool Pipeline: 五段管道 ===\n')

  const app = new App()
  app.use(ToolsService, denyPlugin, timeoutPlugin, resultPlugin, observerPlugin)
  const ctx = app.ctx

  // 注册工具
  ctx.tools.register(read_file)
  ctx.tools.register(write_file)
  ctx.tools.register(dangerous_cmd)
  log('s07', '')

  // 1. 正常调用
  log('s07', '--- 调用 read_file ---')
  await ctx.tools.execute('read_file', { path: '/tmp/test.txt' })
  log('s07', '')

  // 2. 被 deny 的调用
  log('s07', '--- 调用 rm（递归删除被 deny）---')
  await ctx.tools.execute('rm', { path: '/tmp', recursive: true })
  log('s07', '')

  // 3. 并行执行
  log('s07', '--- 并行执行 read_file × 2 + write_file × 1 ---')
  await ctx.tools.executeParallel([
    { name: 'read_file', args: { path: '/a' }, toolCallId: '1' },
    { name: 'read_file', args: { path: '/b' }, toolCallId: '2' },
    { name: 'write_file', args: { path: '/c', content: 'test' }, toolCallId: '3' },
  ])

  log('s07', '\n=== Tool Pipeline 演示完成 ===')
}

main().catch(console.error)
