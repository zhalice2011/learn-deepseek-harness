# s15: Self-Modification — agent 改自己的运行时

[s14](../s14_hooks_events/) → [s15](.) → [s16](../s16_multi_runtime/)

> *"agent 改自己的运行时"* — 检查、挂载、卸载自己的插件

**Harness 层**: 高级机制 —— dsh 最激进的特性。

---

## 问题

dsh 有一个激进的特性——agent 能在运行中检查、挂载、卸载自己的插件。这怎么做到的？安全吗？

---

## 解决方案

理解 `packages/self-modification/` 如何把"模型改自己"做成普通插件。

### 机制

agent 通过工具调用操作自己的运行时：
- `list_plugins` — 查看当前已挂载的插件
- `mount_plugin` — 运行时挂载新插件
- `unmount_plugin` — 运行时卸载插件

挂载/卸载通过 `ctx.effect()` 的注册/回滚机制，保证可逆。安全边界：agent 只能操作它有权限的 scope。

---

## 工作原理

### 第 1 步：定义 list_plugins 工具

```typescript
const listPluginsTool = {
  name: 'list_plugins',
  executor: async () => {
    return [...ctx.registry.entries()].map(([name, info]) => ({
      name,
      fibers: info.fibers.length,
    }))
  },
}
```

### 第 2 步：定义 mount_plugin 工具

```typescript
const mountPluginTool = {
  name: 'mount_plugin',
  executor: async (args) => {
    const fiber = ctx.plugin(args.plugin)
    return `已挂载 ${fiber.name}`
  },
}
```

### 第 3 步：定义 unmount_plugin 工具

```typescript
const unmountPluginTool = {
  name: 'unmount_plugin',
  executor: async (args) => {
    const fiber = findFiber(args.name)
    await ctx.dispose(fiber)
    return `已卸载 ${args.name}`
  },
}
```

---

## 试一下

```sh
npx tsx s15_self_modification/code.ts
```

观察重点：
- agent 可以列出、挂载、卸载插件
- 挂载/卸载是可逆的（effect 回滚）
- 安全边界：只能操作有权限的 scope

---

## 接下来

agent 能改自己了，但同一棵插件树如何产出 Web 应用、headless runner、ACP 服务器等不同形态？

[s16 Multi-Runtime](../s16_multi_runtime/) → 一棵树，多种形态。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：`docs/subsystems/extensions.md` / `packages/self-modification/` / `pnpm run demo:cordis` — 官方演示

</details>
