# 项目介绍

`learn-deepseek-harness` 是一个 0→1 的插件化 agent 平台架构学习项目。

## 项目定位

它不教"如何写一个 agent loop"。它教的是：**当 agent loop 本身也变成可替换的插件时，整个平台如何被组合出来、如何被扩展、如何被替换。**

| 项目 | 定位 | 核心隐喻 |
|---|---|---|
| claude-code | 在一个固定 loop 上叠加 harness 机制 | "造一辆车"——loop 是引擎，机制是轮子/方向盘/刹车 |
| dsh | 用插件组合出一整个可替换的 agent 平台 | "造一个造车的工厂"——每个零件都是可插拔模块，连引擎都能换 |

## 设计哲学

### 从"叠加机制"到"插件组合"

dsh 的教学主线是**组合**：从一个空的 Cordis context 开始，每课挂载一类插件，最终组合出一棵完整的插件树。连 agent loop 本身都是注册的一个插件——它可以被整体替换。

### 三条核心不变式

1. **一切皆插件** — 没有特权内核。模型适配器、工具注册表、会话日志、agent loop 本身，全部是可替换的 Cordis 插件。注册是 effect，卸载即回滚。
2. **Model-visible ⟺ Logged** — 凡是进模型的必须能从 session log 重建。这不是约定，是运行时断言。
3. **Capability Seam 三件套** — 每个可替换能力 = Service Definition（声明接口）+ Service Provider（实现）+ Consumer（使用）。换一个 provider 就换整个产品行为。

## 学习路径

```
Cordis 基础 → 插件模型 → 分层组合 → 数据面
→ 核心 loop → 能力抽象 → 工具/LLM/执行世界
→ 高级机制（压缩/子agent/preset/hooks/自修改）
→ 多形态 → 全景
```

## 快速开始

```sh
# 安装依赖
npm install

# 运行单课
npx tsx s01_cordis_primer/code.ts

# 或用 npm script
npm run s01
```

每课 `code.ts` 可独立运行，无需 API key（使用 mock LLM adapter）。

## 17 课总览

| 课 | 主题 | Motto |
|---|---|---|
| [s01](/lessons/s01) | Cordis Primer | "五个概念，一切的基础" |
| [s02](/lessons/s02) | Plugin Model | "注册即 effect，卸载即回滚" |
| [s03](/lessons/s03) | Profile & Bundle | "从空根开始，分层叠出整棵树" |
| [s04](/lessons/s04) | Session Log | "模型可见 ⟺ 已记录" |
| [s05](/lessons/s05) | Agent Loop | "连 loop 都是插件，可整体替换" |
| [s06](/lessons/s06) | Capability Seam | "三件套：声明、实现、使用" |
| [s07](/lessons/s07) | Tool Pipeline | "五段管道，插件只挂其中一段" |
| [s08](/lessons/s08) | System Prompt | "运行时组装，按需拼接" |
| [s09](/lessons/s09) | LLM Adapter | "一个 seam，换 provider 换整个产品" |
| [s10](/lessons/s10) | Execution World | "fs + subprocess + sandbox 联动迁移" |
| [s11](/lessons/s11) | Compaction | "压缩不改日志，只改投影" |
| [s12](/lessons/s12) | Subagent | "子 agent 是另一个 provider" |
| [s13](/lessons/s13) | Preset Composition | "每会话能力组合" |
| [s14](/lessons/s14) | Hooks & Events | "事件是扩展点，不改 loop" |
| [s15](/lessons/s15) | Self-Modification | "agent 改自己的运行时" |
| [s16](/lessons/s16) | Multi-Runtime | "一棵树，多种形态" |
| [s17](/lessons/s17) | Comprehensive | "所有插件，一棵树" |

## claude-code 与 dsh 的技术对照

| 维度 | claude-code | dsh |
|---|---|---|
| loop 地位 | 不可变内核 | 可替换插件 |
| 扩展方式 | 在 loop 上加代码 | 挂载新插件，不改 loop |
| 数据面 | 隐式 | session log 单一事实源 |
| 能力抽象 | 直接实现 | Capability seam 三件套 |

## License

MIT
