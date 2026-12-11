# Sth 系统架构与数据流

2026-12-09，按 `501bece` 加当时未提交的实现核对（已于 2026-12-11 随 `main` 的 `c41ffbb` 提交）。之后合入的可读导出、浏览器会话和作品清单尚未补进本图。图中的边表示实际调用或数据依赖。功能范围见[需求基线](REQUIREMENTS.md)，页面步骤见[作者手册](USER_GUIDE.md)。

## 一份作品从哪里读写

```mermaid
flowchart TD
  Author["作者"] --> Vault["Vue 网页入口 App.vue"]
  Vault --> V["资产馆 / · 按作品浏览和审阅"]
  Vault --> W["分步审阅台 · 世界、角色、故事、拍板、导出"]
  Vault --> L["独立读写页 · 日记、稿件、参考资料"]
  V --> Web["网页调用 /api/web/invoke"]
  W --> Web
  L --> Web
  Agent["外部助手"] --> Adapter["Hermes 插件 / MCP 适配器"]
  Adapter --> Personal["个人连接 /api/v1/personal-operations/invoke"]
  Web --> Server["server.ts · 校验入口和身份"]
  Personal --> Server
  Server --> Ops["Operations.invoke · 校验参数、回执、事务"]
  Registry["workspace.ts · 装配各域操作"] --> Ops
  Ops --> Domain["业务域 · 作品、资料、故事、任务等"]
  Ops --> Trail["写入钩子 · 来源事件与审阅状态"]
  Ops --> Receipt["按调用身份和 stepId 记录回执"]
  Domain --> DB[("同一工作区的 SQLite")]
  Trail --> DB
  Receipt --> DB
  DB --> Worker["后台进程领取生成、媒体或检索任务"]
  Worker --> Provider["已配置的外部供应商"]
  Worker --> DB
  DB --> Export["export-pack.ts · 读取快照并检查"]
  Export --> Files["故事包目录 · 清单、内容及素材"]
```

网页和助手共享业务对象，但各自拥有调用身份和回执空间。资产馆是这些对象的一种视图。切换到分步审阅台时仍在编辑同一部作品。网页导出检查经共享操作执行，真正写出目录的是命令行工具。对应入口见 [Vue 路由](../frontend/App.vue)、[HTTP 服务](../src/server.ts)、[操作注册](../src/workspace.ts)和[导出程序](../scripts/export-pack.ts)。

## 一次跨客户端改稿究竟发生了什么

```mermaid
sequenceDiagram
  participant A as 配对助手
  participant S as 共享后端
  participant D as 工作区数据库
  participant U as 作者网页
  A->>S: character.read 读取阿舟，得到修订 N
  A->>S: character.revise，带 N 和本次 stepId
  S->>D: 同一事务保存新版、来源事件和回执
  D-->>S: 提交成功
  S-->>A: 返回人物 ID 与新修订
  U->>S: provenance.activity.list 读取待过目内容
  S-->>U: 阿舟、来源及审阅状态
  U->>S: 读取人物，修改后基于最新修订保存
  A->>S: character.read 再次读取同一 ID
  S-->>A: 作者修订后的内容
```

- **没有收到响应**和**明确被拒绝**要走两条恢复路径。写入结果未知时，以原身份、原操作和原 stepId 查回执。有回执就用已提交结果；确定没有回执后才按原请求重试。同一身份复用 stepId 却换了参数会被拒绝。[执行器](../src/core/operations.ts) · [网页调用与恢复](../frontend/api/invoke.ts)
- 另一个客户端已保存时，基于旧修订的修改会发生冲突。调用方要读回最新版，与自己的输入比较后再决定。生成新 stepId 不能解决版本冲突。[角色操作](../src/library/index.ts) · [写作状态](../frontend/writing/store.ts)
- 资料库内容更新后，另一端通过重新读取获得结果。来源标记回答“哪个入口提交过”，审阅标记回答“作者处理到哪一步”。[来源记录器](../src/provenance/recorder.ts) · [资产馆数据读取](../frontend/vault/store.ts)

## 改一项行为，应从哪里入手

| 作者关心的行为 | 管理规则和持久数据的模块 | 直接观察结果的地方 |
| --- | --- | --- |
| 保存作品、角色与日记，保留修订 | [library](../src/library/index.ts)；地点、物件与关系由 [entities](../src/entities/index.ts) 管理 | 资产馆人物、地点与设定，或独立日记页 |
| 一张参考图用于多个角色 | [assets](../src/assets/index.ts) 保存按内容识别的素材及原始字节；各业务对象保存引用 | 视觉画廊、人物详情。公共素材池与作品内引用的范围不同 |
| 原文资料后来修改，旧稿仍有依据 | [sources](../src/sources/index.ts) 保存资料、版本和摘录引用 | 参考资料历史、稿件关联依据 |
| 多稿比较、采用或开 IF | [story](../src/story/index.ts) 管章、场景、候选及采用，[branches](../src/story/branches.ts) 管分支 | 分步审阅台的章节与故事、读写页 |
| 拍板、回答问题、设置世界事实 | [决定与问题](../src/story/decision-operations.ts)和[事实](../src/story/facts.ts)各自记录状态 | 拍板与事实；按确认版本追溯依据 |
| 搜索与待我过目 | [provenance](../src/provenance/operations.ts) 汇集来源、活动和状态；[搜索](../src/provenance/search.ts)查询业务资源 | 首页搜索、筛选、修改足迹和讨论备注 |
| 委托生成文字、出图或研究资料 | [文字生成](../src/generation/worker.ts)、[媒体任务](../src/jobs/worker.ts)、[外部研究](../src/sources/external-worker.ts)分别处理后台执行 | 任务进度和结果；提交成功后还要看最终状态 |
| 检查作品并交付文件 | [故事包构建](../src/export/pack-builder.ts)处理快照和诊断，CLI 负责写文件与离线校验 | 网页检查报告、本机导出目录 |

查某个动作的准确输入时，运行 `node scripts/contract.ts character.revise`。确认某条产品规则时，优先查[编号与验收条件](REQUIREMENTS_REFERENCE.md)。改动跨越任一客户端入口、业务域或数据归属时，同步更新对应图线和本表。
