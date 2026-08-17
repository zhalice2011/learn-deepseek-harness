/**
 * s08: System Prompt Assembly — 运行时组装，按需拼接
 *
 * 演示：
 * 1. ctx.systemPrompt.section() 注册 section
 * 2. system-prompt/assemble waterfall 组装
 * 3. 工具 schema 自动注入
 * 4. per-agent scoping（不同 agent 看到不同 prompt）
 *
 * 运行：npx tsx s08_system_prompt/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    systemPrompt: SystemPromptService
    tools: ToolsService
  }
  interface Events {
    'system-prompt/assemble'(sections: PromptSection[], next: () => Promise<string>): Promise<string>
  }
}

interface PromptSection {
  id: string
  order: number
  content: string
}

// ============================================================
// ToolsService（简化版，只为提供 schemas）
// ============================================================

class ToolsService extends Service {
  private tools = new Map<string, { name: string; description: string }>()

  constructor(ctx: Context) { super(ctx, 'tools') }
  start() {}

  register(name: string, description: string) {
    this.tools.set(name, { name, description })
    this.ctx.effect(() => () => this.tools.delete(name))
  }

  schemas(): string {
    return [...this.tools.values()]
      .map((t) => `- ${t.name}: ${t.description}`)
      .join('\n')
  }
}

// ============================================================
// SystemPromptService
// ============================================================

class SystemPromptService extends Service {
  private sections = new Map<string, PromptSection>()
  private agentSections = new Map<string, Map<string, PromptSection>>()

  constructor(ctx: Context) { super(ctx, 'systemPrompt') }
  start() {}

  section(id: string, opts: { order: number; content: string }, agentId?: string) {
    const section: PromptSection = { id, ...opts }
    if (agentId) {
      if (!this.agentSections.has(agentId)) {
        this.agentSections.set(agentId, new Map())
      }
      this.agentSections.get(agentId)!.set(id, section)
    } else {
      this.sections.set(id, section)
    }
    log('systemPrompt', `注册 section "${id}" (order=${opts.order})${agentId ? ` for agent=${agentId}` : ''}`)
    this.ctx.effect(() => {
      return () => {
        if (agentId) {
          this.agentSections.get(agentId)?.delete(id)
        } else {
          this.sections.delete(id)
        }
      }
    })
  }

  async assemble(agentId?: string): Promise<string> {
    // 收集所有 section（全局 + agent-scoped）
    const all: PromptSection[] = [...this.sections.values()]
    if (agentId && this.agentSections.has(agentId)) {
      all.push(...this.agentSections.get(agentId)!.values())
    }

    // waterfall 组装
    const prompt = await this.ctx.waterfall(
      'system-prompt/assemble',
      all,
      async () => {
        return all
          .sort((a, b) => a.order - b.order)
          .map((s) => `## ${s.id}\n${s.content}`)
          .join('\n\n')
      },
    )

    return prompt
  }
}

// ============================================================
// 插件
// ============================================================

// 注册基础 section
const baseSectionsPlugin = {
  name: 'baseSections',
  inject: ['systemPrompt'],
  apply(ctx: Context) {
    ctx.systemPrompt.section('persona', {
      order: 0,
      content: '你是一个编程助手，帮助用户完成代码任务。',
    })
    ctx.systemPrompt.section('env', {
      order: 10,
      content: `当前目录: /tmp/demo\n平台: ${process.platform}`,
    })
  },
}

// 工具 schema section（自动注入）
const toolsSectionPlugin = {
  name: 'toolsSection',
  inject: ['systemPrompt', 'tools'],
  apply(ctx: Context) {
    ctx.systemPrompt.section('tools', {
      order: 20,
      content: ctx.tools.schemas(),
    })
  },
}

// agent-scoped section
const agentSectionsPlugin = {
  name: 'agentSections',
  inject: ['systemPrompt'],
  apply(ctx: Context) {
    ctx.systemPrompt.section('goals', {
      order: 5,
      content: '当前目标：完成 s08 课程演示',
    }, 'agent-A')
    ctx.systemPrompt.section('goals', {
      order: 5,
      content: '当前目标：数据分析任务',
    }, 'agent-B')
  },
}

// 组装 listener —— 可以替换最终结果
const assemblyPlugin = {
  name: 'assembly',
  apply(ctx: Context) {
    ctx.on('system-prompt/assemble', async (sections: PromptSection[], next: any) => {
      const result = await next()
      // 追加一个分隔线
      return result + '\n\n---'
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s08', '=== System Prompt Assembly ===\n')

  const app = new App()
  app.use(ToolsService, SystemPromptService, baseSectionsPlugin, toolsSectionPlugin, agentSectionsPlugin, assemblyPlugin)
  const ctx = app.ctx

  // 注册一些工具
  ctx.tools.register('read_file', '读取文件内容')
  ctx.tools.register('write_file', '写入文件')
  log('s08', '')

  // 1. 全局 prompt（无 agent scoping）
  log('s08', '--- 全局 system prompt ---')
  const globalPrompt = await ctx.systemPrompt.assemble()
  console.log(globalPrompt)
  log('s08', '')

  // 2. agent-A 的 prompt（包含 goals section）
  log('s08', '--- agent-A 的 system prompt ---')
  const agentAPrompt = await ctx.systemPrompt.assemble('agent-A')
  console.log(agentAPrompt)
  log('s08', '')

  // 3. agent-B 的 prompt（不同的 goals）
  log('s08', '--- agent-B 的 system prompt ---')
  const agentBPrompt = await ctx.systemPrompt.assemble('agent-B')
  console.log(agentBPrompt)

  log('s08', '\n=== System Prompt Assembly 演示完成 ===')
}

main().catch(console.error)
