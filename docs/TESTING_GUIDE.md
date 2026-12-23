# Sth 测试攻略

先拿一份真的能打开的测试稿练手。把「十点。船没来。」改成「十一点。船还是没来。」，保存后刷新，再打开修订 1。你要看到当前稿是新原文、修订 1 是旧原文，两者指向同一份稿。以后测角色、资料、候选稿和任务，也问自己三个问题。刚才改了什么？哪条记录写进去了？下一次打开会读到什么？

本文适用于 当前 Vue 工作台。命令按 Windows PowerShell 7 和项目要求的 Node.js 24.15+ 编写。用自动化跑可重复的时序问题，用隔离网页做操作验收，用测试账号或真实设备补外部集成。运行记录见 [历史交付验收](ACCEPTANCE.md)。

想从基础学起，或练习 AI 链路和模型质量评测，可以从 [Sth 测试学习与实战手册](TESTING_WORKBOOK.md) 开始。

## 先选本次要跑的范围

| 本次任务 | 先跑 | 完成时补上 |
| --- | --- | --- |
| 查一笔保存异常 | 对应的单文件或测试名，再用页面和接口各读一次 | 检查原 ID、当前修订、旧修订和回执 |
| 改后端业务或数据结构 | `npm run typecheck`、相关后端测试 | `npm test`，结构改动核对契约和基线 |
| 改页面、导航或编辑 | 对应 Playwright 测试，加一次手工路径 | 类型检查、后端与浏览器全量，交互改动查键盘和触屏 |
| 改适配器、供应商或任务执行 | 对应适配器或后台任务套件 | 专用测试配置下做真实链路和结果读回 |
| 准备发布或升级 | 构建同一候选版本，执行全量自动化 | 旧库副本升级、备份恢复、设备与必要的真实集成，记录部署目标 |

## 准备隔离环境

`npm test` 和 `npm run test:browser` 都会先重建当前检出的 `frontend/dist`。如果现用服务从同一目录提供网页，把候选放进单独 worktree 再构建。端口和数据库隔离之外，构建目录也要隔离。

在 Sth 仓库根目录执行下面的命令。worktree 从当前 HEAD 建出，补丁会带上当前已跟踪文件的暂存和未暂存改动。如候选依赖新建且尚未跟踪的文件，按清单单独复制到相同的相对路径。

```powershell
git status --short
git rev-parse --short HEAD
$sthCheck = Join-Path $env:TEMP ("sth-check-" + [guid]::NewGuid().ToString('N'))
git worktree add --detach $sthCheck HEAD
if ($LASTEXITCODE -ne 0) { throw '创建验证 worktree 失败' }
if (git diff --name-only HEAD) {
    $sthPatch = "$sthCheck.patch"
    git diff --binary "--output=$sthPatch" HEAD
    if ($LASTEXITCODE -ne 0) { throw '导出候选补丁失败' }
    git -C $sthCheck apply $sthPatch
    if ($LASTEXITCODE -ne 0) { throw '应用候选补丁失败' }
}
Set-Location $sthCheck
git status --short
node --version
npm ci
```

自动化浏览器测试会自行启动服务，分配本机端口和临时数据库，结束时关闭该服务。第一次缺浏览器时，在验证 worktree 运行 `npx playwright install chromium`。操作手册中的命令都在验证 worktree 运行。 [浏览器测试环境](../tests/browser/harness.mjs)

### 启动手工验收实例

用第一个终端执行以下命令，保留它运行。记下 `Sth ready at` 后的地址和打印的临时目录。每次新验收用新目录。需要验证重启时，停止服务后沿用本次的 `STH_DATA_DIR`，再用新的启动地址读回。

```powershell
$sthData = Join-Path $env:TEMP ("sth-manual-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $sthData | Out-Null
$env:STH_DATA_DIR = $sthData
$env:STH_PORT = '0'
$env:STH_CONTAINER = '0'
$env:STH_PUBLIC_ORIGIN = ''
$env:STH_WEB_PASSWORD = ''
Write-Output $sthData
npm start
```

用第二个终端进入同一 worktree，输入启动地址并写入「第三声以后」测试作品。每次执行造数都会创建一套新条目。手工操作时先跑一次。

```powershell
$env:STH_TEST_ORIGIN = Read-Host '输入 Sth ready at 后的地址'
Invoke-RestMethod "$env:STH_TEST_ORIGIN/api/health"
@'
import { seedWriting } from './tests/browser/writing-fixture.mjs';
const origin = process.env.STH_TEST_ORIGIN;
const fixture = await seedWriting(origin);
console.log(new URL('/chapters/' + fixture.chapters.ferry, origin).href);
console.log(new URL(fixture.drafts.d3.href, origin).href);
console.log(new URL(fixture.drafts.d3.href + '?revision=1', origin).href);
'@ | node --input-type=module -
```

从输出的候选 3 链接打开稿件。点入正文开始编辑，改掉首句，等待保存，再打开历史链接。录下当前与历史正文，再用下面的接口方法分别对照。测试完成后在第一个终端按 Ctrl+C。 [测试作品、幕、候选和引用](../tests/browser/writing-fixture.mjs)

## 顺着一笔数据查到底

```mermaid
flowchart LR
  Web["网页 表单与编辑器"] --> Invoke["网页 invoke 或个人操作 invoke"]
  Assistant["Hermes 或 MCP"] --> Invoke
  Invoke --> Core["共享 Operations 检查输入和修订"]
  Core --> DB["SQLite 业务记录和写回执"]
  DB --> Worker["后台任务已提交后由工作进程执行"]
  Worker --> DB
  DB --> Read["详情 历史 回执或任务轮询读回"]
```

浏览器开发者工具打开 Network，勾选保留日志，用 `/api/web/invoke` 和 `/api/web/receipt` 筛选。选中实际写请求，记下 `operationId`、`stepId`、业务 ID、提交的 `expectedRevision` 和返回的修订。正文可记录当次测试短句。保存成功后，用新的读请求核对当前记录，再带 `revision` 读取旧记录。查询原写回执时用原入口、原操作和原 `stepId`。 [网页和后端契约](FRONTEND_BACKEND.md)

| 字段 | 用它回答什么问题 |
| --- | --- |
| `noteId`、`draftId`、`sourceId` 等 | 存的是原记录的一次修订，还是多了一条记录 |
| `expectedRevision` | 提交基于哪一版，别人先改过时是否正确返回 `409` |
| `revision` | 当前读到哪一版，采用稿、历史链接或引用钉住了哪一版 |
| `stepId` | 这次重试是否还是原请求。相同入口、同一步骤、同输入应返回原结果 |
| `replayed` | 这次返回是否来自原回执 |
| `jobId`、`batchId`、`mediaId` | 排队、执行结果、归档媒体分别是哪条记录 |

### 动手验证一个 409

以下命令只对上面的手工验收实例执行。它造一份资料，两次提交都声称自己基于修订 1。观察第二次提交的 `StatusCode` 和错码，再对照当前详情与历史原文。需要核对操作字段时，运行 `node scripts/contract.ts source.revise`。

```powershell
function Invoke-SthTestPost {
    param([string]$Path, [hashtable]$Payload)
    $sthResponse = Invoke-RestMethod -Method Post -Uri "$env:STH_TEST_ORIGIN/api/web/$Path" `
        -ContentType 'application/json; charset=utf-8' `
        -Body ($Payload | ConvertTo-Json -Depth 12 -Compress) `
        -SkipHttpErrorCheck -StatusCodeVariable SthTestStatus
    [pscustomobject]@{ StatusCode = $SthTestStatus; Body = $sthResponse }
}

$sthCreate = @{ operationId = 'source.create'; stepId = [guid]::NewGuid().ToString() }
$sthCreate.input = @{ kind = 'setting'; title = '班次测试'; body = '末班十点。' }
$sthSource = Invoke-SthTestPost invoke $sthCreate
$sthId = $sthSource.Body.result.sourceId
$sthRevise = @{
    operationId = 'source.revise'
    stepId = [guid]::NewGuid().ToString()
    input = @{ sourceId = $sthId; expectedRevision = 1; body = '末班十一点。' }
}
Invoke-SthTestPost invoke $sthRevise
Invoke-SthTestPost invoke $sthRevise
Invoke-SthTestPost receipt @{ operationId = $sthRevise.operationId; stepId = $sthRevise.stepId }
Invoke-SthTestPost invoke @{
    operationId = 'source.revise'
    stepId = [guid]::NewGuid().ToString()
    input = @{ sourceId = $sthId; expectedRevision = 1; body = '末班九点。' }
}

foreach ($sthRevision in 1, 2) {
    $sthRead = Invoke-SthTestPost invoke @{
        operationId = 'source.read'; stepId = [guid]::NewGuid().ToString(); transient = $true
        input = @{ sourceId = $sthId; revision = $sthRevision }
    }
    $sthRead.Body.result | Select-Object sourceId, revision, body
}
```

依次应看到新修订 2、以 `replayed: true` 返回的同一修订、原写回执，以及落后提交的 `409`。历史读回应分别为「末班十点。」和「末班十一点。」。接下来用两个浏览器标签打开同一份资料，分别改正文并依次保存。第二个标签应留住你输入的文字，让你选择保留本地改动或改用最新版本。两种选择各测一次。

## 回归矩阵

随手记注释使用回环模拟服务，测试不需要公网访问或模型密钥。重点检查作者点按钮前无请求、第二处重复选段的精确范围、先引后述、冲突草稿与复制导出。运行 `node --test tests/annotations.test.ts`、`npm run test:frontend` 和 `npm run test:browser`。安装 WebKit 后可另跑 `node --test tests/mobile/*.test.mjs`。模拟服务的结果只用于验证数据范围和交互，模型的实际中文质量需要用公开样例单独检查。

| 要测的链路 | 手工操作或故障注入 | 通过标准 | 自动化入口 |
| --- | --- | --- | --- |
| 日记、正文、候选稿 | 新建和修订，刷新、重开深链接、看历史，输入中文、空行和粘贴正文 | 同一条记录产生预期修订，当前与历史原文逐字读回，历史页只读 | [读写页](../tests/browser/writing.test.mjs) · [稿件库](../tests/manuscripts.test.ts) |
| 丢弃与在途保存 | 发出 A，服务已处理但先扣住响应，再输入 B，选择丢弃后放出 A | 只出现 A 的写请求，重新读回 A，B 没有落库 | [读写页](../tests/browser/writing.test.mjs) |
| 角色、资料、生成定义 | 创建成功后丢掉响应与第一次回执，随后恢复网络并刷新；另一次恢复后制造版本冲突 | 回原 ID，原创建请求只对应一条记录；冲突页读真实 ID，草稿可保存成下一版 | [当前角色操作入口](../tests/browser/v2-workbench.test.mjs) |
| 章内建幕与排序 | 在已有 51 幕的章追加；模拟归章写入失败；另测请求落库后刷新 | 新幕排在章末，旧顺序完整；失败时场景、章修订和回执一起回滚；恢复时打开原幕 | [章节编辑](../tests/browser/phase4-authoring.test.mjs) · [故事事务](../tests/story.test.ts) |
| 比稿、采用、IF、多视角 | 对比两个候选，采用指定修订，随后改该候选；再从历史节点另开 IF | 采用仍指向选中版本；主线与 IF 隔离；视角提示词引用正确版本、证据和可知事件 | [故事](../tests/story.test.ts) · [叙事](../tests/narrative.test.ts) · [生成上下文](../tests/story-generation-context.test.ts) |
| 资料引用、研究、归档 | 对同一句的两处出现分别引用；修订源资料；归档外部检索结果 | 引用仍读原修订与原范围；当前/历史反链能反查；归档读回正文及来源 | [资料](../tests/sources.test.ts) · [反链](../tests/research-impact.test.ts) · [外部研究](../tests/external-research.test.ts) |
| 对照稿和出图任务 | 批次入库但响应挂起时刷新；先后操作任务 A、B，再切回 A；分别测试失败、取消与核对 | 刷新恢复原批次；A/B 独立持锁和保留回执；任务状态、已产出结果及失败原因与 API 一致 | [任务详情](../tests/browser/tasks.test.mjs) · [生成](../tests/generation.test.ts) · [媒体任务](../tests/jobs.test.ts) |
| 网页读与写回执 | 用新 stepId 连续读取同一大正文，观察 `transient: true`；另外重放写入 | 普通网页读取新增 0 条回执；原写入按原 stepId 可读回和重放 | [操作核心](../tests/core.test.ts) |
| 导航与移动端 | 从首页直达深链接、前进后退、Esc 返回、键盘选择；在 1280×800、768×1024、390×844、320×640 检查 | 选中、焦点、滚动、筛选参数与具体目标一致；窄屏触控可编辑和保存 | [导航](../tests/browser/phase1-consolidation.test.mjs) · [视口](../tests/browser/today.test.mjs) |
| 配对、重启与旧库 | 专用连接让助手写一篇带标记日记，网页打开；重启再读；撤销后重试该连接；旧库副本升级 | ID、历史、连接、回执和媒体在重启或升级后可读；撤销的凭据失效；网页与助手读到同一数据 | [HTTP 服务](../tests/service.test.ts) · [备份](../tests/backup.test.ts) · [工作区](../tests/onboarding-workspace.test.ts) · [适配器验收](../adapters/README.md) |

### 如何稳定复现丢响应

在 Playwright 用 `page.route` 只拦目标操作，先让 `route.fetch()` 发出真实请求并读到成功结果，再扣住或丢掉交给页面的响应。这样你知道服务器已经有记录。要进入「结果未确认」，还要拦第一次回执查询，然后开放后续查询。模拟「请求从未发出」时，在调用 `route.fetch()` 之前中止。两条路径分别核对回执、实体数量和修订。

并发案例用事件或 Promise 闸门停在明确步骤。先等待目标请求发出、响应落库或 UI 进入预期状态，再放行另一条操作。读回断言等准确 ID 或正文出现。固定等几秒只适合验证特定计时窗口，例如等过防抖后确认 B 始终未发出。 [记录响应顺序与回执恢复](../tests/browser/writing.test.mjs)

## 运行自动化

### 先跑本轮数据流专项

```powershell
npm run build
node --test tests/core.test.ts tests/story.test.ts
node --test --test-concurrency=1 --test-name-pattern='冲突保护|多选记录|历史引用|跨页检索|Android' tests/browser/writing.test.mjs
```

浏览器测试直接用已构建的页面。只改测试时直接重跑对应文件即可。按名称过滤嵌套用例时，留意父测试是否命中，最后核对实际执行用例名和计数。单独看某个流程的接口形状时可用 `node scripts/contract.ts chapter.scene.create`。

### 全量与专项入口

```powershell
npm run typecheck
npm test
npm run test:browser
node scripts/architecture-baseline.mjs --check --skip-build
```

逐条确认退出码。全量浏览器套件串行，上一轮约 5 分钟。只需要构建一次时，可以先 `npm run build`，再直接运行 `node --test tests/*.test.ts` 和 `node --test --test-concurrency=1 tests/browser/*.test.mjs`。

| 什么时候额外跑 | 命令与证据 |
| --- | --- |
| 改了共享操作、依赖或数据库结构 | 先用 `--check --skip-build` 看静态差异。完整检查用 `node scripts/architecture-baseline.mjs --check <参考文件>`，要求同版格式且含构建记录，工作树路径可以不同。确认预期变动后用 `--write` 更新参考。旧格式与换行规则见[基线复现与更新](ARCHITECTURE.md#复现与更新)。 |
| 改了 Hermes、MCP 或配对 | 在同一候选上 `npm ci --prefix adapters`、`npm test --prefix adapters`。如要声明真实 QQ、微信或 MCP 宿主通过，再用专用配置从实际入口操作并回网页读回。 [适配器验收](../adapters/README.md) |
| 改了窄屏交互或视觉 | 跑视口套件，检查目标页面与填入真实样式数据后的截图，必要时补实际手机。支持截图的用例可设 `$env:STH_BROWSER_ARTIFACTS='1'`，产物在 `tests/browser/.artifacts`。运行后在该终端移除这个环境变量。 |
| 改了真实 ComfyUI | 用测试配置提供 `STH_COMFY_URL`、`STH_COMFY_WORKFLOW`、`STH_COMFY_PROMPT_NODE`、`STH_COMFY_OUTPUT_NODE`。显式设 `$env:STH_TEST_COMFY='1'` 后运行 `node --test tests/jobs-live.test.ts`，检查实际媒体及备份中的字节。 [真实用例](../tests/jobs-live.test.ts) |
| 改了持久化、迁移或备份 | 跑 `node --test tests/backup.test.ts tests/onboarding-workspace.test.ts tests/story-decisions.test.ts`，再用旧库备份的副本演练。原版备份与候选启动后的副本分别保留。 |

2026-12-03 数据流修复的隔离验证记录为类型检查通过、后端 132 通过和 1 个按配置跳过、完整浏览器 158 通过。统计包含测试组，比较两轮结果前先看执行命令和测试集合。真实 ComfyUI、真实宿主收发和设备表现分别记结果。

移动 WebKit 用例在 `tests/mobile/`，需安装 WebKit 后单独运行 `node --test tests/mobile/webkit.test.mjs`。2026-12-16 已将用例更新到当前纸面编辑入口，验证配对日记打开、正文编辑保存、第 1 版只读、查看最新版与后退；隔离运行 1 项通过。真实 iPhone 与 WKWebView 仍需单独验收。 [移动 WebKit 用例](../tests/mobile/webkit.test.mjs)

## 备份恢复和数据库读回

`node --test tests/backup.test.ts tests/maintenance.test.ts tests/assets.test.ts` 在临时目录验证备份拒绝覆盖、旧库升级、连接与回执、长文定稿、历史引用和大音频字节。维护用例打印本机耗时，供同一机器比较。实际恢复前保留原库和原快照，使用独立空目录核验。

手工验收服务运行中，在另一个终端将 `STH_DATA_DIR` 指到第一个终端打印的测试目录。用备份命令生成一份新的快照，再把快照放进另一份空目录。相同命令也适合在受控升级演练中检查旧库备份。

```powershell
$env:STH_DATA_DIR = Read-Host '输入本次测试服务打印的数据目录'
$sthSnapshot = Join-Path $env:TEMP ("sth-backup-" + [guid]::NewGuid().ToString('N') + ".sqlite")
npm run backup -- $sthSnapshot
if ($LASTEXITCODE -ne 0) { throw '备份失败' }
$sthRestore = Join-Path $env:TEMP ("sth-restore-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $sthRestore | Out-Null
Copy-Item -LiteralPath $sthSnapshot -Destination (Join-Path $sthRestore 'sth.sqlite')
$env:STH_TEST_SNAPSHOT = $sthSnapshot
@'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.env.STH_TEST_SNAPSHOT, { readOnly: true });
console.log(db.prepare('PRAGMA integrity_check').all());
console.log(db.prepare('PRAGMA foreign_key_check').all());
console.log(db.prepare('SELECT operation_id, COUNT(*) AS count FROM operation_receipts GROUP BY operation_id ORDER BY operation_id').all());
db.close();
'@ | node --input-type=module -
```

完整性应返回 `ok`，外键违规应为 `[]`。把手工实例的启动命令中的数据目录换为 `$sthRestore`，用 `STH_PORT=0` 启动副本。核对指定 ID、当前与历史修订、图片摘要，以及原网页写回执。旧库升级时，在首次启动候选之前保存一次备份，升级后检查相同对象并写一条新记录，再重启读回。不要用总行数代替业务比对，迁移可能新增合法数据。

要量化读回执体积，在同一个测试实例对一段长正文点开或轮询多次。前后各拍一次备份，比较 `operation_receipts` 的行数和 `SUM(length(CAST(result_json AS BLOB)))`。关掉其他测试页和持续发写请求的任务，先给样本造数，再记基线。与助手入口比较时，按各自命名空间或本次的操作步骤筛选。

## 发布前验收

1. 记下候选的 HEAD 和未提交差异。全量、专项、截图和打包都指向同一份源码，避免把上一构建的证据记到这一版。
2. 新库验证首次启动、创建和保存。旧库副本验证历史、连接、媒体与回执，再做一次新写入、重启和恢复。记录升级前后的数据库版本及通过的资源 ID。
3. 走一遍相关真实入口。改导航或编辑时，用填充数据的桌面和窄屏页面检查键盘、触控、焦点和保存。改助手或供应商时，从实际入口读回结果，分别记录已测的宿主、账号类型和设备。
4. 如本次包含部署，部署前记录目标和可恢复的备份。部署后核对实际运行版本、`/api/health`、目标页面和代表性数据读回。按变更范围执行获准的写入验收，并在需要时核对可回滚版本。

## 失败排查与验收记录

| 看到的现象 | 先核对 |
| --- | --- |
| 页面报错但接口日志没有目标请求 | 服务是否健康、浏览器是否加载了这次构建、按钮是否可用、监听是否在点击前注册 |
| HTTP `200`，页面仍旧或跳错页 | 返回 ID、修订和 URL 是否一致，随后请求是否抵达，迟到响应是否覆盖了现在选中的项 |
| HTTP `409` | 错码区分业务版本冲突与 `operation_step_conflict`，核对 `expectedRevision` 和之前是否用过同一个 stepId |
| 保存超时、响应没读完 | 查同入口、同操作和同 stepId 的回执，再查当前数据。留住原请求和重试后的业务 ID |
| 任务停在排队、失败或未知 | 记录任务/条目/尝试 ID，看状态与错误码，核对供应商设置与返回，再打开任务结果链接 |
| 测试超时但重跑通过 | 保留原日志。核对测试是否等到准确正文、URL 或提交响应，再判断是测试等错条件还是业务有竞态 |
| 基线报告路径不同 | 核对参考文件的 `build.source.worktree`。静态比较可用 `--skip-build`，完整比较用相同检出路径 |

问题记录可以直接用下面这份格式。保留脱敏的 Network 证据和合成样本。可复现的数据丢失、重复写入、旧修订被改、串项目或越过授权，按发布阻塞项处理。

```text
环境     worktree / HEAD / 工作区改动 / 浏览器与视口 / 服务及数据库版本
前置     测试数据与 ID / 当前修订 / 初始任务状态
操作     最短步骤 / 哪一步断开或恢复网络
预期     页面与接口应显示的内容 / 记录数和修订变化
实际     状态码及错码 / operationId / stepId / URL / 实际读回
证据     测试命令与退出码 / 首个失败断言 / 脱敏日志或截图
结论     通过 / 失败 / 跳过及原因 / 待真实设备或宿主验证
```

### 已知问题：Windows 上工作区 create 偶发静默崩溃

2026-12-11 定位到的现象：`node scripts/workspace.mjs create` 在 Windows（Node 24.15.0）上约有 0.4% 的概率以 `3221226505`（`0xC0000409`）退出，stdout 和 stderr 都为空，Windows 事件日志和 CrashDumps 也没有记录。`status` 和 `stop` 各压测 2000 多次，一次都没出现。在 `main` 上同样能复现，跟业务改动无关。

已经排除的原因：用 `fs/promises` 打开 `service.log`（改成同步打开后照样崩）、把日志句柄传给子进程（改成 `stdio: 'ignore'` 后照样崩），以及 Node 拉起 detached 子进程本身（不含 Sth 代码的最小脚本跑了 2400 次，没有崩）。给 SQLite 调用加同步打点后不再崩，所以怀疑跟时序有关。旧版在守护进程启动时每 75ms 打开登记库并申请写锁。当前版本在生命周期等待期间复用一个只读连接。每次查询读完就释放快照，不跨网络请求持有事务。这项改动减少了竞争，Windows 的崩溃根因仍需定位。

以下 PowerShell 专项直接调用 CLI，不走测试夹具的崩溃重试。每轮并发启动三个客户端，核对进程和绑定后停止。先运行 20 轮冒烟测试，再在 Windows 上增加到 1000 轮，保存系统、Node 版本以及退出码。

```powershell
$env:STH_CLI_STRESS_ROUNDS = '20'
node --test --test-name-pattern='raw CLI contention' tests/onboarding-workspace.test.ts
Remove-Item Env:STH_CLI_STRESS_ROUNDS
```

临时处理：进程崩溃后无法在内部重试，所以由调用方重试一次。`tests/onboarding-workspace.test.ts` 的 `cli()` 和 `adapters/hermes_plugin/workspace_cli.py` 的 `_run_cli()` 只在退出码为 `0xC0000409` 且没有任何输出时重试；测试会用 `t.diagnostic` 记一条 `retrying once`。重复执行 create 是安全的：同名工作区复用原来的登记，已在运行的守护进程直接认领，主机绑定用的是 upsert。

继续排查可以选下面两条路：一是开启 WER LocalDumps（需要管理员权限），复现后从 `.dmp` 读调用栈；二是用两个进程并发 `BEGIN IMMEDIATE` 开关同一个 SQLite 库，做最小复现。确认根因后去掉两处重试。如果全量测试的诊断输出里 `retrying once` 变得常见，要优先处理。

### 三个练习

1. **手工查数。** 用测试作品做一次候选稿修订。提交前预测当前和历史的 ID、正文与修订，再拿网页、读 API 和写回执逐项对上。
2. **控制两次写入。** 自己写出「先保存 A、再提交旧版本 B」的测试用例。在 B 的 `409` 之外，增加两次独立读取，分别证明最新版本保留 A、旧版本仍能打开。
3. **把复现变成回归。** 给练习 2 加一个浏览器变式，让第一次创建成功后丢响应并刷新。测试需在修复前的对应版本能检出重复创建或错误路由，在修复后检查准确条目数量、当前 ID 和草稿内容。写完记录跑了什么、看到了什么，以及哪一项仍需要真机。
