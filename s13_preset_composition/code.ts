/**
 * s13: Preset Composition — 每会话能力组合
 *
 * 演示：
 * 1. 两个 preset：code agent（bash + fs）vs research agent（web search）
 * 2. ctx.tools.restrict() 限制工具可见性
 * 3. agent.ctx 注册 agent-scoped 工具
 * 4. presentAs() 切换工具呈现模式
 *
 * 运行：npx tsx s13_preset_composition/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    tools: ToolsService
    presets: PresetService
  }
}

interface Preset {
  name: string
  tools: string[]
  presentAs: 'native' | 'code'
  persona: string
}

// ============================================================
// ToolsService —— 支持 restrict 和 presentAs
// ============================================================

class ToolsService extends Service {
  private allTools = new Map<string, { name: string; description: string }>()
  private agentRestrictions = new Map<string, Set<string>>()
  private agentPresentation = new Map<string, 'native' | 'code'>()

  constructor(ctx: Context) { super(ctx, 'tools') }
  start() {}

  register(name: string, description: string) {
    this.allTools.set(name, { name, description })
    this.ctx.effect(() => () => this.allTools.delete(name))
  }

  restrict(agentId: string, allow: string[]) {
    this.agentRestrictions.set(agentId, new Set(allow))
    log('tools', `restrict agent=${agentId}: allow [${allow.join(', ')}]`)
  }

  presentAs(agentId: string, mode: 'native' | 'code') {
    this.agentPresentation.set(agentId, mode)
    log('tools', `presentAs agent=${agentId}: ${mode}`)
  }

  visibleTools(agentId: string): string[] {
    const restricted = this.agentRestrictions.get(agentId)
    if (restricted) {
      return [...this.allTools.keys()].filter((name) => restricted.has(name))
    }
    return [...this.allTools.keys()]
  }

  presentation(agentId: string): 'native' | 'code' {
    return this.agentPresentation.get(agentId) ?? 'native'
  }
}

// ============================================================
// PresetService
// ============================================================

class PresetService extends Service {
  private presets = new Map<string, Preset>()

  constructor(ctx: Context) { super(ctx, 'presets') }
  start() {}

  define(preset: Preset) {
    this.presets.set(preset.name, preset)
    log('preset', `定义 preset: ${preset.name} (tools=[${preset.tools.join(', ')}], presentAs=${preset.presentAs})`)
  }

  apply(agentId: string, presetName: string, ctx: Context) {
    const preset = this.presets.get(presetName)
    if (!preset) throw new Error(`未知 preset: ${presetName}`)

    log('preset', `应用 preset "${presetName}" 到 agent "${agentId}"`)

    // restrict 工具
    ctx.tools.restrict(agentId, preset.tools)
    // 设置呈现模式
    ctx.tools.presentAs(agentId, preset.presentAs)
  }
}

// ============================================================
// 插件：注册全局工具
// ============================================================

const toolsPlugin = {
  name: 'toolsPlugin',
  inject: ['tools'],
  apply(ctx: Context) {
    ctx.tools.register('bash', '执行 shell 命令')
    ctx.tools.register('read_file', '读取文件')
    ctx.tools.register('write_file', '写入文件')
    ctx.tools.register('web_search', '搜索网页')
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s13', '=== Preset Composition: 每会话能力组合 ===\n')

  const app = new App()
  app.use(ToolsService, PresetService, toolsPlugin)
  const ctx = app.ctx

  // 定义两个 preset
  log('s13', '--- 定义 preset ---')
  ctx.presets.define({
    name: 'code-agent',
    tools: ['bash', 'read_file', 'write_file'],
    presentAs: 'native',
    persona: '你是一个编程助手',
  })
  ctx.presets.define({
    name: 'research-agent',
    tools: ['web_search'],
    presentAs: 'code',
    persona: '你是一个研究助手',
  })
  log('s13', '')

  // 应用 code-agent preset
  log('s13', '--- 应用 code-agent preset ---')
  ctx.presets.apply('agent-1', 'code-agent', ctx)
  log('s13', `agent-1 可见工具: [${ctx.tools.visibleTools('agent-1').join(', ')}]`)
  log('s13', `agent-1 呈现模式: ${ctx.tools.presentation('agent-1')}\n`)

  // 应用 research-agent preset
  log('s13', '--- 应用 research-agent preset ---')
  ctx.presets.apply('agent-2', 'research-agent', ctx)
  log('s13', `agent-2 可见工具: [${ctx.tools.visibleTools('agent-2').join(', ')}]`)
  log('s13', `agent-2 呈现模式: ${ctx.tools.presentation('agent-2')}\n`)

  // 对比
  log('s13', '--- 对比 ---')
  log('s13', `全局工具: [${ctx.tools.visibleTools('none').join(', ')}]`)
  log('s13', '不同 agent 看到不同的工具集和呈现模式')

  log('s13', '\n=== Preset Composition 演示完成 ===')
}

main().catch(console.error)
