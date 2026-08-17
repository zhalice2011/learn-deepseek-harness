/**
 * s09: LLM Adapter — 一个 seam，换 provider 换整个产品
 *
 * 演示：
 * 1. mock LLM adapter（返回固定响应）
 * 2. agent/request → llm/stream → assistant/message 调用链
 * 3. 切换 adapter 不改 loop 代码
 * 4. StreamChunk 类型（text / tool_call / finish）
 *
 * 运行：npx tsx s09_llm_adapter/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Context {
    llm: LLMService
  }
  interface Events {
    'agent/request'(request: any, next: () => Promise<any>): Promise<any>
    'llm/stream'(request: any, next: () => Promise<void>): Promise<void>
    'assistant/chunk'(chunk: StreamChunk): void
    'assistant/message'(data: { content: string; toolCalls?: any[] }): void
    'agent/request-error'(error: any): void
  }
}

// ============================================================
// 类型
// ============================================================

interface StreamChunk {
  type: 'text' | 'tool_call' | 'usage' | 'finish'
  content?: string
  toolName?: string
  args?: any
  usage?: { input: number; output: number }
}

interface LLMRequest {
  provider: string
  model?: string
  messages: any[]
  tools?: any[]
}

interface LLMAdapter {
  name: string
  stream(request: LLMRequest, emit: (chunk: StreamChunk) => void): Promise<void>
}

// ============================================================
// LLMService
// ============================================================

class LLMService extends Service {
  private adapters = new Map<string, LLMAdapter>()

  constructor(ctx: Context) { super(ctx, 'llm') }
  start() {}

  registerAdapter(adapter: LLMAdapter) {
    this.adapters.set(adapter.name, adapter)
    log('llm', `注册 adapter: ${adapter.name}`)
    this.ctx.effect(() => () => this.adapters.delete(adapter.name))
  }

  async stream(request: LLMRequest): Promise<{ content: string; toolCalls: any[] }> {
    // agent/request waterfall —— 可以修改请求
    const finalRequest = await this.ctx.waterfall(
      'agent/request',
      request,
      async () => request,
    )

    const adapter = this.adapters.get(finalRequest.provider)
    if (!adapter) {
      const error = `NO_ADAPTER: ${finalRequest.provider}`
      this.ctx.emit('agent/request-error', { error })
      throw new Error(error)
    }

    let content = ''
    const toolCalls: any[] = []

    // llm/stream waterfall
    await this.ctx.waterfall(
      'llm/stream',
      finalRequest,
      async () => {
        await adapter.stream(finalRequest, (chunk) => {
          this.ctx.emit('assistant/chunk', chunk)
          switch (chunk.type) {
            case 'text':
              content += chunk.content
              break
            case 'tool_call':
              toolCalls.push({ name: chunk.toolName, args: chunk.args })
              break
          }
        })
      },
    )

    // assistant/message
    this.ctx.emit('assistant/message', { content, toolCalls })
    return { content, toolCalls }
  }
}

// ============================================================
// Mock Adapters
// ============================================================

const mockAdapterA: LLMAdapter = {
  name: 'mock-a',
  async stream(_request, emit) {
    emit({ type: 'text', content: '我来读取文件。' })
    emit({ type: 'tool_call', toolName: 'read_file', args: { path: '/tmp/test' } })
    emit({ type: 'usage', usage: { input: 50, output: 15 } })
    emit({ type: 'finish' })
  },
}

const mockAdapterB: LLMAdapter = {
  name: 'mock-b',
  async stream(_request, emit) {
    emit({ type: 'text', content: '分析完成：这是一个测试文件。' })
    emit({ type: 'usage', usage: { input: 50, output: 10 } })
    emit({ type: 'finish' })
  },
}

// ============================================================
// 观察者插件
// ============================================================

const observerPlugin = {
  name: 'observer',
  apply(ctx: Context) {
    ctx.on('assistant/chunk', (chunk: StreamChunk) => {
      if (chunk.type === 'text') log('observer', `  chunk[text]: ${chunk.content}`)
      else if (chunk.type === 'tool_call') log('observer', `  chunk[tool_call]: ${chunk.toolName}(${JSON.stringify(chunk.args)})`)
      else if (chunk.type === 'usage') log('observer', `  chunk[usage]: ${JSON.stringify(chunk.usage)}`)
      else if (chunk.type === 'finish') log('observer', `  chunk[finish]`)
    })
    ctx.on('assistant/message', (data) => {
      log('observer', `  message: "${data.content}" (toolCalls: ${data.toolCalls?.length || 0})`)
    })
  },
}

// agent/request listener —— 可以修改请求
const requestPlugin = {
  name: 'requestModifier',
  apply(ctx: Context) {
    ctx.on('agent/request', async (request: LLMRequest, next: any) => {
      log('pipeline', `agent/request: provider=${request.provider}`)
      return next(request)
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s09', '=== LLM Adapter: 一个 seam，换 provider 换整个产品 ===\n')

  const app = new App()
  app.use(LLMService, observerPlugin, requestPlugin)
  const ctx = app.ctx

  // 注册两个 adapter
  ctx.llm.registerAdapter(mockAdapterA)
  ctx.llm.registerAdapter(mockAdapterB)
  log('s09', '')

  // 1. 用 adapter A
  log('s09', '--- 使用 mock-a adapter ---')
  const resultA = await ctx.llm.stream({
    provider: 'mock-a',
    messages: [{ role: 'user', content: '读取文件' }],
  })
  log('s09', `结果: "${resultA.content}", 工具调用: ${resultA.toolCalls.length}\n`)

  // 2. 切换到 adapter B（同样的调用代码）
  log('s09', '--- 切换到 mock-b adapter（代码不变）---')
  const resultB = await ctx.llm.stream({
    provider: 'mock-b',
    messages: [{ role: 'user', content: '读取文件' }],
  })
  log('s09', `结果: "${resultB.content}", 工具调用: ${resultB.toolCalls.length}\n`)

  // 3. 使用不存在的 adapter
  log('s09', '--- 使用不存在的 adapter ---')
  try {
    await ctx.llm.stream({ provider: 'nonexistent', messages: [] })
  } catch (e: any) {
    log('s09', `错误: ${e.message}`)
  }

  log('s09', '\n=== LLM Adapter 演示完成 ===')
  log('s09', '关键点：切换 adapter 不改 loop 代码，整个模型行为变了')
}

main().catch(console.error)
