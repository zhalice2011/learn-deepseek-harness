# s03: Profile & Bundle — 从空根开始，分层叠出整棵树

[s02](../s02_plugin_model/) → [s03](.) → [s04](../s04_session_log/)

> *"从空根开始，分层叠出整棵树"* — profile → bundle → patch 三层组合

**Harness 层**: 组合层 —— dsh 没有特权内核，运行中的 dsh 是怎么组合出来的？

---

## 问题

dsh 没有一个 `main()` 函数硬编码"先加载 agent loop，再加载 tools，再加载 llm"。那运行中的 `dsh` 进程是怎么来的？

- `dsh --profile web` 启动一个 Web 应用
- `dsh --profile headless` 启动一个无头 runner
- `dsh --profile acp` 启动一个 ACP 服务器

它们共享什么？区别在哪？答案在三层组合模型：**Profile → Bundle → Patch**。

---

## 解决方案

理解 profile → bundle → patch 的三层组合模型，亲手叠出一棵最小插件树。

### 三层组合模型

```
Profile（命名的组合方案）
  ├── bundle: base          ← 每个 profile 的第一层
  ├── bundle: web-app       ← web profile 独有
  └── patch: cordis.patch.yml

Bundle（Cordis config 行的分发格式）
  └── 每个 bundle 在 package.json 的 dsh.bundle.patch 指向一个 patch 文件

Patch 层序（从下到上叠加）：
  1. profile 的 bundle 列表顺序
  2. profile 的 cordis.patch.yml
  3. home 级 cordis.patch.yml
  4. --patch 覆盖
```

### Patch 语义

Patch 按行 id 替换整段 config——不是 deep-merge，是**整段替换**。

```yaml
# base bundle 的 cordis.patch.yml
- id: tools
  name: '@deepseek-ai/dsh-tools'
  config:
    maxParallel: 10

# web-app bundle 的 patch 替换 tools 行
- id: tools
  name: '@deepseek-ai/dsh-tools'
  config:
    maxParallel: 5        # 整段替换，不是 merge
    presentAs: native
```

---

## 工作原理

### 第 1 步：定义一个最小 bundle

每个 bundle = 一个 `cordis.patch.yml` + 它引用的插件。

```typescript
// base bundle
const baseBundle = {
  id: 'base',
  entries: [
    { id: 'session', plugin: SessionPlugin, config: { formatVersion: 1 } },
    { id: 'tools', plugin: ToolsPlugin, config: { maxParallel: 10 } },
  ],
}
```

### 第 2 步：用 loader 从空根开始叠加 bundle

```typescript
function loadProfile(bundles: Bundle[]): Context {
  const ctx = new Context()
  for (const bundle of bundles) {
    for (const entry of bundle.entries) {
      ctx.plugin(entry.plugin, entry.config) // 叠加
    }
  }
  return ctx
}
```

### 第 3 步：演示上层 patch 替换下层行的 config

```typescript
// web profile = base + web-app
const webProfile = loadProfile([baseBundle, webAppBundle])
// webAppBundle 的 tools 行替换了 baseBundle 的 tools 行
```

### 第 4 步：演示 `!!js` 条件禁用

dsh 用 `!!js process.platform === 'win32'` 门控平台特定插件。

---

## 试一下

```sh
npx tsx s03_profile_bundle/code.ts
```

观察重点：
- base + web-app 叠加后，tools 的 config 被替换
- 不同 profile 产出不同的插件树
- `!!js` 条件禁用跳过特定条目

---

## 接下来

组合层解决了"怎么叠出树"，但树上的插件怎么共享数据？dsh 说"凡是进模型的必须能从 session log 重建"——这个不变式怎么实现？

[s04 Session Log](../s04_session_log/) → append-only 事件日志和 deriveMessages() 投影。

<details>
<summary>深入 dsh 源码</summary>

**精读源码**：
- `packages/bundle/base/README.md` — dsh-base：每个 profile 的第一层
- `packages/bundle/base/cordis.patch.yml` — 实际的 patch 行
- `packages/boot/app-boot/` — 启动胶水：profile/bundle 解析

**生产实现的关键机制**：
- `dsh --dump-config` 查看实际组合树
- `!!js` 表达式用于 `config` 和 `disabled` 字段的条件组合
- `isolate` realm 让 bundle 内的服务实例隔离
- Patch 层序：profile bundles → profile patch → home patch → `--patch` 覆盖

</details>
