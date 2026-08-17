# Learn DeepSeek Harness — 插件化 Agent 平台架构学习

> 用插件组合出一整个可替换的 agent 平台。连 agent loop 本身都是可替换的插件。

## 项目定位

`learn-deepseek-harness` 是一个 0→1 的插件化 agent 平台架构学习项目。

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

## 17 课总览

每课挂载一类插件，每课有一个 motto。

| 课 | 主题 | Motto |
|---|---|---|
| [s01](s01_cordis_primer/) | Cordis Primer | "五个概念，一切的基础" |
| [s02](s02_plugin_model/) | Plugin Model | "注册即 effect，卸载即回滚" |
| [s03](s03_profile_bundle/) | Profile & Bundle | "从空根开始，分层叠出整棵树" |
| [s04](s04_session_log/) | Session Log | "模型可见 ⟺ 已记录" |
| [s05](s05_agent_loop/) | Agent Loop | "连 loop 都是插件，可整体替换" |
| [s06](s06_capability_seam/) | Capability Seam | "三件套：声明、实现、使用" |
| [s07](s07_tool_pipeline/) | Tool Pipeline | "五段管道，插件只挂其中一段" |
| [s08](s08_system_prompt/) | System Prompt | "运行时组装，按需拼接" |
| [s09](s09_llm_adapter/) | LLM Adapter | "一个 seam，换 provider 换整个产品" |
| [s10](s10_execution_world/) | Execution World | "fs + subprocess + sandbox 联动迁移" |
| [s11](s11_compaction/) | Compaction | "压缩不改日志，只改投影" |
| [s12](s12_subagent/) | Subagent | "子 agent 是另一个 provider" |
| [s13](s13_preset_composition/) | Preset Composition | "每会话能力组合" |
| [s14](s14_hooks_events/) | Hooks & Events | "事件是扩展点，不改 loop" |
| [s15](s15_self_modification/) | Self-Modification | "agent 改自己的运行时" |
| [s16](s16_multi_runtime/) | Multi-Runtime | "一棵树，多种形态" |
| [s17](s17_comprehensive/) | Comprehensive | "所有插件，一棵树" |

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

## 项目结构

```
learn-deepseek-harness/
  shared/cordis.ts          # 精简 Cordis 运行时（教学版）
  s01_cordis_primer/
    README.md               # 中文叙事文档
    code.ts                 # 可独立运行的 TypeScript 示例
  s02_plugin_model/
    ...
  ...
  s17_comprehensive/
    ...
  package.json
  tsconfig.json
```

## claude-code 与 dsh 的技术对照

| 维度 | claude-code | dsh |
|---|---|---|
| loop 地位 | 不可变内核 | 可替换插件 |
| 扩展方式 | 在 loop 上加代码 | 挂载新插件，不改 loop |
| 数据面 | 隐式 | session log 单一事实源 |
| 能力抽象 | 直接实现 | Capability seam 三件套 |

## License

MIT
