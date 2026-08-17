/**
 * s12: Subagent — 子 agent 是另一个 provider
 *
 * 演示：
 * 1. ctx.subagents seam（Service Definition）
 * 2. in-process provider（创建子 agent）
 * 3. delegation tool（parent 调用 child）
 * 4. 子 agent 的独立 session 和 scope
 *
 * 运行：npx tsx s12_subagent/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    subagents: SubagentsService
    agents: AgentsService
  }
}

// ============================================================
// 类型
// ============================================================

interface AgentHandle {
  id: string
  session: string[]
  run(task: string): Promise<string>
  dispose(): Promise<void>
}

// ============================================================
// AgentsService —— 创建 agent 的工厂
// ============================================================

class AgentsService extends Service {
  private agents = new Map<string, AgentHandle>()
  private counter = 0

  constructor(ctx: Context) { super(ctx, 'agents') }
  start() {}

  async create(options: { task?: string }): Promise<AgentHandle> {
    const id = `agent-${++this.counter}`
    const session: string[] = []

    const handle: AgentHandle = {
      id,
      session,
      async run(task: string) {
        session.push(`[user] ${task}`)
        // 教学版：模拟子 agent 处理
        const result = `子 agent ${id} 完成了: ${task}`
        session.push(`[assistant] ${result}`)
        return result
      },
      async dispose() {
        log('agents', `销毁 agent ${id}`)
      },
    }

    this.agents.set(id, handle)
    log('agents', `创建子 agent: ${id}`)
    return handle
  }
}

// ============================================================
// SubagentsService —— Service Definition
// ============================================================

abstract class SubagentsService extends Service {
  abstract create(options: { task?: string }): Promise<AgentHandle>
  abstract delegate(parentId: string, task: string): Promise<string>
}

// ============================================================
// In-process provider
// ============================================================

class InProcessSubagentProvider extends SubagentsService {
  private delegationDepth = new Map<string, number>()
  private maxDepth = 3

  constructor(ctx: Context) { super(ctx, 'subagents') }
  start() {}

  async create(options: { task?: string }): Promise<AgentHandle> {
    // 用 ctx.agents.create() 创建子 agent
    return this.ctx.agents.create(options)
  }

  async delegate(parentId: string, task: string): Promise<string> {
    const depth = (this.delegationDepth.get(parentId) ?? 0) + 1
    this.delegationDepth.set(parentId, depth)

    if (depth > this.maxDepth) {
      return `错误：delegationDepth 超限 (${depth} > ${this.maxDepth})`
    }

    log('subagent', `${parentId} delegate (depth=${depth}): ${task}`)
    const child = await this.create({ task })
    const result = await child.run(task)

    log('subagent', `子 agent session: [${child.session.join(', ')}]`)
    await child.dispose()
    return result
  }
}

// ============================================================
// Delegation tool —— parent 调用 child
// ============================================================

const delegationToolPlugin = {
  name: 'delegationTool',
  inject: ['subagents', 'agents'],
  apply(ctx: Context) {
    ctx.on('tool/delegate', async (data: { task: string }) => {
      log('delegate', `父 agent 请求 delegate: "${data.task}"`)
      const result = await ctx.subagents.delegate('parent-agent', data.task)
      log('delegate', `delegate 结果: ${result}`)
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s12', '=== Subagent: 子 agent 是另一个 provider ===\n')

  const app = new App()
  app.use(AgentsService, InProcessSubagentProvider, delegationToolPlugin)
  const ctx = app.ctx

  // 1. 创建一个子 agent
  log('s12', '--- 创建子 agent ---')
  const child = await ctx.subagents.create({ task: '分析数据' })
  log('s12', `子 agent id: ${child.id}\n`)

  // 2. 直接运行子 agent
  log('s12', '--- 直接运行子 agent ---')
  const result1 = await child.run('分析销售数据')
  log('s12', `结果: ${result1}`)
  log('s12', `子 agent session: [${child.session.join(', ')}]\n`)

  await child.dispose()

  // 3. 通过 delegation tool 调用
  log('s12', '--- 通过 delegation tool 调用 ---')
  ctx.emit('tool/delegate', { task: '生成报告' })
  log('s12', '')

  // 4. delegationDepth 防递归
  log('s12', '--- delegationDepth 防递归 ---')
  // 模拟深度递归
  for (let i = 0; i < 5; i++) {
    await ctx.subagents.delegate('parent-agent', `递归任务 ${i}`)
  }

  log('s12', '\n=== Subagent 演示完成 ===')
  log('s12', '关键点：子 agent 有独立 session，通过 provider 抽象创建')
}

main().catch(console.error)
