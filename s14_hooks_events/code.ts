/**
 * s14: Hooks & Events — 事件是扩展点，不改 loop
 *
 * 演示：
 * 1. 三大事件域（session / agent / capability）
 * 2. 四种分发模式（emit / waterfall / parallel / serial）
 * 3. agent/pre-step 请求改写
 * 4. tools/pre-execute deny 策略
 * 5. agent/turn-stopping serial 检查
 *
 * 运行：npx tsx s14_hooks_events/code.ts
 */

import { App, Context, log, delay } from '../shared/cordis'

declare module '../shared/cordis' {
  interface Events {
    // Agent events
    'agent/pre-step'(data: any, next: any): Promise<any>
    'agent/turn-stopping'(data: any): Promise<any>
    // Capability events
    'tools/pre-execute'(call: any, next: any): Promise<any>
    // Session events
    'session/event'(data: any): void
  }
}

// ============================================================
// 插件 1: agent/pre-step 请求改写（waterfall）
// ============================================================

const requestRewritePlugin = {
  name: 'requestRewrite',
  apply(ctx: Context) {
    ctx.on('agent/pre-step', async (data: any, next: any) => {
      log('hook', `[agent/pre-step] listener 1: 原始输入="${data.input}"`)
      // 改写输入
      const modified = { ...data, input: `[steered] ${data.input}` }
      return next(modified)
    })

    ctx.on('agent/pre-step', async (data: any, next: any) => {
      log('hook', `[agent/pre-step] listener 2: 收到="${data.input}"`)
      if (data.step >= 3) {
        log('hook', `[agent/pre-step] listener 2: 超过 3 步，拒绝`)
        return null // short-circuit
      }
      return next(data)
    })
    log('plugin', 'requestRewrite 已挂载（agent/pre-step waterfall）')
  },
}

// ============================================================
// 插件 2: tools/pre-execute deny 策略（waterfall）
// ============================================================

const denyPlugin = {
  name: 'denyPolicy',
  apply(ctx: Context) {
    ctx.on('tools/pre-execute', async (call: any, next: any) => {
      log('hook', `[tools/pre-execute] 检查: ${call.name}(${JSON.stringify(call.args)})`)
      if (call.name === 'rm' && call.args.force) {
        log('hook', `[tools/pre-execute] DENY: 禁止强制删除`)
        return { decision: 'deny', reason: '禁止 rm -f' }
      }
      return next()
    })
    log('plugin', 'denyPolicy 已挂载（tools/pre-execute waterfall）')
  },
}

// ============================================================
// 插件 3: agent/turn-stopping serial 检查
// ============================================================

const stoppingPlugin = {
  name: 'stoppingCheck',
  apply(ctx: Context) {
    ctx.on('agent/turn-stopping', async (data: any) => {
      log('hook', `[agent/turn-stopping] 检查: step=${data.step}`)
      if (data.step >= 5) {
        return { stop: true, reason: '超过 5 步上限' }
      }
      return null // 不 stop，继续
    })
    log('plugin', 'stoppingCheck 已挂载（agent/turn-stopping serial）')
  },
}

// ============================================================
// 插件 4: session/event 广播（emit）
// ============================================================

const sessionObserverPlugin = {
  name: 'sessionObserver',
  apply(ctx: Context) {
    ctx.on('session/event', (data: any) => {
      log('session', `[session/event] ${data.type}: ${JSON.stringify(data.payload)}`)
    })
    log('plugin', 'sessionObserver 已挂载（session/event emit）')
  },
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s14', '=== Hooks & Events: 事件是扩展点 ===\n')

  const app = new App()
  app.use(requestRewritePlugin, denyPlugin, stoppingPlugin, sessionObserverPlugin)
  const ctx = app.ctx

  // 1. emit 演示
  log('s14', '--- emit 演示（session/event）---')
  ctx.emit('session/event', { type: 'turn/start', payload: { turnId: 1 } })
  ctx.emit('session/event', { type: 'assistant/message', payload: { content: 'hello' } })
  log('s14', '')

  // 2. waterfall 演示（agent/pre-step）
  log('s14', '--- waterfall 演示（agent/pre-step）---')
  const result1 = await ctx.waterfall('agent/pre-step', { input: '读取文件', step: 0 }, async () => ({ input: '读取文件', step: 0 }))
  log('s14', `结果: ${JSON.stringify(result1)}\n`)

  // short-circuit 演示
  log('s14', '--- waterfall short-circuit（step=3 被拒绝）---')
  const result2 = await ctx.waterfall('agent/pre-step', { input: '继续', step: 3 }, async () => ({ input: '继续', step: 3 }))
  log('s14', `结果: ${result2 === null ? 'null（被拒绝）' : JSON.stringify(result2)}\n`)

  // 3. waterfall 演示（tools/pre-execute）
  log('s14', '--- waterfall 演示（tools/pre-execute）---')
  const allowResult = await ctx.waterfall('tools/pre-execute', { name: 'read_file', args: { path: '/tmp' } }, async () => ({ decision: 'allow' }))
  log('s14', `read_file 结果: ${JSON.stringify(allowResult)}`)

  const denyResult = await ctx.waterfall('tools/pre-execute', { name: 'rm', args: { force: true } }, async () => ({ decision: 'allow' }))
  log('s14', `rm -f 结果: ${JSON.stringify(denyResult)}\n`)

  // 4. serial 演示（agent/turn-stopping）
  log('s14', '--- serial 演示（agent/turn-stopping）---')
  const stopResult1 = await ctx.serial('agent/turn-stopping', { step: 3 })
  log('s14', `step=3 结果: ${stopResult1 === undefined ? 'undefined（不 stop）' : JSON.stringify(stopResult1)}`)

  const stopResult2 = await ctx.serial('agent/turn-stopping', { step: 6 })
  log('s14', `step=6 结果: ${JSON.stringify(stopResult2)}\n`)

  // 5. parallel 演示
  log('s14', '--- parallel 演示 ---')
  await ctx.parallel('session/event', { type: 'parallel-test', payload: '所有 listener 并行执行' })

  log('s14', '\n=== Hooks & Events 演示完成 ===')
  log('s14', '关键点：四种分发模式，插件只挂在需要的扩展点，不改 loop')
}

main().catch(console.error)
