/**
 * s17: Comprehensive — 所有插件，一棵树
 *
 * 演示：
 * 1. 组装完整的迷你 dsh（session + tools + llm + fs + sandbox + compaction + preset + agentLoop）
 * 2. 运行一个完整 turn：调模型 → 工具管道 → 结果回写 → 继续
 * 3. 所有 16 课的机制在同一棵树上协同工作
 *
 * 运行：npx tsx s17_comprehensive/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

// ============================================================
// 类型扩展 —— 所有服务的 declaration merging
// ============================================================

declare module '../shared/cordis' {
  interface Context {
    session: SessionService
    tools: ToolsService
    systemPrompt: SystemPromptService
    llm: LLMService
    fs: FsService
    sandbox: SandboxService
    compaction: CompactionService
    preset: PresetService
    agentLoop: AgentLoopService
  }
  interface Events {
    'turn/start'(data: { agent: string; input: string }): void
    'turn/end'(data: { agent: string }): void
    'step/start'(data: { step: number }): void
    'step/end'(data: { step: number }): void
    'assistant/message'(data: { content: string; toolCalls?: ToolCall[] }): void
    'tool/call'(data: ToolCall): void
    'tool/result'(data: { toolCallId: string; content: string }): void
    'session/event'(data: { seq: number; type: string; data: any }): void
    'agent/pre-step'(data: { agent: string; input: string; step: number }, next: () => Promise<any>): Promise<any>
    'system-prompt/assemble'(sections: string[], next: () => Promise<string[]>): Promise<string[]>
    'agent/request'(data: { messages: any[] }, next: () => Promise<any>): Promise<any>
    'llm/stream'(data: { messages: any[]; adapter: string }, next: () => Promise<any>): Promise<any>
    'tools/pre-execute'(data: { tool: string; args: any }, next: () => Promise<boolean>): Promise<boolean>
    'tools/execute'(data: { tool: string; args: any }, next: () => Promise<string>): Promise<string>
    'tools/post-execute'(data: { tool: string; result: string }, next: () => Promise<string>): Promise<string>
  }
}

interface ToolCall {
  tool: string
  args: Record<string, any>
}

interface ToolDefinition {
  name: string
  description: string
  executor: (args: Record<string, any>) => Promise<string>
  concurrencySafe?: boolean
}

// ============================================================
// s04: Session Log — append-only 事件日志
// ============================================================

interface SessionEvent {
  seq: number
  type: string
  data: any
  surfaceOp?: 'replace'
  sourceEventSeqs?: number[]
}

class SessionService extends Service {
  events: SessionEvent[] = []
  private seqCounter = 0
  replaceGeneration = 0

  constructor(ctx: Context) { super(ctx, 'session') }
  start() { log('session', '启动 (append-only 事件日志)') }

  append(type: string, data: any): number {
    const seq = ++this.seqCounter
    this.events.push({ seq, type, data })
    this.ctx.emit('session/event', { seq, type, data })
    return seq
  }

  /** surface replacement（s11 压缩用） */
  replace(sourceSeqs: number[], summary: string): void {
    this.replaceGeneration++
    this.events.push({
      seq: ++this.seqCounter,
      type: 'user/message',
      data: { content: summary },
      surfaceOp: 'replace',
      sourceEventSeqs: sourceSeqs,
    })
    log('session', `surface replace gen=${this.replaceGeneration} (shadow ${sourceSeqs.length} 事件)`)
  }

  /** 投影出模型可见消息 */
  deriveMessages(): any[] {
    const shadowed = new Set<number>()
    for (const ev of this.events) {
      if (ev.surfaceOp === 'replace' && ev.sourceEventSeqs) {
        for (const s of ev.sourceEventSeqs) shadowed.add(s)
      }
    }
    const messages: any[] = []
    for (const ev of this.events) {
      if (shadowed.has(ev.seq)) continue
      if (ev.surfaceOp === 'replace') {
        messages.push({ role: 'user', content: ev.data.content })
      } else if (ev.type === 'user/message') {
        messages.push({ role: 'user', content: ev.data.content })
      } else if (ev.type === 'assistant/message') {
        messages.push({ role: 'assistant', content: ev.data.content })
      } else if (ev.type === 'tool/result') {
        messages.push({ role: 'tool', content: ev.data.content })
      }
    }
    return messages
  }

  get totalEvents(): number { return this.events.length }
}

// ============================================================
// s07: Tools — 五段管道
// ============================================================

class ToolsService extends Service {
  private registry = new Map<string, ToolDefinition>()
  // s13: preset restriction
  private restrictions: Set<string> | null = null
  private presentation: 'native' | 'code' = 'native'

  constructor(ctx: Context) { super(ctx, 'tools') }
  start() { log('tools', `启动 (已注册 ${this.registry.size} 个工具)`) }

  register(def: ToolDefinition) {
    this.registry.set(def.name, def)
    this.ctx.effect(() => this.registry.delete(def.name))
    log('tools', `  注册工具: ${def.name}`)
  }

  getVisibleTools(): string[] {
    const all = [...this.registry.keys()]
    if (this.restrictions) return all.filter((n) => this.restrictions!.has(n))
    return all
  }

  restrict(allowed: Set<string>) { this.restrictions = allowed }
  presentAs(mode: 'native' | 'code') { this.presentation = mode }

  /** 五段管道执行 */
  async execute(tool: string, args: Record<string, any>): Promise<string> {
    const def = this.registry.get(tool)
    if (!def) throw new Error(`未知工具: ${tool}`)

    // 1. tools/pre-execute (waterfall) — allow/deny 门
    const allowed = await this.ctx.waterfall(
      'tools/pre-execute',
      { tool, args },
      async (): Promise<boolean> => true,
    )
    if (!allowed) return '[denied by pre-execute]'

    // 2. guard — 单调同步 deny（教学版合并到 pre-execute）

    // 3. tools/execute (waterfall) — around-dispatch
    const rawResult = await this.ctx.waterfall(
      'tools/execute',
      { tool, args },
      async (): Promise<string> => def.executor(args),
    )

    // 4. tools/post-execute (waterfall) — 结果检查/替换
    const finalResult = await this.ctx.waterfall(
      'tools/post-execute',
      { tool, result: rawResult },
      async (): Promise<string> => rawResult,
    )

    // 5. tools/result — observe-only
    return finalResult
  }
}

// ============================================================
// s08: System Prompt — 运行时组装
// ============================================================

class SystemPromptService extends Service {
  private sections = new Map<string, { content: string; order: number }>()

  constructor(ctx: Context) { super(ctx, 'systemPrompt') }
  start() { log('systemPrompt', '启动 (运行时组装)') }

  section(id: string, content: string, order: number) {
    this.sections.set(id, { content, order })
    this.ctx.effect(() => this.sections.delete(id))
  }

  async assemble(): Promise<string> {
    const sorted = [...this.sections.entries()].sort((a, b) => a[1].order - b[1].order)
    const contents = sorted.map(([, v]) => v.content)
    const assembled = await this.ctx.waterfall(
      'system-prompt/assemble',
      contents,
      async (): Promise<string[]> => contents,
    )
    return assembled.join('\n\n')
  }
}

// ============================================================
// s09: LLM Adapter — seam + mock provider
// ============================================================

interface LLMResponse {
  text: string
  toolCalls?: ToolCall[]
}

class LLMService extends Service {
  private adapters = new Map<string, () => Promise<LLMResponse>>()
  private currentAdapter = 'mock'
  private callIndex = 0

  constructor(ctx: Context) { super(ctx, 'llm') }
  start() { log('llm', `启动 (adapter: ${this.currentAdapter})`) }

  registerAdapter(name: string, responder: () => Promise<LLMResponse>) {
    this.adapters.set(name, responder)
    log('llm', `  注册 adapter: ${name}`)
  }

  useAdapter(name: string) { this.currentAdapter = name }

  async request(messages: any[]): Promise<LLMResponse> {
    const adapter = this.adapters.get(this.currentAdapter)
    if (!adapter) throw new Error(`未知 adapter: ${this.currentAdapter}`)
    this.callIndex++
    log('llm', `  request #${this.callIndex} via ${this.currentAdapter} (${messages.length} 条消息)`)
    return adapter()
  }
}

// ============================================================
// s10: Fs + Sandbox — 执行世界
// ============================================================

class FsService extends Service {
  private files = new Map<string, string>()

  constructor(ctx: Context) { super(ctx, 'fs') }
  start() { log('fs', '启动 (memory provider)') }

  async read(path: string): Promise<string> {
    const content = this.files.get(path) ?? '[文件不存在]'
    log('fs', `  read(${path}) → ${content.length} 字符`)
    return content
  }

  async write(path: string, content: string): Promise<void> {
    this.files.set(path, content)
    log('fs', `  write(${path}) ← ${content.length} 字符`)
  }

  async list(): Promise<string[]> {
    return [...this.files.keys()]
  }
}

class SandboxService extends Service {
  wrapped = true

  constructor(ctx: Context) { super(ctx, 'sandbox') }
  start() { log('sandbox', '启动 (wrapping fs + subprocess)') }

  async executeInSandbox(fn: () => Promise<string>): Promise<string> {
    log('sandbox', '  [沙箱边界] 执行开始')
    const result = await fn()
    log('sandbox', '  [沙箱边界] 执行完成')
    return result
  }
}

// ============================================================
// s11: Compaction — surface replacement
// ============================================================

class CompactionService extends Service {
  constructor(ctx: Context) { super(ctx, 'compaction') }
  start() { log('compaction', '启动 (surface replacement)') }

  /** 检测压力并触发压缩 */
  checkPressure(session: SessionService, threshold: number = 5): boolean {
    if (session.totalEvents > threshold) {
      log('compaction', `压力检测: ${session.totalEvents} 事件 > ${threshold}，触发压缩`)
      const oldSeqs = session.events.slice(0, -2).map((e) => e.seq)
      session.replace(oldSeqs, '[已压缩: 前期对话摘要]')
      return true
    }
    return false
  }
}

// ============================================================
// s13: Preset — per-session 能力组合
// ============================================================

class PresetService extends Service {
  private presets = new Map<string, { tools: string[]; presentation: 'native' | 'code' }>()

  constructor(ctx: Context) { super(ctx, 'preset') }
  start() { log('preset', '启动') }

  define(name: string, tools: string[], presentation: 'native' | 'code') {
    this.presets.set(name, { tools, presentation })
    log('preset', `  定义 preset: ${name} (tools: ${tools.join(', ')})`)
  }

  apply(name: string) {
    const preset = this.presets.get(name)
    if (!preset) throw new Error(`未知 preset: ${name}`)
    this.ctx.tools.restrict(new Set(preset.tools))
    this.ctx.tools.presentAs(preset.presentation)
    log('preset', `  应用 preset: ${name} → 工具限制为 ${preset.tools.join(', ')}`)
  }
}

// ============================================================
// s05: Agent Loop — 可替换的 loop 插件
// ============================================================

class AgentLoopService extends Service {
  constructor(ctx: Context) { super(ctx, 'agentLoop') }
  start() { log('agentLoop', '启动 (可替换的 loop 插件)') }

  async runTurn(agent: string, input: string): Promise<void> {
    log('loop', `\n══════════════════════════════════════════`)
    log('loop', `=== turn 开始 (agent=${agent}) ===`)

    // 记录到 session log
    this.ctx.session.append('turn/start', { agent, input })
    this.ctx.emit('turn/start', { agent, input })

    let step = 0
    let pendingInput = input

    while (true) {
      // s14: agent/pre-step waterfall
      const stepInput = await this.ctx.waterfall(
        'agent/pre-step',
        { agent, input: pendingInput, step },
        async () => ({ input: pendingInput, step, proceed: true }),
      )

      if (!stepInput || !stepInput.proceed) {
        log('loop', `step ${step} 被 agent/pre-step 拒绝`)
        break
      }

      // s11: compaction 压力检测
      this.ctx.compaction.checkPressure(this.ctx.session)

      log('loop', `\n--- step ${step} ---`)
      this.ctx.session.append('step/start', { step })
      this.ctx.emit('step/start', { step })

      // s08: system prompt 组装
      const systemPrompt = await this.ctx.systemPrompt.assemble()
      log('loop', `[system prompt: ${systemPrompt.length} 字符]`)

      // s04: derive messages
      const messages = this.ctx.session.deriveMessages()
      log('loop', `[messages: ${messages.length} 条]`)

      // s09: agent/request → llm/stream → assistant/message
      this.ctx.session.append('user/message', { content: stepInput.input })
      const response = await this.ctx.llm.request(messages)
      this.ctx.session.append('assistant/message', { content: response.text })
      this.ctx.emit('assistant/message', { content: response.text, toolCalls: response.toolCalls })
      log('loop', `assistant: ${response.text}`)

      // 工具调用 → 五段管道
      if (response.toolCalls?.length) {
        for (const call of response.toolCalls) {
          this.ctx.session.append('tool/call', call)
          this.ctx.emit('tool/call', call)
          log('loop', `tool_call: ${call.tool}(${JSON.stringify(call.args)})`)

          const result = await this.ctx.tools.execute(call.tool, call.args)
          this.ctx.session.append('tool/result', { content: result })
          this.ctx.emit('tool/result', { toolCallId: call.tool, content: result })
          log('loop', `tool_result: ${result}`)
        }
        pendingInput = ''
        this.ctx.session.append('step/end', { step })
        this.ctx.emit('step/end', { step })
        step++
        continue
      }

      // 无工具调用 → turn 结束
      this.ctx.session.append('step/end', { step })
      this.ctx.emit('step/end', { step })
      break
    }

    this.ctx.session.append('turn/end', { agent })
    this.ctx.emit('turn/end', { agent })
    log('loop', `=== turn 结束 (agent=${agent}) ===`)
    log('loop', `══════════════════════════════════════════\n`)
  }
}

// ============================================================
// Mock LLM Adapter — 预设的工具调用脚本
// ============================================================

const mockAdapterPlugin = {
  name: 'mockAdapter',
  inject: ['llm'],
  apply(ctx: Context) {
    const script: LLMResponse[] = [
      {
        text: '我来读取 config.json 文件',
        toolCalls: [{ tool: 'read_file', args: { path: 'config.json' } }],
      },
      {
        text: '当前版本是 1.0.0，我来更新为 2.0.0',
        toolCalls: [{ tool: 'write_file', args: { path: 'config.json', content: '{"version":"2.0.0"}' } }],
      },
      {
        text: '已完成：config.json 的版本号已从 1.0.0 更新为 2.0.0。',
      },
    ]

    let index = 0
    ctx.llm.registerAdapter('mock', async () => {
      return script[index++ % script.length]
    })
  },
}

// ============================================================
// 工具注册插件 —— 通过 fs seam 实现
// ============================================================

const toolRegistrationPlugin = {
  name: 'toolRegistration',
  inject: ['tools', 'fs', 'sandbox'],
  apply(ctx: Context) {
    // read_file 工具 — 通过 sandbox 包装 fs.read
    ctx.tools.register({
      name: 'read_file',
      description: '读取文件内容',
      concurrencySafe: true,
      async executor(args) {
        return ctx.sandbox.executeInSandbox(() => ctx.fs.read(args.path))
      },
    })

    // write_file 工具 — 通过 sandbox 包装 fs.write
    ctx.tools.register({
      name: 'write_file',
      description: '写入文件内容',
      concurrencySafe: false,
      async executor(args) {
        await ctx.sandbox.executeInSandbox(async () => {
          await ctx.fs.write(args.path, args.content)
          return 'ok'
        })
        return '写入成功'
      },
    })

    // list_files 工具
    ctx.tools.register({
      name: 'list_files',
      description: '列出所有文件',
      concurrencySafe: true,
      async executor() {
        const files = await ctx.fs.list()
        return files.join(', ')
      },
    })

    log('toolReg', '工具注册完成 (read_file, write_file, list_files)')
  },
}

// ============================================================
// System Prompt 注册插件
// ============================================================

const systemPromptPlugin = {
  name: 'systemPromptSections',
  inject: ['systemPrompt', 'tools'],
  apply(ctx: Context) {
    ctx.systemPrompt.section('persona', '你是一个文件管理助手，可以帮助用户读取和修改文件。', 0)
    ctx.systemPrompt.section('tools', `可用工具: ${ctx.tools.getVisibleTools().join(', ')}`, 10)
    ctx.systemPrompt.section('env', '运行环境: memory fs + sandbox', 20)
    log('sysPrompt', 'system prompt sections 已注册 (persona + tools + env)')
  },
}

// ============================================================
// Preset 定义插件
// ============================================================

const presetDefinitionPlugin = {
  name: 'presetDefinition',
  inject: ['preset'],
  apply(ctx: Context) {
    ctx.preset.define('code-agent', ['read_file', 'write_file', 'list_files'], 'native')
    ctx.preset.define('research-agent', ['read_file', 'list_files'], 'native')
    log('presetDef', 'preset 已定义 (code-agent, research-agent)')
  },
}

// ============================================================
// Hooks 插件 — s14 事件扩展点
// ============================================================

const hooksPlugin = {
  name: 'hooks',
  apply(ctx: Context) {
    // tools/pre-execute: 拦截危险操作
    ctx.on('tools/pre-execute', async (data: any, next: any) => {
      log('hook', `[pre-execute] 检查 ${data.tool}(${JSON.stringify(data.args)})`)
      return next() // 放行
    })

    // tools/execute: 计时
    ctx.on('tools/execute', async (data: any, next: any) => {
      const start = Date.now()
      const result = await next()
      log('hook', `[execute] ${data.tool} 耗时 ${Date.now() - start}ms`)
      return result
    })

    // tools/post-execute: 截断过长结果
    ctx.on('tools/post-execute', async (data: any, next: any) => {
      const result = await next()
      if (result.length > 100) {
        log('hook', `[post-execute] 结果截断 (${result.length} → 100)`)
        return result.slice(0, 100) + '...'
      }
      return result
    })

    // session/event: 观察所有事件
    let eventCount = 0
    ctx.on('session/event', () => { eventCount++ })

    log('hooks', '事件扩展点已挂载 (pre-execute + execute + post-execute + session)')
  },
}

// ============================================================
// 事件观察者 —— 记录完整生命周期
// ============================================================

const observerPlugin = {
  name: 'observer',
  apply(ctx: Context) {
    ctx.on('turn/start', (d) => log('obs', `▶ turn/start: ${d.agent}`))
    ctx.on('turn/end', (d) => log('obs', `■ turn/end: ${d.agent}`))
    ctx.on('step/start', (d) => log('obs', `  ▶ step/start: ${d.step}`))
    ctx.on('step/end', (d) => log('obs', `  ■ step/end: ${d.step}`))
    ctx.on('assistant/message', (d) => log('obs', `  💬 ${d.content}`))
    ctx.on('tool/call', (d) => log('obs', `  🔧 ${d.tool}(${JSON.stringify(d.args)})`))
    ctx.on('tool/result', (d) => log('obs', `  ✅ ${d.content}`))
  },
}

// ============================================================
// 主程序 —— 组装完整迷你 dsh
// ============================================================

async function main() {
  log('s17', '╔══════════════════════════════════════════════════╗')
  log('s17', '║  Comprehensive: 所有插件，一棵树                  ║')
  log('s17', '╚══════════════════════════════════════════════════╝\n')

  // ---- 组装插件树 ----
  log('s17', '━━━ 组装插件树 ━━━')
  const app = new App()
  app.use(
    SessionService,          // s04
    ToolsService,            // s07
    SystemPromptService,     // s08
    LLMService,              // s09
    FsService,               // s10
    SandboxService,          // s10
    CompactionService,       // s11
    PresetService,           // s13
    AgentLoopService,        // s05
  )
  // 依赖注入插件（在服务之后）
  app.use(
    mockAdapterPlugin,       // s09: 注册 mock adapter
    toolRegistrationPlugin,  // s07: 注册工具（依赖 tools + fs + sandbox）
    systemPromptPlugin,      // s08: 注册 prompt sections
    presetDefinitionPlugin,  // s13: 定义 preset
    hooksPlugin,             // s14: 事件扩展点
    observerPlugin,          // 观察者
  )
  const ctx = app.ctx

  // ---- 预置文件 ----
  log('s17', '\n━━━ 预置环境 ━━━')
  await ctx.fs.write('config.json', '{"version":"1.0.0"}')
  log('s17', '预置 config.json: {"version":"1.0.0"}')

  // ---- 应用 preset ----
  log('s17', '\n━━━ 应用 preset ━━━')
  ctx.preset.apply('code-agent')
  log('s17', `可见工具: ${ctx.tools.getVisibleTools().join(', ')}`)

  // ---- 运行完整 turn ----
  log('s17', '\n━━━ 运行完整 turn ━━━')
  log('s17', '任务: "读取 config.json 并更新版本号"\n')
  await ctx.agentLoop.runTurn('main-agent', '读取 config.json 并更新版本号')

  // ---- 统计 ----
  log('s17', '\n━━━ 运行统计 ━━━')
  log('s17', `session 事件总数: ${ctx.session.totalEvents}`)
  log('s17', `replace generation: ${ctx.session.replaceGeneration}`)
  log('s17', `最终消息投影: ${ctx.session.deriveMessages().length} 条`)
  log('s17', `fs 文件列表: ${(await ctx.fs.list()).join(', ')}`)

  // ---- 全景总结 ----
  log('s17', '\n╔══════════════════════════════════════════════════╗')
  log('s17', '║  全景总结                                        ║')
  log('s17', '╠══════════════════════════════════════════════════╣')
  log('s17', '║  s04 session    — append-only 事件日志           ║')
  log('s17', '║  s05 agentLoop  — 可替换的 loop 插件             ║')
  log('s17', '║  s07 tools      — 五段管道                       ║')
  log('s17', '║  s08 sysPrompt  — 运行时组装                     ║')
  log('s17', '║  s09 llm        — adapter seam                   ║')
  log('s17', '║  s10 fs+sandbox — 执行世界                       ║')
  log('s17', '║  s11 compaction — surface replacement            ║')
  log('s17', '║  s13 preset     — per-session 能力组合           ║')
  log('s17', '║  s14 hooks      — 事件扩展点                     ║')
  log('s17', '╠══════════════════════════════════════════════════╣')
  log('s17', '║  一条请求的旅程:                                 ║')
  log('s17', '║  input → turn/start → pre-step → step/start      ║')
  log('s17', '║  → assemble prompt → derive messages → llm       ║')
  log('s17', '║  → assistant/message → tool/call → 五段管道       ║')
  log('s17', '║  → tool/result → step/end → turn/end             ║')
  log('s17', '╚══════════════════════════════════════════════════╝')

  log('s17', '\n=== 17 课全部完成。插件化 agent 平台的精髓：不是写一个强大的 agent，而是让每个零件都可替换。 ===')
}

main().catch(console.error)
