/**
 * s04: Session Log — 模型可见 ⟺ 已记录
 *
 * 演示：
 * 1. append-only 事件日志
 * 2. deriveMessages() 从日志投影消息
 * 3. surface replace（压缩不删日志，只改投影）
 * 4. fork（从 boundary 切出子会话）
 *
 * 运行：npx tsx s04_session_log/code.ts
 */

import { log } from '../shared/cordis'

// ============================================================
// SessionEvent —— 事件类型
// ============================================================

interface SessionEvent {
  seq: number
  type: string
  data: any
  timestamp: number
  // surface 元数据
  surfaceOp?: 'replace'
  sourceEventSeqs?: number[] // 被此事件 shadow 的旧事件 seq
  replaceGeneration?: number
}

// ============================================================
// Session —— append-only 事件日志
// ============================================================

class Session {
  private events: SessionEvent[] = []
  private seqCounter = 0
  private replaceGeneration = 0

  append(type: string, data: any, surfaceMeta?: Partial<Pick<SessionEvent, 'surfaceOp' | 'sourceEventSeqs'>>): number {
    const seq = this.seqCounter++
    const event: SessionEvent = {
      seq,
      type,
      data,
      timestamp: Date.now(),
      ...surfaceMeta,
    }
    if (surfaceMeta?.surfaceOp === 'replace') {
      event.replaceGeneration = ++this.replaceGeneration
    }
    this.events.push(event)
    log('session', `append [${seq}] ${type}`)
    return seq
  }

  getEvents(): SessionEvent[] {
    return [...this.events]
  }

  /** fork：从指定 boundary 切出子会话 */
  fork(boundarySeq: number): Session {
    const child = new Session()
    // 继承 boundary 之前的所有事件（深拷贝）
    for (const event of this.events) {
      if (event.seq <= boundarySeq) {
        child.events.push({ ...event })
        child.seqCounter = Math.max(child.seqCounter, event.seq + 1)
      }
    }
    log('session', `fork at boundary=${boundarySeq}，继承 ${child.events.length} 个事件`)
    return child
  }
}

// ============================================================
// deriveMessages —— 从日志投影模型可见的消息
// ============================================================

interface Message {
  role: 'user' | 'assistant' | 'tool'
  content: string
  toolCallId?: string
}

function deriveMessages(session: Session): Message[] {
  const events = session.getEvents()

  // 收集被 shadow 的 seq（被 replacement 事件标记的旧事件）
  const shadowedSeqs = new Set<number>()
  for (const event of events) {
    if (event.surfaceOp === 'replace' && event.sourceEventSeqs) {
      for (const s of event.sourceEventSeqs) {
        shadowedSeqs.add(s)
      }
    }
  }

  const messages: Message[] = []
  for (const event of events) {
    // 跳过被 shadow 的事件
    if (shadowedSeqs.has(event.seq)) continue

    switch (event.type) {
      case 'user/message':
        messages.push({ role: 'user', content: event.data.content })
        break
      case 'assistant/message':
        messages.push({ role: 'assistant', content: event.data.content })
        break
      case 'tool/result':
        messages.push({
          role: 'tool',
          content: event.data.content,
          toolCallId: event.data.toolCallId,
        })
        break
    }
  }

  return messages
}

// ============================================================
// 演示
// ============================================================

async function main() {
  log('s04', '=== Session Log: 模型可见 ⟺ 已记录 ===\n')

  const session = new Session()

  // 1. 记录一个完整的 turn
  log('s04', '--- 记录 turn 1 ---')
  session.append('turn/start', { turnId: 1 })
  session.append('user/message', { content: '帮我读取文件' })
  session.append('step/start', { stepId: 1 })
  session.append('assistant/message', { content: '我来读取文件' })
  session.append('tool/call', { tool: 'read_file', args: { path: '/tmp/test.txt' } })
  session.append('tool/result', { content: '文件内容：hello', toolCallId: 'call_1' })
  session.append('assistant/message', { content: '文件内容是 hello' })
  session.append('step/end', { stepId: 1 })
  session.append('turn/end', { turnId: 1 })

  // 2. 投影消息
  log('s04', '\n--- deriveMessages() 投影 ---')
  let messages = deriveMessages(session)
  for (const msg of messages) {
    log('s04', `  [${msg.role}] ${msg.content}`)
  }
  log('s04', `共 ${messages.length} 条模型可见消息\n`)

  // 3. surface replace（压缩演示）
  log('s04', '--- surface replace（压缩不删日志）---')
  log('s04', '压缩前 raw log 事件数: ' + session.getEvents().length)

  // 压缩：shadow seq 2-6（user/message 到 tool/result）
  session.append('user/message', {
    content: '（摘要：用户请求读取文件，文件内容是 hello）',
  }, {
    surfaceOp: 'replace',
    sourceEventSeqs: [2, 3, 4, 5, 6, 7], // shadow 这些事件
  })

  log('s04', '压缩后 raw log 事件数: ' + session.getEvents().length + '（日志只增不减）')

  // 4. 压缩后的投影
  log('s04', '\n--- 压缩后 deriveMessages() 投影 ---')
  messages = deriveMessages(session)
  for (const msg of messages) {
    log('s04', `  [${msg.role}] ${msg.content}`)
  }
  log('s04', `共 ${messages.length} 条（被 shadow 的旧事件被排除）\n`)

  // 5. fork 演示
  log('s04', '--- fork（从 boundary 切出子会话）---')
  const childSession = session.fork(5) // 从 seq=5 切出
  const childMessages = deriveMessages(childSession)
  log('s04', `子会话继承 ${childSession.getEvents().length} 个事件`)
  log('s04', `子会话消息数: ${childMessages.length}`)

  // 6. raw log 完整性验证
  log('s04', '\n--- raw log 完整性验证 ---')
  log('s04', `原始日志事件数: ${session.getEvents().length}`)
  log('s04', '所有事件仍可回放（压缩只改投影，不改日志）')

  log('s04', '\n=== Session Log 演示完成 ===')
}

main().catch(console.error)
