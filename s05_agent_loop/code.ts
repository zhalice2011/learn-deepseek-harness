/**
 * s05: Agent Loop — 连 loop 都是插件，可整体替换
 *
 * 演示：
 * 1. 最小 agent loop 插件（turn/step 生命周期）
 * 2. inbox 的 followup/steer/inject
 * 3. agent/pre-step waterfall 的拒绝和改写
 * 4. loop 本身只做"调模型 → 跑工具 → 重复"
 *
 * 运行：npx tsx s05_agent_loop/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    agentLoop: AgentLoopService
    mockLLM: MockLLMService
  }
  interface Events {
    'turn/start'(data: { agent: string }): void
    'turn/end'(data: { agent: string }): void
    'step/start'(data: { step: number }): void
    'step/end'(data: { step: number }): void
    'assistant/message'(data: { content: string }): void
    'tool/call'(data: { tool: string; args: any }): void
    'tool/result'(data: { toolCallId: string; content: string }): void
  }
}

// ============================================================
// Mock LLM —— 返回固定响应，模拟工具调用
// ============================================================

interface LLMResponse {
  text: string
  toolCalls?: Array<{ tool: string; args: any }>
}

class MockLLMService extends Service {
  constructor(ctx: Context) { super(ctx, 'mockLLM') }
  start() {}

  // 预设的响应序列
  private script: LLMResponse[] = [
    {
      text: '我来读取文件',
      toolCalls: [{ tool: 'read_file', args: { path: '/tmp/test.txt' } }],
    },
    {
      text: '文件内容是 hello。我来写入新内容。',
      toolCalls: [{ tool: 'write_file', args: { path: '/tmp/test.txt', content: 'world' } }],
    },
    {
      text: '已完成：读取并更新了文件。',
    },
  ]
  private index = 0

  async request(_messages: any[]): Promise<LLMResponse> {
    const response = this.script[this.index % this.script.length]
    this.index++
    return response
  }
}

// ============================================================
// Agent Loop —— 核心插件
// ============================================================

interface StepInput {
  input: string
  step: number
}

class AgentLoopService extends Service {
  constructor(ctx: Context) { super(ctx, 'agentLoop') }
  start() {}

  async runTurn(agent: string, input: string) {
    log('loop', `\n=== turn 开始 (agent=${agent}) ===`)
    this.ctx.emit('turn/start', { agent })

    let step = 0
    let pendingInput = input

    while (true) {
      // agent/pre-step waterfall —— 可改写或拒绝
      const stepInput = await this.ctx.waterfall(
        'agent/pre-step',
        { agent, input: pendingInput, step },
        async (): Promise<StepInput | null> => ({ input: pendingInput, step }),
      )

      if (stepInput === null) {
        log('loop', `step ${step} 被 agent/pre-step 拒绝`)
        break
      }

      log('loop', `\n--- step ${step} ---`)
      this.ctx.emit('step/start', { step })

      // 调模型（简化版：不传完整 messages，mock 不关心）
      const response = await this.ctx.mockLLM.request([])
      this.ctx.emit('assistant/message', { content: response.text })
      log('loop', `assistant: ${response.text}`)

      // 跑工具
      if (response.toolCalls?.length) {
        for (const call of response.toolCalls) {
          this.ctx.emit('tool/call', call)
          log('loop', `tool_call: ${call.tool}(${JSON.stringify(call.args)})`)
          const result = await this.runTool(call)
          this.ctx.emit('tool/result', result)
          log('loop', `tool_result: ${result.content}`)
        }
        pendingInput = '' // 工具结果已入日志
        step++
        this.ctx.emit('step/end', { step })
        continue
      }

      // 没有工具调用 → turn 结束
      this.ctx.emit('step/end', { step })
      break
    }

    this.ctx.emit('turn/end', { agent })
    log('loop', `=== turn 结束 (agent=${agent}) ===\n`)
  }

  private async runTool(call: { tool: string; args: any }): Promise<{ toolCallId: string; content: string }> {
    // 教学版：直接返回模拟结果
    if (call.tool === 'read_file') {
      return { toolCallId: 'call_1', content: '文件内容：hello' }
    } else if (call.tool === 'write_file') {
      return { toolCallId: 'call_2', content: '写入成功' }
    }
    return { toolCallId: 'unknown', content: '未知工具' }
  }
}

// ============================================================
// 扩展点 listener —— 演示 agent/pre-step 改写
// ============================================================

const steeringPlugin = {
  name: 'steering',
  apply(ctx: Context) {
    // 挂载 agent/pre-step listener —— 改写输入
    ctx.on('agent/pre-step', async (data: any, next: any) => {
      if (data.step > 0 && data.input === '') {
        // 工具执行后，注入 steering 信息
        log('steering', `step ${data.step}: 注入 steering 上下文`)
        return next({ ...data, input: '[steered] 继续执行' })
      }
      return next(data)
    })

    // 挂载 agent/pre-step listener —— 步数限制
    ctx.on('agent/pre-step', async (data: any, next: any) => {
      if (data.step >= 5) {
        log('steering', `step ${data.step}: 超过 5 步上限，拒绝`)
        return null // 短路拒绝
      }
      return next(data)
    })
  },
}

// ============================================================
// 事件观察者 —— 记录所有生命周期事件
// ============================================================

const observerPlugin = {
  name: 'observer',
  apply(ctx: Context) {
    ctx.on('turn/start', (data) => log('observer', `▶ turn/start: agent=${data.agent}`))
    ctx.on('turn/end', (data) => log('observer', `■ turn/end: agent=${data.agent}`))
    ctx.on('step/start', (data) => log('observer', `  ▶ step/start: ${data.step}`))
    ctx.on('step/end', (data) => log('observer', `  ■ step/end: ${data.step}`))
    ctx.on('assistant/message', (data) => log('observer', `  💬 assistant: ${data.content}`))
    ctx.on('tool/call', (data) => log('observer', `  🔧 tool/call: ${data.tool}`))
    ctx.on('tool/result', (data) => log('observer', `  ✅ tool/result: ${data.content}`))
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s05', '=== Agent Loop: 连 loop 都是插件 ===\n')

  const app = new App()
  app.use(MockLLMService, AgentLoopService, steeringPlugin, observerPlugin)
  const ctx = app.ctx

  // 运行一个 turn
  log('s05', '启动一个 turn，输入："帮我读取并更新文件"\n')
  await ctx.agentLoop.runTurn('main-agent', '帮我读取并更新文件')

  log('s05', '\n=== Agent Loop 演示完成 ===')
  log('s05', '关键点：loop 只做"调模型→跑工具→重复"，所有策略在扩展点')
}

main().catch(console.error)
