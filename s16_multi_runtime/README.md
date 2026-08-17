# s16: Multi-Runtime — 一棵树，多种形态

[s15](../s15_self_modification/) → [s16](.) → [s17](../s17_comprehensive/)

> *"一棵树，多种形态"* — 同一棵插件树通过不同 bundle 层产出不同运行形态

**Harness 层**: 收束层 —— 多形态组合。

---

## 问题

dsh 可以是 Web 应用、headless runner、ACP 服务器、JSON-RPC 服务器、Python SDK。它们共享什么？区别在哪？为什么能"换皮不换骨"？

---

## 解决方案

理解同一棵插件树如何通过不同 bundle 层产出不同运行形态。

### 机制

所有形态共享同一棵 Cordis 插件树（base 层），只是**最上面一层 bundle 不同**：

```
                ┌─── web-app bundle  → WebServer + React 前端
base bundle ────┤─── headless bundle → Runner（一次性执行）
                ├─── sdk bundle      → JSON-RPC Server
                └─── acp bundle      → ACP Server
```

关键概念：`dsh-base` 是每个 profile 的第一层，上面叠加不同 bundle 就产出不同产品形态。

---

## 工作原理

### 第 1 步：定义 base bundle（所有形态共享）

```typescript
const baseBundle: Bundle = {
  id: 'base',
  entries: [
    { id: 'session', plugin: SessionService, config: {} },
    { id: 'tools', plugin: ToolsService, config: {} },
    { id: 'agentLoop', plugin: AgentLoopService, config: {} },
  ],
}
```

base 层提供核心能力：会话、工具、agent loop。无论什么形态，这些能力都必须有。

### 第 2 步：定义 Web bundle

```typescript
const webAppBundle: Bundle = {
  id: 'web-app',
  entries: [
    { id: 'webServer', plugin: WebServerService, config: { port: 3000 } },
    { id: 'apiRoute', plugin: ApiRoutePlugin, config: { path: '/api/chat' } },
  ],
}
```

Web bundle 叠加一个 HTTP 服务器和一个 API 端点。用户通过浏览器发请求，agent 在服务器里跑。

### 第 3 步：定义 Headless bundle

```typescript
const headlessBundle: Bundle = {
  id: 'headless',
  entries: [
    { id: 'runner', plugin: RunnerService, config: { mode: 'oneshot' } },
  ],
}
```

Headless bundle 叠加一个一次性 runner：接收 CLI 参数 → 跑一个 turn → 退出。无服务器进程。

### 第 4 步：定义 SDK bundle

```typescript
const sdkBundle: Bundle = {
  id: 'sdk',
  entries: [
    { id: 'rpcServer', plugin: RpcServerService, config: { protocol: 'jsonrpc' } },
  ],
}
```

SDK bundle 暴露 JSON-RPC 协议，外部程序（含 Python SDK）通过 RPC 调用 dsh 能力。

### 第 5 步：加载不同 profile 产出不同形态

```typescript
// web 形态 = base + web-app
const webCtx = loadProfile('web', [baseBundle, webAppBundle])

// headless 形态 = base + headless
const headlessCtx = loadProfile('headless', [baseBundle, headlessBundle])
```

两棵树的 base 层完全一致，区别只在最上面一层。这就是"一棵树，多种形态"。

---

## 试一下

```sh
npx tsx s16_multi_runtime/code.ts
```

观察重点：
- 三个 profile（web / headless / sdk）共享同一棵 base 插件树
- Web 形态启动 HTTP 服务器，提供 `/api/chat` 端点
- Headless 形态一次性执行任务后退出
- SDK 形态暴露 JSON-RPC 协议
- 切换形态只需换 bundle，不需要改任何插件代码

---

## 接下来

所有形态都理解了。把前 16 课的所有插件挂到同一棵树上，会是什么样子？

[s17 Comprehensive](../s17_comprehensive/) → 所有插件，一棵树。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：

- `packages/bundle/base/` — dsh-base：每个 profile 的第一层，提供模型/工具/持久化/策略
- `packages/bundle/web-app/` — Web bundle：React 前端 + WebServer
- `packages/bundle/headless/` — headless bundle：一次性 runner，无服务器
- `packages/sdk/` — JSON-RPC 协议、服务器和 TypeScript 客户端
- `packages/acp/` — automation-only Agent Client Protocol 服务器
- `python/sdk/` — Python 客户端 SDK + 单文件 exe 分发运行时

**生产实现与教学版的差异**：
- 生产版 bundle 是真正的 `cordis.patch.yml` 文件，通过 `dsh --dump-config` 查看实际组合树
- 教学版用 TypeScript 对象模拟 bundle，简化了 YAML 解析和 patch 叠加
- 生产版 Web bundle 包含完整 React 前端和 WebSocket 流式响应
- 生产版 SDK bundle 实现完整的 JSON-RPC 2.0 协议（含通知、批量请求）
- 生产版 ACP server 是 automation-only 的，不支持人机交互

</details>
