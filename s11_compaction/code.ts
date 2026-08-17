/**
 * s11: Compaction — 压缩不改日志，只改投影
 *
 * 演示：
 * 1. surface replacement（追加 replacement 事件，不删旧事件）
 * 2. agent/pre-step 上的压力检测
 * 3. 压缩后 deriveMessages() 投影变化
 * 4. raw log 仍然完整可回放
 *
 * 运行：npx tsx s11_compaction/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

// ============================================================
// Session（复用 s04 的简化版）
// ============================================================

interface SessionEvent {
  seq: number
  type: string
  data: any
  surfaceOp?: 'replace'
  sourceEventSeqs?: number[]
  replaceGeneration?: number
}

class Session {
  private events: SessionEvent[] = []
  private seqCounter = 0
  private replaceGen = 0

  append(type: string, data: any, surfaceMeta?: any): number {
    const seq = this.seqCounter++
    const event: SessionEvent = { seq, type, data, ...surfaceMeta }
    if (surfaceMeta?.surfaceOp === 'replace') {
      event.replaceGeneration = ++this.replaceGen
    }
    this.events.push(event)
    return seq
  }

  getEvents(): SessionEvent[] { return [...this.events] }
  getEventCount(): number { return this.events.length }
}

// ============================================================
// deriveMessages —— 投影
// ============================================================

interface Message { role: string; content: string }

function deriveMessages(session: Session): Message[] {
  const events = session.getEvents()
  const shadowed = new Set<number>()
  for (const e of events) {
    if (e.surfaceOp === 'replace' && e.sourceEventSeqs) {
      for (const s of e.sourceEventSeqs) shadowed.add(s)
    }
  }
  const messages: Message[] = []
  for (const e of events) {
    if (shadowed.has(e.seq)) continue
    if (e.type === 'user/message') messages.push({ role: 'user', content: e.data.content })
    else if (e.type === 'assistant/message') messages.push({ role: 'assistant', content: e.data.content })
  }
  return messages
}

// ============================================================
// CompactionService
// ============================================================

declare module '../shared/cordis' {
  interface Context {
    compaction: CompactionService
  }
}

class CompactionService extends Service {
  constructor(ctx: Context) { super(ctx, 'compaction') }
  start() {}

  /** 执行压缩：向 surface 追加 replacement 事件 */
  compact(session: Session, shadowSeqs: number[], summary: string): number {
    log('compaction', `压缩：shadow seqs [${shadowSeqs.join(',')}]，替换为摘要`)
    const seq = session.append('user/message', { content: summary }, {
      surfaceOp: 'replace',
      sourceEventSeqs: shadowSeqs,
    })
    log('compaction', `replacement 事件 seq=${seq}, replaceGeneration=${session.getEvents().find(e => e.seq === seq)?.replaceGeneration}`)
    return seq
  }

  /** 估算 token 数（教学版用消息数 × 10 模拟） */
  estimateTokens(session: Session): number {
    return deriveMessages(session).length * 10
  }
}

// ============================================================
// 压力检测插件 —— 挂载在 agent/pre-step
// ============================================================

const THRESHOLD = 40 // 教学版阈值

const pressurePlugin = {
  name: 'pressureDetector',
  inject: ['compaction'],
  apply(ctx: Context) {
    ctx.on('agent/pre-step', async (data: { session: Session; step: number }, next: any) => {
      const tokens = ctx.compaction.estimateTokens(data.session)
      log('pressure', `step ${data.step}: 估算 tokens=${tokens} (阈值=${THRESHOLD})`)

      if (tokens > THRESHOLD) {
        log('pressure', `⚠ 压力超限，触发压缩`)
        // shadow 前 4 条消息（seq 2-5）
        ctx.compaction.compact(
          data.session,
          [2, 3, 4, 5],
          '（摘要：用户请求读取文件，助手读取了 /tmp/test.txt，内容是 hello）',
        )
      }

      return next(data)
    })
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s11', '=== Compaction: 压缩不改日志，只改投影 ===\n')

  const app = new App()
  app.use(CompactionService, pressurePlugin)
  const ctx = app.ctx

  const session = new Session()

  // 1. 记录一个完整的对话
  log('s11', '--- 记录对话 ---')
  session.append('turn/start', { turnId: 1 })
  session.append('user/message', { content: '帮我读取文件' })
  session.append('assistant/message', { content: '我来读取文件' })
  session.append('assistant/message', { content: '正在调用 read_file 工具' })
  session.append('assistant/message', { content: '文件内容是 hello' })
  session.append('assistant/message', { content: '还需要其他帮助吗？' })

  log('s11', `raw log 事件数: ${session.getEventCount()}`)
  let messages = deriveMessages(session)
  log('s11', `模型可见消息数: ${messages.length}`)
  for (const m of messages) log('s11', `  [${m.role}] ${m.content}`)
  log('s11', `估算 tokens: ${ctx.compaction.estimateTokens(session)}\n`)

  // 2. 模拟 agent/pre-step（压力检测触发压缩）
  log('s11', '--- 模拟 agent/pre-step（压力检测）---')
  await ctx.waterfall('agent/pre-step', { session, step: 1 }, async () => ({ session, step: 1 }))
  log('s11', '')

  // 3. 压缩后的投影
  log('s11', '--- 压缩后 ---')
  log('s11', `raw log 事件数: ${session.getEventCount()}（日志只增不减）`)
  messages = deriveMessages(session)
  log('s11', `模型可见消息数: ${messages.length}（被 shadow 的旧事件被排除）`)
  for (const m of messages) log('s11', `  [${m.role}] ${m.content}`)

  // 4. raw log 完整性
  log('s11', '\n--- raw log 完整性验证 ---')
  log('s11', `所有事件（含被 shadow 的）: ${session.getEventCount()} 条`)
  log('s11', 'raw log 仍然完整可回放（压缩只改投影，不改日志）')

  log('s11', '\n=== Compaction 演示完成 ===')
}

main().catch(console.error)
