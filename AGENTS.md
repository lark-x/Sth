# AGENTS.md

## 项目概述

Sth 是开源的 AI 协作创作工具：作者随手记录，AI 助手把记录写进故事，作者在电脑或手机网页上阅读、修改、采用、拍板，最终导出一部完整作品（正文、设定、记录、配图）。网页、Hermes 私聊和 MCP 客户端共用同一套后端操作。**产品定位、核心循环和页面结构以 `PRODUCT.md` 为准。**

- 后端：Node.js 24.15+，TypeScript 直接运行（`src/main.ts`），SQLite（默认 `.data/sth.sqlite`），默认只监听本机回环地址（容器模式 `STH_CONTAINER=1` 时监听 `0.0.0.0`），默认端口 9321。
- 前端：Vue 3 + Vite + shadcn-vue + Tailwind v4。首页「今天」和作品页共用工作台。记录工作室、全站搜索和旧地址迁移见 `docs/HANDOFF.md`。源码在 `frontend/`，静态入口在 `web/`。

- Android：`android/` 独立 Gradle 工程，Kotlin + Compose + WebView。固定 HTTPS 域名、签名和测试见 `docs/ANDROID.md`。没有正式域名时只构建调试包。网页接入点在 `frontend/api/android.ts`。可选增强版还通过 `frontend/api/mobile-sync.ts` 补交速记。标准版和增强版要分别跑构建、单测与 lint。
- 适配器：`adapters/hermes_plugin`、`adapters/mcp`。

## 构建与开发命令

在仓库根目录执行：

```sh
npm ci
npm start                 # 需要时先构建前端，然后启动服务
npm run dev               # Vite 开发服务器
npm run test:frontend     # Vitest
npm run contract:types:check
npm run typecheck         # tsc + vue-tsc
npm test                  # node:test（会先 build）
npm run test:browser      # 浏览器回归（会先 build）
npm run contract                    # 后端操作索引，等同 node scripts/contract.ts
node scripts/contract.ts <operationId>   # 某个操作的准确输入和输出结构
node scripts/architecture-baseline.mjs --check
```

## 架构概览

- `src/`：后端。`server.ts` 是 HTTP 入口，`core/` 放操作注册与调用，`library/`、`manuscripts.ts`、`story/`、`generation/`、`jobs/`、`sources/`、`assets/` 是各业务域。
- 前端调用后端统一走 `POST /api/web/invoke`，参数带 `operationId` 和 `stepId`。契约说明见 `docs/FRONTEND_BACKEND.md`。字段形状以 `node scripts/contract.ts` 的输出为准。
- `tests/`：后端用 `node:test`；`tests/browser/` 是浏览器回归（`harness.mjs` 起隔离服务，`writing-fixture.mjs` 经接口造读写页数据）。
- `frontend/` 目录（按功能切分）：
  - `App.vue`、`layouts/`、`navigation/`、`router.ts` 管工作台、路由、旧地址和离开确认。
  - `theme.css` 定义主题与正文排版。当前布局以 `DESIGN.md` 顶部 v4 为准。
  - `api/` 管调用、生成的操作类型、分页、缓存和实时事件。改契约后执行 `node docs/api/generate.mjs` 和 `npm run contract:types`。
  - `today/`、`records/`、`workbench/` 分别管首页、全部记录、作品六个模块。正文写入在 `workbench/story-store.ts`，纯文本编辑器在 `writing/prosemirror-plain.ts`。

  - `components/ui/`：shadcn-vue 组件源码。`build-if-needed.mjs`、`node-runtime.mjs` 是服务端启动用的，不是界面代码。

## 前端重建（2026-11 起）

- 旧实现已删除（分支 `feat/frontend-rebuild`）。阶段二已于 2026-11-30 关闭：读写页（首页「最近写过」、日记、章节、稿件深链接）已接后端，本地自动化回归 60/60 通过，真实样板经用户确认；手机 390×844 单 pane、直接 URL、触摸导航与保存已纳入回归。阶段三已于 2026-11-30 关闭：角色与资料页面（集合、详情、创建编辑、历史只读、深链接、手机单 pane）已接后端，独立回归 11/11、完整连跑 71/71，真实样板经用户确认。阶段四已于 2026-12-01 关闭：设置、任务与旧页面统一（settings/tasks/generation 三定义页/legacy 六类承接）已接后端，复审 1 P1 / 2 P2 / 2 P3 已修复，全量验证 typecheck ✅、npm test 130/130 ✅、浏览器回归 94/94 ✅、架构基线 fresh ✅，真实样板经用户确认。阶段五已于 2026-12-01 关闭：四档视口（1280×800 / 768×1024 / 390×844 / 320×640）视觉与操作验收，断点统一（40/64/80/96rem）与 S.mobile 布尔扩展为 S.tier 档位枚举（xs/md/lg），复审 2 P1 / 1 P2 / 1 P3 已修复，全量验证 typecheck ✅、npm test 130/130 ✅、浏览器回归 104/104 ✅、架构基线 fresh ✅，真实样板经用户确认。服务默认端口 9321（开发绕过用 `STH_PORT=9323`）。所有页面已接后端，前端全量重建完成。不要把旧行为当成既定规格迁移。
- 改前端之前，先读这四份文档：
  1. `PRODUCT.md`：产品定位、记录与编辑归属、网页两层结构。
  2. `DESIGN.md`：视觉取值和用户已拍板的决定。
  3. `docs/FRONTEND_DESIGN_GUIDELINES.md`：Sth 的交互模型、界面克制规则、令牌、组件、契约对接规则、检查清单。
  4. `docs/FRONTEND_PLAYBOOK.md`：Vue + shadcn-vue + Tailwind v4 的通用做法和已知坑。
- 技术栈：shadcn-vue 全套 + Tailwind v4 + Solar Icons（`@iconify-json/solar` 经 `scripts/generate-solar-icons.mjs` 离线生成到 `frontend/components/icons/solar.ts`）。通用控件只用 `components/ui` 里的组件。
- 用户已否决、不要再提的方案：数字快捷键、宋体或衬线正文、多个独立面板按钮、多种底色、常驻快捷键条。
- 读写页回归是 `tests/browser/writing.test.mjs`，交互改动要在这里补用例。原型和计划在 `.pai/` 下，不进 git。

## 开发约定

- 每次更新或部署用户可见改动前，递增 `package.json` 和 `package-lock.json` 中的 `version`（侧栏、设置页、登录页与 `/api/health` 会自动读取该版本号）。
- 颜色和字号只走 token，领域组件里不写十六进制色值，也不写 `text-[..px]`。
- 业务状态放在 store，组件不负责保存、采用、历史或焦点恢复。
- 调用后端：每次新请求都生成新的 `stepId`；超时后先查 `receipt` 再决定是否重发；修订提交带 `expectedRevision`；遇到 `409` 保留草稿，不得覆盖用户输入。
- 服务端 CSP 是 `style-src 'self'`：不能用会在运行时插入 `<style>` 元素的组件（Reka ScrollArea 就是，已换成原生滚动容器）。浏览器回归把 CSP 违规当错误。

## 测试与验证要求

- 改后端：`npm run typecheck` 和 `npm test`。
- 改前端：再加 `npm run test:frontend` 和 `npm run test:browser`。交互改动要有 Playwright 键盘流程回归。视觉改动要截图并亲眼看过（Windows 上可用 `chromium.launch({ channel: 'msedge' })`）。
- 结构变化：先跑 `node scripts/architecture-baseline.mjs --check`，确认差异是预期的再 `--write`。

## 提交规则

- 提交信息用英文祈使句，首字母大写，不加前缀，例如 `Establish design token layer and migrate components`。历史上有一些 `fix(ui): ...` 这类 conventional commit 前缀，新提交不再沿用。
- 不要强推，不要 `git reset --hard`，不要删除 `.data/` 或任何 `*.sqlite*` 文件。
