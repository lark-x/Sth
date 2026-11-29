# AGENTS.md

## 项目概述

Sth 是个人创作工作区：作品、角色、日记、资料引用、场景候选稿的对照与采用、委托模型生成和批量出图。网页、Hermes 私聊和 MCP 客户端共用同一套后端操作。

- 后端：Node.js 24.15+，TypeScript 直接运行（`src/main.ts`），SQLite（默认 `.data/sth.sqlite`），默认只监听本机回环地址（容器模式 `STH_CONTAINER=1` 时监听 `0.0.0.0`），默认端口 9321。
- 前端：Vue 3 + Vite，源码在 `frontend/`，静态资源在 `web/`。**前端正在全量重建**，见下文「前端重建」。
- 适配器：`adapters/hermes_plugin`、`adapters/mcp`。

## 构建与开发命令

在仓库根目录执行：

```sh
npm ci
npm start                 # 需要时先构建前端，然后启动服务
npm run dev               # Vite 开发服务器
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
- `tests/`：后端用 `node:test`；`tests/browser/` 是浏览器回归。

## 前端重建（2026-11 起）

- `frontend/` 和 `web/assets/` 的旧实现会整体删除重写，交互逻辑也重新设计。不要在旧实现上修补，也不要把旧行为当成既定规格迁移。
- 改前端之前，先读这三份文档：
  1. `DESIGN.md`：视觉取值和用户已拍板的决定。
  2. `docs/FRONTEND_DESIGN_GUIDELINES.md`：Sth 的交互模型、界面克制规则、令牌、组件、契约对接规则、检查清单。
  3. `docs/FRONTEND_PLAYBOOK.md`：Vue + shadcn-vue + Tailwind v4 的通用做法和已知坑。
- 技术栈：shadcn-vue 全套 + Tailwind v4 + `@lucide/vue`。通用控件只用 `components/ui` 里的组件。
- 用户已否决、不要再提的方案：数字快捷键、宋体或衬线正文、多个独立面板按钮、多种底色、常驻快捷键条。
- 读写页原型在 `.pai/temp/proto`，回归脚本是 `.pai/temp/flow3.mjs`（都不进 git）。计划见 `.pai/plan/frontend/20261129_全站前端重建.md`。

## 开发约定

- 颜色和字号只走 token，领域组件里不写十六进制色值，也不写 `text-[..px]`。
- 业务状态放在 store，组件不负责保存、采用、历史或焦点恢复。
- 调用后端：每次新请求都生成新的 `stepId`；超时后先查 `receipt` 再决定是否重发；修订提交带 `expectedRevision`；遇到 `409` 保留草稿，不得覆盖用户输入。
- 不要改项目根目录的依赖来服务原型。原型依赖只装在 `.pai/temp/proto`。

## 测试与验证要求

- 改后端：`npm run typecheck` 和 `npm test`。
- 改前端：再加 `npm run test:browser`。交互改动要有 Playwright 键盘流程回归。视觉改动要截图并亲眼看过（Windows 上可用 `chromium.launch({ channel: 'msedge' })`）。
- 结构变化：先跑 `node scripts/architecture-baseline.mjs --check`，确认差异是预期的再 `--write`。

## 提交规则

- 提交信息用英文祈使句，首字母大写，不加前缀，例如 `Establish design token layer and migrate components`。历史上有一些 `fix(ui): ...` 这类 conventional commit 前缀，新提交不再沿用。
- 不要强推，不要 `git reset --hard`，不要删除 `.data/` 或任何 `*.sqlite*` 文件。
