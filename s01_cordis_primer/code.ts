/**
 * s01: Cordis Primer — 五个概念，一切的基础
 *
 * 演示 Cordis 的五个核心概念：
 * 1. Plugin = Service 实现
 * 2. Context = 服务仓库
 * 3. inject 声明依赖
 * 4. Typed Events（emit / waterfall / parallel / serial）
 * 5. 注册是可逆 effect（disposer，卸载即回滚）
 *
 * 运行：npx tsx s01_cordis_primer/code.ts
 */

import { App, Service, Context, delay, log } from '../shared/cordis'

// ============================================================
// 概念 1 & 2: Plugin = Service 实现，Context = 服务仓库
// ============================================================

// 声明 merging —— 让 ctx.greeting 类型安全（编译时，不生成代码）
declare module '../shared/cordis' {
  interface Context {
    greeting: GreetingService
  }
  interface Events {
    'greeting/said'(name: string): void
    'pipeline/process'(input: string, next: () => Promise<string>): Promise<string>
  }
}

class GreetingService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'greeting') // 注册到 ctx.greeting
  }

  start() {}

  hello(name: string): string {
    this.ctx.emit('greeting/said', name) // 事件通知
    return `Hello, ${name}!`
  }
}

// ============================================================
// 概念 3: inject 声明依赖
// ============================================================

// consumer 插件依赖 greeting 服务
const consumerPlugin = {
  name: 'consumer',
  inject: ['greeting'], // Cordis 等待 greeting 就绪后才加载
  apply(ctx: Context) {
    log('consumer', ctx.greeting.hello('World'))
  },
}

// ============================================================
// 概念 5: 注册是可逆 effect
// ============================================================

const timerPlugin = {
  name: 'timer',
  apply(ctx: Context) {
    ctx.effect(() => {
      const id = setInterval(() => log('timer', 'tick'), 100)
      return () => {
        // disposer —— 卸载时自动调用
        clearInterval(id)
        log('timer', 'cleaned up')
      }
    })
  },
}

// ============================================================
// 概念 4: Typed Events —— emit / waterfall
// ============================================================

const eventPlugin = {
  name: 'events',
  apply(ctx: Context) {
    // on() 本身就是 effect —— 卸载自动移除
    ctx.on('greeting/said', (name: string) => {
      log('events', `heard: greeted ${name}`)
    })

    // waterfall listener 1: 包装下游结果
    ctx.on('pipeline/process', async (input: string, next: () => Promise<string>) => {
      const downstream = await next()
      return downstream.toUpperCase()
    })

    // waterfall listener 2: 可短路
    ctx.on('pipeline/process', async (input: string, next: () => Promise<string>) => {
      if (input.includes('blocked')) return '** blocked **'
      return next()
    })
  },
}

// ============================================================
// 演示
// ============================================================

async function main() {
  log('s01', '=== Cordis Primer: 五个概念 ===\n')

  const app = new App()
  const ctx = app.ctx

  // 1. 挂载 greeting service（provider）
  ctx.plugin(GreetingService)
  log('s01', '挂载 GreetingService → ctx.greeting 可用\n')

  // 2. 挂载 consumer（inject greeting，自动等待就绪）
  ctx.plugin(consumerPlugin)
  log('s01', '')

  // 3. 挂载 timer（演示 effect 回滚）
  const timerFiber = ctx.plugin(timerPlugin)
  log('s01', '挂载 timer —— 100ms 后开始 tick\n')

  // 4. 挂载 events listener
  ctx.plugin(eventPlugin)
  log('s01', '挂载 events listener\n')

  // 5. 演示 waterfall 正常委托
  log('s01', '--- waterfall 演示 ---')
  const result1 = await ctx.waterfall(
    'pipeline/process',
    'hello',
    async () => 'hello', // fallback
  )
  log('s01', `waterfall('hello') → "${result1}"`) // → "HELLO"

  // 6. 演示 waterfall 短路
  const result2 = await ctx.waterfall(
    'pipeline/process',
    'blocked words',
    async () => 'blocked words',
  )
  log('s01', `waterfall('blocked words') → "${result2}"`) // → "** blocked **"

  log('s01', '\n--- 等待 timer tick ---')
  await delay(250)

  log('s01', '\n--- 卸载 timer（演示 effect 回滚）---')
  await ctx.dispose(timerFiber)
  log('s01', 'timer 已卸载，tick 停止\n')

  log('s01', '=== 五个概念演示完成 ===')
}

main().catch(console.error)
