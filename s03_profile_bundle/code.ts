/**
 * s03: Profile & Bundle — 从空根开始，分层叠出整棵树
 *
 * 演示：
 * 1. bundle = cordis config 行的分发格式
 * 2. profile = 命名的 bundle 列表
 * 3. patch 按行 id 替换整段 config（非 deep-merge）
 * 4. !!js 条件禁用
 * 5. 不同 profile 产出不同插件树
 *
 * 运行：npx tsx s03_profile_bundle/code.ts
 */

import { App, Service, Context, log } from '../shared/cordis'

// ============================================================
// 模拟 bundle：每个 bundle 是一组 config 条目
// ============================================================

interface BundleEntry {
  id: string
  plugin: any
  config: Record<string, any>
  disabled?: boolean | string // !!js 条件表达式（教学版用字符串模拟）
}

interface Bundle {
  id: string
  entries: BundleEntry[]
}

// ============================================================
// 模拟插件：Session / Tools / WebServer / HeadlessRunner
// ============================================================

declare module '../shared/cordis' {
  interface Context {
    session: SessionService
    tools: ToolsService
    webServer: WebServerService
    runner: RunnerService
  }
}

class SessionService extends Service {
  formatVersion = 1
  constructor(ctx: Context) { super(ctx, 'session') }
  start() { log('session', `启动 (formatVersion=${this.formatVersion})`) }
}

class ToolsService extends Service {
  maxParallel = 10
  presentAs: 'native' | 'code' = 'native'
  constructor(ctx: Context) { super(ctx, 'tools') }
  start() { log('tools', `启动 (maxParallel=${this.maxParallel}, presentAs=${this.presentAs})`) }
}

class WebServerService extends Service {
  port = 3000
  constructor(ctx: Context) { super(ctx, 'webServer') }
  start() { log('webServer', `启动 (port=${this.port})`) }
}

class RunnerService extends Service {
  mode: 'oneshot' | 'daemon' = 'oneshot'
  constructor(ctx: Context) { super(ctx, 'runner') }
  start() { log('runner', `启动 (mode=${this.mode})`) }
}

// ============================================================
// 定义 bundle
// ============================================================

// base bundle —— 每个 profile 的第一层
const baseBundle: Bundle = {
  id: 'base',
  entries: [
    { id: 'session', plugin: SessionService, config: { formatVersion: 1 } },
    { id: 'tools', plugin: ToolsService, config: { maxParallel: 10 } },
  ],
}

// web-app bundle —— web 独有，替换 tools 的 config
const webAppBundle: Bundle = {
  id: 'web-app',
  entries: [
    // 替换 tools 行（整段替换，非 merge）
    { id: 'tools', plugin: ToolsService, config: { maxParallel: 5, presentAs: 'native' } },
    { id: 'webServer', plugin: WebServerService, config: { port: 3000 } },
  ],
}

// headless bundle —— 无头 runner
const headlessBundle: Bundle = {
  id: 'headless',
  entries: [
    { id: 'tools', plugin: ToolsService, config: { maxParallel: 3, presentAs: 'code' } },
    { id: 'runner', plugin: RunnerService, config: { mode: 'oneshot' } },
  ],
}

// ============================================================
// Profile loader —— 从空根叠加 bundle
// ============================================================

/**
 * 模拟 Cordis loader 的 patch 叠加语义：
 * - 按行 id 替换整段 config（非 deep-merge）
 * - !!js 条件禁用（教学版用字符串模拟）
 */
function loadProfile(profileName: string, bundles: Bundle[], platform?: string): Context {
  log('loader', `加载 profile "${profileName}"${platform ? ` (platform=${platform})` : ''}`)

  // 合并所有 bundle 的 entries，按 id 去重（后者替换前者）
  const mergedEntries = new Map<string, BundleEntry>()
  for (const bundle of bundles) {
    for (const entry of bundle.entries) {
      // !!js 条件禁用检查
      if (entry.disabled === 'win32' && platform === 'darwin') {
        log('loader', `  跳过 ${entry.id} (!!js 条件不满足)`)
        continue
      }
      mergedEntries.set(entry.id, entry)
    }
  }

  // 按顺序挂载
  const ctx = new Context()
  for (const [, entry] of mergedEntries) {
    log('loader', `  挂载 ${entry.id} (config=${JSON.stringify(entry.config)})`)
    // 教学版：直接挂载插件，config 通过 service 属性设置
    const fiber = ctx.plugin(entry.plugin)
    // 模拟 config 注入
    const service = ctx.get(entry.id)
    if (service) {
      Object.assign(service, entry.config)
    }
  }

  return ctx
}

// ============================================================
// 主程序
// ============================================================

async function main() {
  log('s03', '=== Profile & Bundle: 分层叠出整棵树 ===\n')

  // 1. web profile = base + web-app
  log('s03', '--- 加载 web profile ---')
  const webCtx = loadProfile('web', [baseBundle, webAppBundle])
  log('s03', 'web profile 插件树: session + tools(maxParallel=5) + webServer\n')

  // 2. headless profile = base + headless
  log('s03', '--- 加载 headless profile ---')
  const headlessCtx = loadProfile('headless', [baseBundle, headlessBundle])
  log('s03', 'headless profile 插件树: session + tools(maxParallel=3) + runner\n')

  // 3. !!js 条件禁用演示
  log('s03', '--- !!js 条件禁用演示（模拟 macOS 跳过 win32-only 插件）---')
  const winOnlyBundle: Bundle = {
    id: 'win-only',
    entries: [
      { id: 'powershell', plugin: class extends Service { constructor(c: Context) { super(c, 'powershell') } start() {} }, config: {}, disabled: 'win32' },
    ],
  }
  loadProfile('cross-platform', [baseBundle, winOnlyBundle], 'darwin')

  log('s03', '\n=== Profile & Bundle 演示完成 ===')
  log('s03', '关键点：同一棵插件树，不同 bundle 层产出不同形态')
}

main().catch(console.error)
