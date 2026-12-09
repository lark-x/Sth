# Sth 接口详细参考

第一次调用接口，从 [接口文档：保存并修改一条资料](API.md) 开始。本文用于查认证、全部 HTTP 路径、复杂业务示例、错误码和重试规则；完整字段另见 [业务操作字段参考](api/OPERATIONS.md)。

本文用于理解和调用当前 Sth 后端，也可作为接口自动化测试的输入。业务需求和验收标准见 [需求文档](REQUIREMENTS.md)。

| 基线项 | 内容 |
| --- | --- |
| 整理日期 | 2026-12-08 |
| 源码基线 | `feat/story-pack-canon`，HEAD `501bece4fca6620ed0be218e2793b559b8d0c637`，包含整理时已有未提交代码 |
| 本机默认地址 | `http://127.0.0.1:9321`，实际以服务启动输出与环境配置为准 |
| HTTP 入口 | [src/server.ts](../src/server.ts) |
| 业务注册表 | [src/workspace.ts](../src/workspace.ts) |
| 当前操作数量 | 136 个，75 个 read、61 个 write |
| 完整字段参考 | [业务操作参考](api/OPERATIONS.md) |
| 可程序校验的完整契约 | [operations.json](api/operations.json)，含每个操作的 inputSchema 和 outputSchema |

本文描述源码契约，不表示真实服务、供应商或其他设备在本轮已经验收。示例中的 `<projectId>` 等值须替换为前一步实际返回的 ID；数字修订只在示例的新建数据链上成立。练习写请求应使用 [隔离测试实例](TESTING_GUIDE.md#准备隔离环境)。

## 1 先理解调用方式

Sth 采用“统一 HTTP 入口 + operationId”的调用方式。创建角色通常不是 `POST /api/characters`，而是向 `/api/web/invoke` 提交 `operationId: "character.create"`。网页、Hermes 和 MCP 使用相同的业务操作与数据结构，认证及回执命名空间不同。

```mermaid
sequenceDiagram
  participant C as 网页或已配对助手
  participant H as HTTP 入口
  participant O as Operations
  participant D as SQLite
  C->>H: invoke(operationId, stepId, input)
  H->>O: 认证后的 namespace 与请求
  O->>D: 查原回执并开始事务
  alt 原步骤已经成功且输入一致
    D-->>O: 原结果
    O-->>C: replayed=true
  else 新步骤
    O->>O: 输入及业务规则校验
    O->>D: 执行业务及保存回执，写操作记录来源
    O-->>C: replayed=false 和 result
  end
```

普通 read 操作若不传 `transient: true`，也会保存并重放读取结果。`effect: read` 表示不修改业务对象，不代表通用调用一定没有回执写入。新的网页读取和轮询推荐带 transient 并使用新 stepId。

## 2 地址认证与请求限制

### 2.1 认证矩阵

| 入口 | 认证方式 | 说明 |
| --- | --- | --- |
| 本机网页 `/api/web/*` | 未配置远程 origin 时不要求登录 | 仍校验 Host，以及存在时的 Origin |
| 启用远程后的网页与静态页面 | HTTP Basic，用户名 `sth`，密码为服务配置 | 即使通过回环地址访问也要求所有者认证 |
| `/api/v1/personal-operations/claim` | 一次性连接码 | 不要求 Bearer；成功后返回连接 token |
| 其余 `/api/v1/personal-operations/*` | `Authorization: Bearer <token>` | token 属于单独连接；撤销后失效 |
| `/api/health` | 无 Basic／Bearer | 仍经过 Host／Origin 检查 |
| `/api/web/assets/{id}/content` 等原件 | 网页所有者认证 | 助手 Bearer 不能代替远程网页 Basic 认证获取原件 |

远程入口可配置为 HTTPS `STH_PUBLIC_ORIGIN`，或 HTTP 私有 IP `STH_LAN_ORIGIN`，均需非空 `STH_WEB_PASSWORD`。局域网入口只接受 RFC1918 IPv4 或 IPv6 ULA 字面地址，且端口必须与 STH_PORT 一致。没有通配 CORS 入口。

有关监听、Docker 和适配器设置见 [局域网接入](LAN_ACCESS.md)。不要把配置文件里存在一个地址当作已经从其他电脑验证可达。

### 2.2 通用限制

| 项目 | 规则 |
| --- | --- |
| POST 请求体 | JSON 对象，`Content-Type: application/json`，允许 charset 参数；不接受数组根对象或表单代替 |
| 通常请求大小 | 最大 1 MiB |
| `asset.import` | 允许 8 MiB 解码后原件的 canonical base64，加 JSON 封装余量；不是 multipart 上传 |
| `operationId` | 长度不超过 100，按已发现的操作 ID 使用 |
| `stepId` | 1–512 字符，不含空白、控制字符或无效代理码；建议 UUID |
| 未声明字段 | 严格业务对象通常 `additionalProperties: false`，多传字段会被拒绝 |
| 服务超时 | 当前 HTTP requestTimeout 为 30 秒，headersTimeout 为 15 秒；不代表所有业务在该时限内完成 |
| 缓存 | 服务设置 `Cache-Control: no-store`；资产摘要可用于完整性核对 |

`input` 即使没有参数也必须出现，写成 `{}`。`null`、省略、空数组、空字符串的意义不同，不能统一替换。

## 3 HTTP 路由完整清单

### 3.1 网页与健康接口

下表的返回值为 HTTP 响应根对象。只有 invoke 和 receipt 返回统一操作封装。

| 方法 | 路径 | 输入 | 成功输出 |
| --- | --- | --- | --- |
| GET | `/api/health` | 无 | `{name:"Sth", status:"ok", schemaVersion:4}`；schemaVersion 是数据库格式标识 |
| GET | `/api/web/catalog` | query：view、prefix、operationId | `{operations:[...], resourcePaths:[...]}` |
| POST | `/api/web/invoke` | operationId、stepId、input、可选 transient | `{operationId, stepId, replayed, result}` |
| POST | `/api/web/receipt` | operationId、stepId | 原成功结果封装，replayed 为 true |
| GET | `/api/web/connections` | 无 | `{items:[{connectionId,clientName,createdAt,revokedAt}]}` |
| POST | `/api/web/connections/code` | `{}` | `{code, expiresAt}` |
| POST | `/api/web/connections/{connectionId}/revoke` | `{}` | `{connectionId, revoked:true}` |
| GET | `/api/web/providers/media` | 无 | `{status, message, provider?}` |
| GET / HEAD | `/api/web/assets/{assetId}/content` | 可选 Range 请求头 | 原件字节／响应头，200 或 206 |
| GET / HEAD | `/api/web/media/{mediaId}/content` | 无 | 生成图片原件／响应头，200；当前不实现 Range 分段 |
| GET | `/api/web/exports/project/{projectId}` | preset、format、includeMissingList、expected | Markdown 或 HTML 作品附件 |
| GET | `/api/web/exports/document/{kind}/{id}` | revision、format、expected | Markdown 或 HTML 单篇附件 |

媒体供应商 status 为 `unconfigured`、`invalid_config`、`unreachable` 或 `ready`；ready 只表示探测时可达，不表示某一项出图任务已成功。
可读导出使用网页所有者认证。预检操作、参数和 409 指纹冲突见[可读导出](READABLE_EXPORT.md)。

### 3.2 助手接口

统一前缀是 `/api/v1/personal-operations`，以下全部使用 POST。

| 后缀 | 请求体 | 成功输出 |
| --- | --- | --- |
| `/claim` | `{code, clientName}` | `{connectionId, token}` |
| `/catalog` | `{}` 或 `{view,prefix,operationId}` 的合法子集 | 与网页目录相同的 operations 与 resourcePaths |
| `/invoke` | 与网页 invoke 相同 | 与网页 invoke 相同 |
| `/receipt` | `{operationId,stepId}` | 当前连接命名空间中的原回执 |
| `/providers/media` | `{}` | 与网页供应商状态相同 |

claim 仅接受 code 和 clientName 两个字段。连接码为 22 字符的 base64url，10 分钟内有效，领取一次即失效；新生成的码替换旧码。clientName 非空，最长 120 字符，不含控制字符。成功 token 为 43 字符 base64url；保存 token 后不需要每次重新配对。连接列表不返回 token 明文。

网页所有者 namespace 为 `web:owner`；助手由认证结果得到 `connection:<connectionId>`。请求不能自行指定 namespace。两个入口读写同一业务对象，但它们的回执不互通。

## 4 发现契约

先读索引，再读取需要的操作字段。在线读取：

```text
GET /api/web/catalog?view=index
GET /api/web/catalog?operationId=character.create
GET /api/web/catalog?prefix=story.fact
```

助手对应提交：

```json
{"view":"index","prefix":"character"}
```

| 参数 | 含义 |
| --- | --- |
| view=index | 每项只有 id、effect、description |
| view=full 或省略 | 每项含 inputSchema、outputSchema，以及可选 interaction |
| prefix | 点分领域前缀；例如 story.fact 命中该领域 |
| operationId | 精确匹配一个操作；与 prefix 互斥 |

找不到精确操作返回 404；无匹配前缀可返回空集合。resourcePaths 是资源链接路径提示，不是 REST CRUD 路由清单。

本机可离线获得同一注册契约，不启动服务器，不读取作者数据库：

```powershell
node scripts/contract.ts
node scripts/contract.ts character.create
node scripts/contract.ts story.fact
node scripts/contract.ts --full
```

离线完整输出额外含 `schemaVersion`；在线目录没有这个顶层字段。若文档与后续实现有差异，先重新导出当前契约，并查运行时业务校验。

## 5 请求响应回执与并发

### 5.1 请求和响应封装

```json
{
  "operationId": "project.create",
  "stepId": "learn-project-create-01",
  "input": {"title": "北港故事测试作品"}
}
```

成功响应格式示意；其中 result 随操作变化：

```json
{
  "operationId": "project.create",
  "stepId": "learn-project-create-01",
  "replayed": false,
  "result": {"projectId": "示例ID", "title": "北港故事测试作品"}
}
```

新创建通常也返回 HTTP 200，不能将 REST 风格的 201 作为统一预期。不要将响应根对象直接当作业务对象；ID 常在 `result.projectId`、`result.noteId` 等字段内。

OperationError 的响应示例：

```json
{
  "error": "source_revision_conflict",
  "code": "source_revision_conflict",
  "message": "错误说明，以实际返回为准"
}
```

未捕获异常的 500 为 `{error:"internal_error",message:"服务暂时无法处理请求。"}`，不保证有 code。当前通用错误封装没有 requestId 字段。客户端可读取 `code ?? error`。

### 5.2 三种标识不要混淆

| 字段 | 表示什么 | 使用方法 |
| --- | --- | --- |
| 业务 ID | 哪个角色、稿件、资料或任务 | 从上一步结果取值；后续修订保留同一对象 ID |
| expectedRevision | 本次修改基于哪个版本 | 用编辑时读到的当前修订，不能遇到冲突后盲目替成新修订重发 |
| stepId | 同一认证入口内的哪一次调用 | 新动作新 ID；结果不确定的同一次调用保留原 ID 和完整原输入 |

回执主键实际上是 namespace + stepId，operationId 和输入摘要一起核对。因此不能在同一入口用同一 stepId 调另一个操作。

### 5.3 重放规则

| 情况 | 结果 |
| --- | --- |
| 同入口、同 stepId、同 operationId、同输入 | 返回原结果，replayed=true，不再次执行业务 |
| 同入口、同 stepId，换操作或换输入 | 409 `operation_step_conflict` |
| 新 stepId，但 expectedRevision 已落后 | 对应业务的修订冲突 409 |
| 同一业务对象从另一个连接读取 | 可读最新数据；使用新读取步骤 |
| 换连接查询旧入口的回执 | 找不到该入口的原回执；不会跨入口查询 |
| read 带 transient=true 且使用新 stepId | 读取新快照，不保存此次读取回执 |
| write 误带 transient=true | 仍按持久写入处理，不会绕过回执 |

输入摘要忽略 JSON 对象键顺序，但保留数组顺序。若 transient 读取复用了已有持久步骤，仍可能命中原回执，因此“新读取用新 stepId”仍必须遵守。

网络异常时按以下顺序处理：

1. 保存原操作、步骤和输入，不立刻假定写入失败。
2. 向**原入口**的 receipt 查询原步骤。
3. 已有回执时采用原结果，并按资源 ID 读回业务数据。
4. 404 仅表示查询时没有可见回执；可继续等待核对，或按相同 stepId、相同输入重送。
5. 确认业务冲突时保留本地内容，读最新版本并让作者决定如何合并。

查询回执：

```json
{"operationId":"project.create","stepId":"learn-project-create-01"}
```

### 5.4 版本分页与范围

- 作品扩展设定首次保存和事实首次创建使用 expectedRevision=0；多数已存在对象从 1 起。不可将“所有版本从 1 起”写成通用断言。
- 多数列表使用 limit/offset，常见默认 20、最大 50；来源活动最大 100。每个字段上限以具体契约为准。
- 普通 items 列表不一定有 total/hasMore；`tasks.list` 可返回 nextOffset，作者上下文的多个集合各自有分页信息。
- `workspace.search` 只有 limit，没有 offset；返回 total 可能大于 items.length。
- `source` 摘录范围及相关输出范围使用 UTF-16 code unit 的零基半开区间 `[start,end)`。Python 字符索引与含 emoji 的 UTF-16 偏移不一定相同。
- 修改对象时，省略字段的语义不统一。例如 `source.revise` 的可选正文省略表示沿用；`story.fact.set` 以完整内容替换，可选内容字段省略会清空。先阅读具体操作说明。

## 6 业务领域导航

全部操作及顶层输入／输出字段见 [完整操作参考](api/OPERATIONS.md)。下表给出从当前产品流程进入接口的顺序。

| 业务域 | 操作族 | 常见调用顺序与关键行为 |
| --- | --- | --- |
| Vault 与来源 | workspace.search、provenance.* | 搜索 → 领域 read → 活动列表 → review.set；审阅不替代拍板 |
| 作品与画风 | project.* | create → profile.read → profile.revise；继承解析有单独开关 |
| 角色 | character.* | create/read → revise；adopt-entries 将有依据的内容加入条目 |
| 实体 | entity.*、entity.relation.* | create/read → revise；关系增删保护起点实体修订 |
| 原件 | asset.* | import → 将 assetId 放入条目 → content 链接读取 |
| 写作 | chapter.*、scene.*、draft.* | 建章 → 建幕 → 候选 → 比稿 → 采用精确修订 |
| 日记与资料 | diary.*、source.*、judgment.* | 创建原文 → 固定引用 → 保存日记或判断 → 反查 |
| 研究 | external.* | providers → search/read → get 轮询 → archive；也可显式 import |
| 叙事 | event.*、narrative.*、branch.* | 保存事件和顺序 → 保存视角讲述 → 分支与检查点 |
| 拍板与事实 | decision.*、question.*、story.context、story.fact.* | 提案 → 明确确认 → 解决问题或设定事实；上下文可固定分页 |
| 文字生成 | templates.*、writing.requirements.*、generation.plans.*、generations.*、generation.batches.* | prepare/save 或 prepare/start/get/result；批次只重试确认失败 |
| 媒体任务 | composition.*、jobs.*、media.* | 保存构图 → 作者选择 → 入队 → 轮询 → 媒体读取 |
| 汇总 | manuscript.recent、tasks.list | 返回已落库最近修改或后台任务；纯读取不改变最近写作顺序 |
| 导出 | export.pack.snapshot | 读取固定格式快照和诊断；CLI 另行写文件 |

## 7 核心请求示例

以下请求体均用于 invoke，示例链按顺序创建全新测试数据。重做一套练习时换新的 stepId；不要对已有数据照抄 expectedRevision。

### 7.1 世界画风与角色

先用 5.1 的 `project.create` 获得 `<projectId>`，然后保存初始设定：

```json
{
  "operationId": "project.profile.revise",
  "stepId": "learn-world-save-01",
  "input": {
    "projectId": "<projectId>",
    "expectedRevision": 0,
    "kind": "world",
    "summary": "以北港渡船为中心的故事世界。",
    "styleBible": {"aesthetic": "克制的手绘感", "paletteKeywords": ["灰蓝", "暖黄"]}
  }
}
```

结果包含当前 revision 和保存字段。通过 `project.profile.read` 的 `resolveInheritance:true` 获取 `parentChain`、`resolvedStyleBible`、`styleBibleSources`；历史读取不会自动固定祖先历史。

角色条目示例：

```json
{
  "operationId": "character.create",
  "stepId": "learn-character-create-01",
  "input": {
    "projectId": "<projectId>",
    "name": "阿舟",
    "description": "在北港等船的人。",
    "entries": [
      {"label": "外观", "role": "appearance_spec", "exportPolicy": "include", "blocks": [{"type": "text", "text": "深色外套，随身带一本旧笔记。"}]}
    ]
  }
}
```

返回 `characterId`、`revision`、`entries[].entryId` 和 href。修改条目时保留 entryId。name 可省略或为空，显示名与作者输入名由 name/authorName 区分。description 与兼容字段 persona 同时提供时必须一致。

图像或音频条目块用 `{type:"image"或"audio",assetId}`；引用块用 `{type:"reference",kind,id,revision,excerpt?,range?}`。具体可引用类型见角色和实体各自契约，不能默认两者完全相同。

### 7.2 资料修订与冲突

```json
{
  "operationId": "source.create",
  "stepId": "learn-source-create-01",
  "input": {"kind": "setting", "title": "北港渡船", "body": "末班十点。", "projectIds": ["<projectId>"]}
}
```

用结果 `<sourceId>` 和 revision=1 修改：

```json
{
  "operationId": "source.revise",
  "stepId": "learn-source-revise-01",
  "input": {"sourceId": "<sourceId>", "expectedRevision": 1, "body": "末班九点。"}
}
```

这次修改在新建链上得到 revision=2。原封不动重放上面的请求应得到 replayed=true 和同一结果。换一个 stepId 后仍用 expectedRevision=1 写另一份正文，应返回 409 `source_revision_conflict`。

```json
{
  "operationId": "source.read",
  "stepId": "learn-source-read-current-01",
  "transient": true,
  "input": {"sourceId": "<sourceId>"}
}
```

当前读回应为“末班九点。”；另用新 stepId 和 `revision:1` 读回“末班十点。”。拒绝错误写入后必须读回确认正文和修订没有被改变。

### 7.3 Vault 搜索与审阅

```json
{
  "operationId": "workspace.search",
  "stepId": "learn-vault-search-01",
  "transient": true,
  "input": {"projectId": "<projectId>", "query": "阿舟", "kinds": ["character"], "limit": 20}
}
```

结果为 `{items,total}`。每项含 resourceKind、resourceId、title、summary、excerpt、href、provenance，以及可选 revision、thumbnailAssetId、updatedAt、meta。来源为空时 provenance 为 null，不能自动视为人类创作。

还可传 `actorKind: human/harness/co_authored`，或 `reviewStatus: unseen_ai/human_draft/discuss/reviewed`。human 与 harness 按参与过修改的标记过滤，co_authored 需要两者都有；并非只看最后一次编辑者。

```json
{
  "operationId": "provenance.review.set",
  "stepId": "learn-character-review-01",
  "input": {"projectId": "<projectId>", "resourceKind": "character", "resourceId": "<characterId>", "status": "discuss", "note": "请补充他的声音参考。"}
}
```

返回资源来源状态，包括 reviewStatus、reviewNote 和更新者。该操作没有 expectedRevision 参数；不要为它虚构一个字段。网页对同资源审阅操作串行处理，服务端记录按实际写入顺序更新。

读取活动使用 `provenance.activity.list`；states 与 events 各自应用 limit/offset，counts 按作品／工作区范围统计，位于其他过滤条件之前。没有 projectId 的公共资产也能出现在作品收件范围中。review.set 省略 note 会清掉旧备注。

### 7.4 建章候选与采用

```json
{
  "operationId": "chapter.create",
  "stepId": "learn-chapter-create-01",
  "input": {"projectId": "<projectId>", "title": "第一章"}
}
```

```json
{
  "operationId": "chapter.scene.create",
  "stepId": "learn-scene-create-01",
  "input": {"chapterId": "<chapterId>", "title": "末班渡船"}
}
```

后一个操作原子创建并追加场景，不需要客户端先单独 scene.create 再拼排序。独立场景可使用 scene.create。

```json
{
  "operationId": "draft.create",
  "stepId": "learn-draft-create-01",
  "input": {"sceneId": "<sceneId>", "sceneRevision": 1, "title": "候选一", "body": "汽笛响起，阿舟合上了笔记。"}
}
```

```json
{
  "operationId": "scene.adopt",
  "stepId": "learn-scene-adopt-01",
  "input": {"sceneId": "<sceneId>", "expectedRevision": 1, "draftId": "<draftId>", "draftRevision": 1}
}
```

`expectedRevision` 保护场景版本，`draftRevision` 指定候选版本；两者不可互换。新建链上采用会产生场景修订 2。随后 draft.revise 只改变候选稿，不改变场景已采用的正文。实际编辑中始终从读取结果取修订号。

### 7.5 决定确认与世界事实

```json
{
  "operationId": "decision.propose",
  "stepId": "learn-decision-propose-01",
  "input": {"projectId": "<projectId>", "title": "末班时间", "body": "北港末班船固定九点出发。"}
}
```

在作者明确确认之后才发送：

```json
{
  "operationId": "decision.confirm",
  "stepId": "learn-decision-confirm-01",
  "input": {"decisionId": "<decisionId>", "expectedRevision": 1, "proposalRevision": 1, "authorConfirmed": true, "confirmedBy": "测试作者"}
}
```

返回新的 confirmed 版本，示例链上 revision=2。expectedRevision 是当前决定版本，proposalRevision 是被确认的提案版本；不要求它们在一般情况下总相等。confirmedBy 是调用方声明，不构成独立身份认证。

将结构化事实与确认依据关联：

```json
{
  "operationId": "story.fact.set",
  "stepId": "learn-fact-create-01",
  "input": {
    "projectId": "<projectId>", "key": "ferry.last_hour", "expectedRevision": 0,
    "scope": "world", "valueType": "integer", "value": 21,
    "basis": {"decision": {"decisionId": "<decisionId>", "revision": 2}}
  }
}
```

关键字段约束：

| 字段 | 规则 |
| --- | --- |
| key | 正则 `^[a-z][a-z0-9_.-]{0,63}$`，在作品／分支事实空间中定位键 |
| scope | world、character、entity、branch；后几种需要对应目标或分支 |
| valueType/value | boolean 对布尔，integer 对安全整数，string 对字符串；运行时检查二者一致 |
| expectedRevision | 0 表示创建；其他值表示修订或恢复已删除事实 |
| branchId | 省略或 null 表示主线，实际分支用其 ID |
| basis | 可固定同作用域已确认决定及资料引用 |

删除使用 story.fact.delete，写入 deleted 墓碑；list 默认隐藏 deleted。分支 includeBaseline 合并时，分支墓碑先覆盖主线再过滤。

### 7.6 导出检查

```json
{
  "operationId": "export.pack.snapshot",
  "stepId": "learn-pack-check-01",
  "transient": true,
  "input": {"projectId": "<projectId>", "includeParent": true, "includeBranches": true, "includeUnadoptedScenes": false, "includeWipEntries": false, "requireSlugs": false}
}
```

返回的业务对象包括 schemaVersion=`sth-story-pack/1`、world、entities、characters、story、assets、contentSha256、counts、validation。entities 是含 items 和 relations 的对象，不能误写成数组。

| 选项 | 默认值 | 语义 |
| --- | --- | --- |
| includeParent | true | 包含父作品相关基线 |
| includeBranches | true | 包含该作品分支数据 |
| includeUnadoptedScenes | false | 对没有采用稿的场景，显式加入未采用候选正文；章内场景元数据仍会导出 |
| includeWipEntries | false | true 时包含全部条目；false 时排除 exportPolicy=exclude，以及没有显式 include 的 wip 条目 |
| requireSlugs | false | 要求目标作品和纳入实体具备 slug，缺失形成错误 |

场景已有采用稿时导出精确采用版本；includeUnadoptedScenes 不是“对所有场景导出所有历史候选”。完整结构见契约。

validation.errors 和 validation.warnings 都是 `{code,message,resourceKind?,resourceId?}` 数组。常见项包括 missing_style_bible、scene_missing_adopted_draft、unresolved_open_questions，以及开启 requireSlugs 后的 missing_project_slug/missing_entity_slug。调用成功不代表 errors 为空。

实际导出由本机命令完成，`<...>` 是需要替换的参数：

```powershell
npm run export:pack -- --project "<projectId>" --out "<新的输出目录>" --strict --deterministic
npm run export:pack -- --verify "<输出目录>"
```

指定数据库副本可加 `--db "<副本路径>"`。strict 遇 errors 时拒绝导出；warnings 本身不触发该拒绝。deterministic 省略随时间变化的 exportedAt。该接口和命令不提供浏览器 ZIP 下载或通用导入。

## 8 异步任务如何调用和判断

### 8.1 文字生成

当前会话：`templates.get` → `generations.prepare` → 当前会话产出结构化内容 → `generations.save` → 读结果。

显式委托：`generations.prepare` → 选择已保存的命名方案 → `generations.start` → `generations.get` 轮询 → 用 resultId 调 `generations.result.get`。

| 操作 | 关键输入 | 判断要点 |
| --- | --- | --- |
| generations.prepare | title、brief、templateId，及可选引用、模板修订、story、authorContext | 固定上下文；并不执行真实模型生成 |
| generations.save | generationId、output，可选 reportedModel | output 按固定模板校验；一个准备记录只有一个不可变结果 |
| generations.start | generationId、planId，可选 planRevision | 为点名方案创建独立委托记录；轮询使用返回的委托 ID |
| generations.get | generationId | 查看状态、上下文、错误及结果链接；每次新 stepId |
| generations.prompt / prompt.page | generationId，分页时附 section/cursor | 保存的提示词及组成证据；分页片段按顺序原样拼接再解析 JSON |

状态包括 prepared、queued、running、succeeded、failed、uncertain、canceled，具体模式只经过其中一部分。uncertain 表示是否被上游处理尚不确定，不能自动作为 failed 重新提交。请求模型与供应商实际回报模型是不同字段。

批次通过 `generation.batches.create`、`.get`、`.cancel`、`.retry-confirmed-failures` 管理；只有确认失败项可重试。构造复杂 references、story、authorContext 时必须查完整嵌套 schema；模板本身还决定 output 的业务结构。

### 8.2 出图与研究

出图：`composition.create` → 作者选择 → `composition.select` → `jobs.create` → `jobs.read` → `media.read`。

| 对象 | 状态或动作 | 规则 |
| --- | --- | --- |
| 媒体任务项 | queued、submitting、submitted、unknown、failed、succeeded、canceled | unknown 用 jobs.reconcile 请求上游只读核对；jobs.retry 针对确认失败 |
| 媒体取消 | jobs.cancel | 取消剩余排队项；已提交上游的调用仍可能产出结果 |
| 自主预算 | jobs.create 的 mode/maxImages | autonomous 需限定总提交预算，包括重试；manual 使用供应商默认参数 |
| 外部研究 | external.search/read → external.get → external.archive | search/read 是提交本地任务的 write 操作；状态 queued/running/succeeded/failed |
| 任务汇总 | tasks.list | 返回各类摘要；批次子任务收在父批次中；汇总状态也可能为 partial |

后台任务初次返回 HTTP 200 表示操作受理。测试要继续核对业务状态、具体项及产物，不应只断言 statusCode==200。

## 9 错误与处理方式

下表列的是已在实现中定义的常见错误，不是所有领域错误的穷举。消息文本可以改变，自动化应优先断言状态码、稳定 code 和数据副作用。

| HTTP | code 或场景 | 客户端处理／测试重点 |
| --- | --- | --- |
| 400 | invalid_json、operation_invalid_invocation | 检查 JSON 根对象和调用封装；不得产生业务记录 |
| 400 | operation_invalid_input | 检查缺字段、类型、额外属性和边界；错误包含首个校验位置 |
| 400 | catalog_invalid_query | prefix 与 operationId 不能同时出现 |
| 400 | invalid_claim | 连接码或名称格式不合法 |
| 400 | story_fact_value_type_mismatch | value 与 valueType 不一致；不能写入错误类型 |
| 400 | project_profile_parent_cycle、project_profile_depth_exceeded | 作品继承循环或超深；原设定不变 |
| 401 | owner_required | 网页 Basic 缺失或不正确 |
| 401 | invalid_connection | 未配对、错误 Bearer 或连接被撤销 |
| 403 | untrusted_host、cross_origin | Host 或 Origin 不在允许范围 |
| 403 | invalid_code | 连接码已用、过期或无效 |
| 404 | operation_not_found、missing_endpoint | 区分业务操作不存在与 HTTP 路由不存在 |
| 404 | operation_receipt_not_found | 此入口查询时无原回执；不是“肯定没执行”的证明 |
| 404 | asset_not_found、story_fact_not_found 等 | 资源不存在；某些领域对不存在的历史修订有专用 code |
| 405 | method | 个人操作入口不是 POST 等；其他不支持的 API 方法也可能走 404 路由，不统一假设为 405 |
| 409 | operation_step_conflict | 原 stepId 已被其他输入／操作占用；恢复原请求或为新动作生成新步骤 |
| 409 | source_revision_conflict、project_profile_revision_conflict、story_fact_revision_conflict 等 | 保留本地稿，读新版本；验证失败没有覆盖当前内容 |
| 409 | provenance_project_mismatch | 审阅对象与声明作品不匹配 |
| 409 | decision_proposal_required、question_confirmed_decision_required | 提案／确认状态不满足业务操作条件 |
| 413 | request_too_large | 超出请求限制 |
| 415 | json_required、asset_unsupported_type | 纠正 Content-Type 或文件格式／签名 |
| 416 | 原件 Range 非法 | 返回 Content-Range `bytes */长度`，该分支无通用 JSON 错误体 |
| 500 | operation_invalid_result、operation_receipt_not_saved、internal_error | 服务错误；不可把未知结果直接当作安全重试的新动作 |
| 503 | frontend_not_built | 页面构建缺失；不表示业务接口本身不存在 |

## 10 用于学习的请求辅助函数

下面的 PowerShell 7 函数保留 HTTP 状态和完整响应，适合先观察，再写 Pytest。它只允许指向你显式设置的测试实例；若测试实例启用了远程访问，需传入 Basic 或 Bearer 对应的 Authorization 值。

```powershell
$env:STH_TEST_ORIGIN = 'http://127.0.0.1:<隔离服务实际端口>'

function Invoke-SthLearning {
    param(
        [Parameter(Mandatory)][string]$OperationId,
        [hashtable]$InputData = @{},
        [string]$StepId = [guid]::NewGuid().ToString(),
        [switch]$Transient,
        [string]$Authorization,
        [string]$Route = '/api/web/invoke'
    )
    if (-not $env:STH_TEST_ORIGIN) { throw '请先设置隔离测试实例地址' }
    $payload = @{ operationId = $OperationId; stepId = $StepId; input = $InputData }
    if ($Transient) { $payload.transient = $true }
    $headers = @{}
    if ($Authorization) { $headers.Authorization = $Authorization }
    $result = Invoke-RestMethod -Method Post -Uri "$env:STH_TEST_ORIGIN$Route" `
        -Headers $headers -ContentType 'application/json; charset=utf-8' `
        -Body ($payload | ConvertTo-Json -Depth 40 -Compress) `
        -SkipHttpErrorCheck -StatusCodeVariable LearningStatus
    [pscustomobject]@{ Status = $LearningStatus; StepId = $StepId; Body = $result }
}

Invoke-SthLearning -OperationId 'project.list' -Transient
```

接口测试至少核对：HTTP 状态 → 业务结果和 ID → 数据读回 → 修订／数量等副作用 → 重放／失败后的状态。对无效写请求，只断言一个 400/409 还不够，需要证明原数据没被改变。

## 11 文档维护与验证

```powershell
node docs/api/generate.mjs
node docs/api/generate.mjs --check
```

生成器只调用离线 contract 脚本，更新 `docs/api/OPERATIONS.md` 与 `docs/api/operations.json`。输出是确定性的，不写入当前时间或机器路径；--check 比较当前注册契约与文档内容。它不访问作者数据库，不调用模型或供应商。

自动生成部分负责字段、类型、枚举、必填和约束；本文及需求文档负责业务意义、错误处理、流程与验收。修改 HTTP 路由、认证或运行时业务校验后，即使 schema 没变，也要核对这两份主文档。

2026-12-08 文档核对：16 个 invoke 示例通过当前输入 schema 校验，并在完成当前迁移的内存数据库、独立 HTTP 服务上依次调用成功；额外核对同步骤重放、旧修订 409、冲突后读回、搜索对象、审阅状态、采用与确认修订和故事包诊断。135 个操作均有字段参考；本地链接与 PowerShell 示例语法已检查。这是文档示例验证，不替代完整业务／浏览器回归、真实模型调用或设备网络验收。
