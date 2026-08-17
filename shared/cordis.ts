/**
 * 精简 Cordis 运行时 — 教学版
 *
 * 这是 dsh vendored Cordis 的最小教学实现，保留了五个核心概念：
 * 1. Plugin = Service 实现（函数式 / 类式）
 * 2. Context = 服务仓库（ctx.<key>）
 * 3. inject 声明依赖（Cordis 等待服务就绪）
 * 4. Typed Events（emit / waterfall / parallel / serial）
 * 5. 注册是可逆 effect（disposer，卸载即回滚）
 *
 * 每课代码 import 这个文件即可获得完整的 Cordis 能力。
 * 参考源码：reference-project/deepseek-harness/docs/cordis-primer.md
 */

// ============================================================
// 类型定义
// ============================================================

/** 插件函数式形态 */
export interface PluginFunction {
  (ctx: Context): void | Promise<void>
  name?: string
  inject?: string[]
  apply?: never // 函数本身就是 apply
}

/** 插件对象式形态 */
export interface PluginObject {
  name?: string
  inject?: string[]
  apply(ctx: Context): void | Promise<void>
}

/** 插件类式形态（Service 子类） */
export abstract class Service {
  constructor(public ctx: Context, public name: string) {
    // 构造时自动注册到 ctx 的服务仓库
    ctx.registerService(name, this)
  }

  abstract start(): void | Promise<void>
}

export type Plugin = PluginFunction | PluginObject | (new (ctx: Context) => Service)

/** Disposer —— 注册时返回，卸载时调用 */
export type Disposer = () => void | Promise<void>

/** Fiber 状态机：PENDING → LOADING → ACTIVE → UNLOADING → DISPOSED */
export enum FiberState {
  PENDING = 'PENDING',
  LOADING = 'LOADING',
  ACTIVE = 'ACTIVE',
  UNLOADING = 'UNLOADING',
  DISPOSED = 'DISPOSED',
  FAILED = 'FAILED',
}

// ============================================================
// Fiber —— 一个已加载插件实例的运行时句柄
// ============================================================

interface Fiber {
  name: string
  state: FiberState
  inject: string[]
  disposers: Disposer[]
  children: Fiber[]
  apply: (ctx: Context) => void | Promise<void>
  parent: Fiber | null
}

// ============================================================
// Context —— 服务仓库 + 事件总线 + effect 注册器
// ============================================================

export class Context {
  /** 服务仓库：name → Service 实例 */
  private services = new Map<string, Service>()
  /** 事件监听器：eventName → listener[] */
  private listeners = new Map<string, Array<{ listener: Function; fiber: Fiber }>>()
  /** 插件注册表：name → runtime info */
  registry = new Map<string, { fibers: Fiber[] }>()
  /** 当前正在 apply 的 fiber（用于 effect 归属） */
  private currentFiber: Fiber | null = null
  /** 根 fiber */
  private rootFiber: Fiber

  constructor() {
    // 根 fiber —— 持有所有顶层插件的 disposer
    this.rootFiber = {
      name: 'root',
      state: FiberState.ACTIVE,
      inject: [],
      disposers: [],
      children: [],
      apply: () => {},
      parent: null,
    }
    this.registry.set('root', { fibers: [this.rootFiber] })

    // 返回 Proxy：ctx.serviceName 自动转发到 services map
    return new Proxy(this, {
      get(target: any, prop: string | symbol, receiver: any) {
        // 先检查 target 自身（含原型链）是否有该属性
        const desc = Object.getOwnPropertyDescriptor(target, prop) ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), prop)
        if (desc !== undefined) {
          // 是 target 自己的属性/方法 → 直接返回
          return Reflect.get(target, prop, receiver)
        }
        // 不是 target 的属性 → 检查是否是服务名
        if (typeof prop === 'string' && target.services.has(prop)) {
          return target.services.get(prop)
        }
        return undefined
      },
    })
  }

  // ----------------------------------------------------------
  // 服务获取
  // ----------------------------------------------------------

  /** 直接获取服务（可能 undefined） */
  get<T = any>(key: string): T | undefined {
    return this.services.get(key) as T | undefined
  }

  // ----------------------------------------------------------
  // 插件加载
  // ----------------------------------------------------------

  /** 从代码挂载一个插件，返回 fiber 句柄 */
  plugin(plugin: Plugin): Fiber {
    const fiber = this.createFiber(plugin)
    this.mountFiber(fiber)
    return fiber
  }

  /** 卸载一个 fiber（递归卸载子 fiber + 逆序执行 disposer） */
  async dispose(fiber: Fiber): Promise<void> {
    if (fiber.state === FiberState.DISPOSED) return
    fiber.state = FiberState.UNLOADING

    // 先递归卸载子 fiber
    for (const child of [...fiber.children].reverse()) {
      await this.dispose(child)
    }

    // 逆序执行 disposer
    for (const disposer of [...fiber.disposers].reverse()) {
      try {
        await disposer()
      } catch (e) {
        // disposer 失败不阻断其他清理
        console.error(`[cordis] disposer error in ${fiber.name}:`, e)
      }
    }

    // 如果 fiber 注册了 service，移除它
    if (fiber.serviceName) {
      this.services.delete(fiber.serviceName)
    }

    fiber.disposers = []
    fiber.children = []
    fiber.state = FiberState.DISPOSED
  }

  // ----------------------------------------------------------
  // effect 注册
  // ----------------------------------------------------------

  /**
   * 注册一个可回滚的 effect，返回 disposer 时 Cordis 在卸载时调用它。
   * 如果 effect 自身就是 Cordis 管理的注册（如 ctx.on），无需手动包 effect。
   */
  effect(disposer: Disposer): void {
    if (!this.currentFiber) {
      // 没有当前 fiber 时挂到 root
      this.rootFiber.disposers.push(disposer)
      return
    }
    this.currentFiber.disposers.push(disposer)
  }

  // ----------------------------------------------------------
  // 事件系统
  // ----------------------------------------------------------

  /** 注册事件监听器（本身是 effect，卸载自动移除） */
  on(event: string, listener: Function): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, [])
    }
    const entry = { listener, fiber: this.currentFiber ?? this.rootFiber }
    this.listeners.get(event)!.push(entry)

    // 注册移除 disposer
    this.effect(() => {
      const arr = this.listeners.get(event)
      if (arr) {
        const idx = arr.indexOf(entry)
        if (idx >= 0) arr.splice(idx, 1)
      }
    })
  }

  /** emit —— 同步广播，不收集返回值 */
  emit(event: string, ...args: any[]): void {
    const arr = this.listeners.get(event)
    if (!arr) return
    for (const { listener } of arr) {
      try {
        listener(...args)
      } catch (e) {
        console.error(`[cordis] emit listener error for ${event}:`, e)
      }
    }
  }

  /** parallel —— 所有 listener 并行执行，一起 await */
  async parallel(event: string, ...args: any[]): Promise<void> {
    const arr = this.listeners.get(event)
    if (!arr) return
    await Promise.all(arr.map(({ listener }) => listener(...args)))
  }

  /** serial —— 有序执行，第一个非 null/false/undefined 返回值获胜并停止后续 */
  async serial<T>(event: string, ...args: any[]): Promise<T | undefined> {
    const arr = this.listeners.get(event)
    if (!arr) return undefined
    for (const { listener } of arr) {
      const result = await listener(...args)
      if (result !== null && result !== false && result !== undefined) {
        return result as T
      }
    }
    return undefined
  }

  /**
   * waterfall —— around-middleware。
   * listener 收到 (...args, next)，调 next() 委托给下游，不调则短路。
   */
  async waterfall<T>(event: string, ...argsAndNext: any[]): Promise<T> {
    const arr = this.listeners.get(event)
    // 最后一个参数是 next（fallback）
    const args = argsAndNext.slice(0, -1)
    const fallback = argsAndNext[argsAndNext.length - 1] as () => Promise<T>

    if (!arr || arr.length === 0) {
      return fallback()
    }

    let index = 0
    const runNext = async (): Promise<T> => {
      if (index >= arr.length) {
        return fallback()
      }
      const { listener } = arr[index++]
      return listener(...args, runNext)
    }

    return runNext()
  }

  // ----------------------------------------------------------
  // 内部：fiber 创建与挂载
  // ----------------------------------------------------------

  private createFiber(plugin: Plugin): Fiber {
    let name: string
    let inject: string[]
    let apply: (ctx: Context) => void | Promise<void>
    let serviceName: string | undefined

    // Service 类式（必须先检查：Service 类也是 function）
    if (typeof plugin === 'function' && plugin.prototype instanceof Service) {
      const ServiceClass = plugin as new (ctx: Context) => Service
      name = ServiceClass.name
      inject = (ServiceClass as any).inject || []
      serviceName = (ServiceClass as any).serviceName || name.toLowerCase()
      apply = (ctx: Context) => {
        const instance = new ServiceClass(ctx)
        // start 是 service 的生命周期入口
        if (instance.start) instance.start()
      }
    } else if (typeof plugin === 'function') {
      // 函数式插件
      name = (plugin as PluginFunction).name || plugin.name || 'anonymous'
      inject = (plugin as PluginFunction).inject || []
      apply = plugin as (ctx: Context) => void | Promise<void>
    } else if (typeof plugin === 'object' && plugin !== null) {
      const obj = plugin as PluginObject
      name = obj.name || 'anonymous'
      inject = obj.inject || []
      apply = obj.apply.bind(obj)
    } else {
      throw new Error(`Invalid plugin shape: ${plugin}`)
    }

    const fiber: Fiber = {
      name,
      state: FiberState.PENDING,
      inject,
      disposers: [],
      children: [],
      apply,
      parent: this.currentFiber,
      serviceName,
    }

    return fiber
  }

  private mountFiber(fiber: Fiber): void {
    // 检查 inject 依赖是否满足
    for (const dep of fiber.inject) {
      if (!this.services.has(dep)) {
        // PENDING —— 依赖未满足，记录但不加载
        // 教学版简化：不实现自动重试，直接警告
        console.warn(`[cordis] ${fiber.name} is PENDING — waiting for service "${dep}"`)
        if (!this.registry.has(fiber.name)) {
          this.registry.set(fiber.name, { fibers: [] })
        }
        this.registry.get(fiber.name)!.fibers.push(fiber)
        return
      }
    }

    // 依赖满足，开始加载
    fiber.state = FiberState.LOADING
    const prevFiber = this.currentFiber
    this.currentFiber = fiber

    try {
      fiber.apply(this)

      // 注册到 registry
      if (!this.registry.has(fiber.name)) {
        this.registry.set(fiber.name, { fibers: [] })
      }
      this.registry.get(fiber.name)!.fibers.push(fiber)

      // 挂到父 fiber 的 children
      if (prevFiber) {
        prevFiber.children.push(fiber)
      } else {
        this.rootFiber.children.push(fiber)
      }

      fiber.state = FiberState.ACTIVE
    } catch (e) {
      fiber.state = FiberState.FAILED
      console.error(`[cordis] plugin ${fiber.name} failed to load:`, e)
      throw e
    } finally {
      this.currentFiber = prevFiber
    }
  }

  // ----------------------------------------------------------
  // Service 注册（供 Service 构造函数使用）
  // ----------------------------------------------------------

  /** 供 Service 子类在构造时注册自己 */
  registerService(name: string, instance: Service): void {
    this.services.set(name, instance)
  }

  /** 卸载 root —— 用于进程退出前的清理 */
  async shutdown(): Promise<void> {
    await this.dispose(this.rootFiber)
  }
}

// 扩展 Fiber 接口以包含 serviceName
interface Fiber {
  serviceName?: string
}

// ============================================================
// App —— 顶层启动器
// ============================================================

export class App {
  ctx: Context

  constructor() {
    this.ctx = new Context()
  }

  /** 挂载一个或多个插件 */
  use(...plugins: Plugin[]): this {
    for (const p of plugins) {
      this.ctx.plugin(p)
    }
    return this
  }

  /** 启动并运行一个回调，结束后自动清理 */
  async run(fn: (ctx: Context) => void | Promise<void>): Promise<void> {
    try {
      await fn(this.ctx)
    } finally {
      await this.ctx.shutdown()
    }
  }
}

// ============================================================
// 辅助工具
// ============================================================

/** 日志辅助 —— 每课可复用的打印格式 */
export function log(tag: string, ...args: any[]): void {
  console.log(`[${tag}]`, ...args)
}

/** 延迟辅助 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
