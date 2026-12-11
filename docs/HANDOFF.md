# 交接：首页「今天」、记录编入与作品页重组

更新于 2026-12-11。接手前先读 `PRODUCT.md`（产品定位与网页结构）和 `AGENTS.md`（约定、测试要求、提交规则）。本文只记录这一轮的进度、验证方式、已知问题和待办。

## 当前进度

首页「今天」、记录编入与反向引用、作品页六个标签及新入口已合入并推送到 main。本地分支 codex/adopted-prose 已实现「章节与正文」直接编辑及全站视觉调整。

| 分支 | 交接时的状态 |
| --- | --- |
| main、feat/project-page | 同为 f15bf4d，已推送 |
| feat/today-and-records | 96d7ecc，已合入 main |
| codex/adopted-prose | 本地开发分支，基于 f15bf4d |

仓库：<https://github.com/lark-x/Sth.git>。环境：Windows + Git Bash，Node 24.15.0。

## 已完成

### 已在 `main`

| 提交 | 内容 |
| --- | --- |
| `c41ffbb` | 确立产品定位，重组文档入口 |
| `80c54bf` | 记录的标题和日期改为可选 |
| `49cc59c` | 记录按最近编辑排序；`diary.list` 支持 `unusedOnly`（未编入） |
| `be424de` | Windows 上工作区 CLI 静默崩溃（`0xC0000409`）时由调用方重试一次，见「已知问题」 |
| `ee923f0` | 新表 `record_pins`；`scene.create / revise`、`draft.create / revise` 接受可选 `records`（省略则保留，`[]` 清空）；新操作 `diary.backlinks`；当前修订里有引用才算「已编入」 |
| `f0a03d6` | 故事包导出收录编入作品的记录 |
| `46f05b4` | 首页「今天」（`frontend/today/TodayPage.vue`）：速记、待我过目、还没编入的记录（复制交给 AI 的指令）、我的作品与进度。不带参数的 `/` 是首页，`/?projectId=` 仍是资产馆 |
| `b1c5205` | 读写页打开日记时显示编入情况（`frontend/writing/DiaryBacklinks.vue`），区分当前版本和旧版本引用 |
| `c2471b6` | 读写页标题下显示最后编辑者（`frontend/writing/LastEditor.vue`），读自 `provenance.activity.list` |
| `aa15e7c` | 「插画与媒体」移出资料库侧栏和「更多工具」；旧地址 `/media`、`/compositions` 仍可打开 |
| `96d7ecc` | 同步 `PRODUCT.md`、`AGENTS.md`、README、作者手册、需求文档 |

### 作品页（已合入 main）

| 提交 | 内容 |
| --- | --- |
| `4c293f5` | 作品页 `/projects/:id` 的标签改为 世界与画风 → 人物与地点 → 章节与正文 → 拍板与事实 → 素材画廊 → 导出。新增 `?step=gallery`（`frontend/workbench/GalleryStep.vue`），复用资产馆的 `VaultGalleryView` 和 `AssetInspectorDrawer` |
| `0a2381b` | 首页「打开作品」进入作品页，旁边的「资产馆」按钮打开 `/?projectId=`。首页新建作品后进入作品页（在资产馆里新建仍留在资产馆）。「待我过目」里没有独立页面的内容落到作品页对应标签，章节定位到第一幕 |
| `18ebbf4` | 同步 `PRODUCT.md` 现状表和 `AGENTS.md` 进度 |
| `5654421` 起 | 新增并修订本交接文档，只改 `docs/HANDOFF.md` |

### 作品页正文编辑（codex/adopted-prose）

- 打开一幕时定位到采用的稿件和修订。若有未解决的本地修改，优先保留。没有采用稿时仍可写第一稿或选择候选稿。
- 最新修订正好是定稿时，直接修改产生新修订。定稿已有后续修订时，修改定稿另建候选稿，沿用原记录引用。两种情况都要明确确认采用才更换定稿。
- 旧修订从编辑事件查找当时的编辑者。正文下方保留新建对照版本、导出、刷新和下一步。
- tests/browser/writing.test.mjs 覆盖键盘编辑、重新打开、另存、引用保留、并发冲突与采用指针不变。截图使用 1280 和 390 两档宽度。

### 视觉调整与验证

登录和首页共用港湾插画，首页在宽屏分左右两列，作品页保留六个标签，用底线标明当前位置。全站主题与正文编辑样式见 DESIGN.md。资产馆和旧工具仍保留原来的页面结构。

3cd971e 通过类型检查、构建和完整浏览器回归（237/237）。后端 251 通过、1 跳过，适配器 18 通过、7 跳过，Python 19 通过，138 个操作契约一致。手机样板使用浏览器模拟视口，真实设备体验仍待作者确认。

### 书架、阅读与协作

- 首页展示首批作品简介、封面、进度和继续阅读入口。作品页的 ProjectIdentity 复用该封面，并提供 AI 动态。书架偏好按作品 ID 存在当前站点的 localStorage 中，主题与排版在本站点共用。继续阅读恢复到幕，不保存光标。
- 专注模式和保存状态共用 StoryStep 的编辑缓冲。手机导航为固定底栏。视觉样板见测试输出中的 focus-night、cast-map、preview-image。
- 人物关系图打开时读取当前作品的场景和名单内实体的有向关系，并发上限为 3。它只展示已保存的关系和同场证据。素材画廊支持搜索、归属筛选、切换大图和设置封面。
- 修订与审阅展示上一修订及当前修订。退回使用 provenance.review.set 的 discuss 状态，不触发生成或外发消息。可选 expectedRevision 在同一事务内校验，旧客户端无需改动。采用操作仍由作者单独确认。
- 首页待讨论的稿件和 AI 动态可定位到对应候选。普通打开或继续阅读仍优先定位到采用稿。操作路径见 USER_GUIDE.md。

本轮验证：类型检查、构建、架构、138 个契约检查通过。后端 251 通过、1 跳过，适配器 18 通过、7 跳过，Python 19 通过。浏览器专项 8/8。全量 235/237，320×640 旧读写页从最近写过返回资料库时等待单栏状态超时，子项及父组各记一次失败。原配置复跑视口组 10/10，窄屏子项再跑 5 次均通过。根因尚未确定。

## 待办（按建议顺序）

1. **把资产馆其余分类并入作品页，再撤掉备用入口**：要并入的是总览与动态、待我过目、作品清单、人物、地点与设定。`asset-vault`、`mobile-inventory`、`release-correctness` 等浏览器测试要大改。撤掉后，`/?projectId=` 应跳到作品页，旧链接不能失效。
2. **精简全局入口**：只留搜索、全部记录、任务、设置与连接。「更多工具」里的旧版写作页、全站角色、全站实体等要拿掉。会改变现有用法，动手前先跟作者确认。
3. **在网页上直接把记录编入作品**：现在要在首页复制指令交给助手。
4. **查明 Windows CLI 崩溃的根因**，修好后删掉两处重试，见下文。
5. **清理**，见文末。

## 已知问题

- **Windows 上工作区 CLI 偶发静默崩溃**：`create` 时约 0.4%，退出码 `0xC0000409`，没有任何输出，在 `main` 上也能复现。现在的处理是调用方重试一次，一处在 `tests/onboarding-workspace.test.ts` 的 `cli()`，一处在 `adapters/hermes_plugin/workspace_cli.py` 的 `_run_cli`。重复执行 `create` 是幂等的。根因还没查明，主要怀疑是守护进程启动、写 `registry.sqlite` 的同时，CLI 每 75ms 用 `BEGIN IMMEDIATE` 打开再关闭同一个库。排查思路：WER LocalDumps（需要管理员权限）读 `.dmp` 的调用栈；或者写一个最小的双进程复现。详见 `docs/TESTING_GUIDE.md`「已知问题：Windows 上工作区 create 偶发静默崩溃」。如果测试输出里经常出现「retrying once」，就要优先处理。本轮出现过 1 次，之后的多次全量测试都没有再出现。
- 首页「我的作品」只读前 12 部作品的进度。
- 日记页「编入情况」最多列 20 处引用，超出时会提示。
- 「素材画廊」标签和资产馆共用 `frontend/vault/store.ts` 的全局状态（`VAULT.activeProjectId` 等）。在两边来回切换作品时会重新加载，目前没有发现问题，第 1 项合并时应把这份状态改成按作品隔离。
- 旧的作品总览 `/home` 还在（资产馆「更多工具 → 作品总览」），和首页「今天」功能重叠，可以在第 2 项里一起处理。

## 验证

每次提交前必须全部通过，才能提交和推送：

```bash
cd /f/Project/Sth
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
python -m unittest adapters.tests.hermes_distribution   # Python 分发测试
npm run typecheck
npm test                                                # 后端 node:test
npm test --prefix adapters                              # 适配器
node docs/api/generate.mjs --check                      # API 文档与操作契约一致
node scripts/architecture-baseline.mjs --check          # 架构基线；增删文件后确认差异是预期的，再 --write
# 改了前端还要：
npm run build && npm run test:browser                   # Playwright，串行，约 8 分钟
```

主分支合并时的结果：

| 检查 | 结果 |
| --- | --- |
| Python 分发测试 | 19/19 |
| typecheck / build | 通过 |
| `npm test` | 252 个：251 通过，1 跳过 |
| 适配器测试 | 25 个：18 通过，7 跳过 |
| API 文档 | 138 个操作契约（77 读，61 写） |
| 架构基线 | 不过期 |
| 完整浏览器回归 | 235/235（23 个文件，已在 `f15bf4d` 复跑） |

规则：

- 验证只用隔离的临时库，不碰正在用的 `.data/sth.sqlite`。
- 提交信息遵循 AGENTS.md，使用英文祈使句，首字母大写，不加前缀。
- 前端写操作：每个新动作用新的 `stepId`；超时后先用原 `stepId` 查 `receipt`，再决定要不要重发（见 `docs/FRONTEND_BACKEND.md`）。
- 浏览器测试里，`/` 是首页「今天」（`[data-today-page]`），资产馆要从 `/?projectId=` 进入（`[data-vault-page]`），作品页是 `[data-workbench]`。

## 关键文件

| 方向 | 文件 |
| --- | --- |
| 记录引用 | `src/library/record-pin-contracts.ts`、`src/library/record-pins.ts`、`src/library/storage.ts`（`recordPinsDDL`）、`src/database.ts`（启动时补表）、`tests/record-pins.test.ts`、`tests/export-records.test.ts` |
| 编辑归属 | `src/provenance/recorder.ts`（`resolveActor`：`web:owner` 记为「我」） |
| 路由 | `frontend/App.vue`（`page: 'today' / 'vault' / 'projects'`）、`frontend/router.ts`（`WorkbenchStep`、`workbenchHref`） |
| 首页 | `frontend/today/TodayPage.vue`、`tests/browser/today.test.mjs` |
| 读写页 | `frontend/writing/EditorPane.vue`、`DiaryBacklinks.vue`、`LastEditor.vue`、`tests/browser/records.test.mjs` |
| 作品页 | `frontend/workbench/WorkbenchShell.vue`、`GalleryStep.vue`、`StoryStep.vue`、`tests/browser/v2-workbench.test.mjs`、`tests/browser/project-gallery.test.mjs` |
| 导航 | `frontend/library/library.ts`（资料库侧栏）、`frontend/workbench/WorkbenchHeader.vue`（「更多工具」）、`frontend/vault/VaultSidebar.vue` |

## 清理现状

| 项目 | 现状 |
| --- | --- |
| 包管理器 | 只剩 `package-lock.json`，`pnpm-lock.yaml` 已不在 |
| `.pi/` 诊断脚本 | 仓库里已没有；`.pai/`（原型与计划）在 `.gitignore` 里 |
| `artifacts`、`frontend/.artifacts` | 仓库里已没有；`artifacts/` 已加入 `.gitignore`。旧内容和崩溃诊断脚本在 `F:/Project/sth-backup-20261211/`（约 2.4G），确认不再需要后可以删 |
| 临时 worktree | `C:/Users/12938/AppData/Local/Temp/sth-*` 还有 664 个目录，没有登记在 `git worktree list` 里，删除前先确认没有测试或服务在用 |
| 已合入的分支 | `feat/today-and-records` 可以删除 |
