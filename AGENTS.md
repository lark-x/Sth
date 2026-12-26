# Sth

Sth 是 AI 协作创作工具，产品定位、核心流程和页面结构以 `PRODUCT.md` 为准。

在仓库根目录使用 Node.js 24.15+。用 `npm ci` 安装依赖，`npm start` 启动服务，`npm run dev` 启动 Vite。服务默认监听 `127.0.0.1:9321`，可用 `STH_PORT` 指定端口。默认数据库为 `.data/sth.sqlite`。

## 开发约定

- 每次更新或部署用户可见改动前，同步递增 `package.json` 和 `package-lock.json` 的 `version`。
- 后端入口为 `src/main.ts`。网页通过 `frontend/api/invoke.ts` 调用 `POST /api/web/invoke`，与 `adapters/` 下的 Hermes、MCP 共用后端操作。
- 每个新操作生成新的 `stepId`。写入超时先查 `receipt`，确认无回执才用原 `stepId` 和相同输入重试。修订提交带 `expectedRevision`，遇到 `409` 保留用户草稿。
- 用 `npm run contract` 列出操作，`node scripts/contract.ts <operationId>` 查看输入输出。契约变更后依次运行 `node docs/api/generate.mjs`、`npm run contract:types` 和 `npm run contract:types:check`。详见 `docs/FRONTEND_BACKEND.md`。

## 前端

- 改动前先读 `PRODUCT.md`、`DESIGN.md`、`docs/FRONTEND_DESIGN_GUIDELINES.md` 和 `docs/FRONTEND_PLAYBOOK.md`。布局以 `DESIGN.md` 顶部最新决策为准，旧实现仅供参考。
- 源码在 `frontend/`，静态入口在 `web/`。使用 Vue 3、shadcn-vue 和 Tailwind v4。通用控件只用 `frontend/components/ui/`，MingCute 图标由 `scripts/generate-icons.mjs` 离线生成。
- 颜色和字号只用设计令牌，见 `frontend/styles/tokens.css` 和 `frontend/styles/responsive.css`。领域组件禁用十六进制色值和 `text-[..px]`。
- 业务状态、保存、采用、历史和焦点恢复由 store 管理。遵守 CSP `style-src 'self'`，禁用运行时注入 `<style>` 的组件。
- 用户已否决数字快捷键、宋体或其他衬线正文、多个独立面板按钮、多种底色和常驻快捷键条。原型和计划放在 `.pai/`，不提交。

## 验证与提交

- 前后端改动都要运行 `npm run typecheck` 和 `npm test`。前端另跑 `npm run test:frontend` 和 `npm run test:browser`。
- 交互改动补 Playwright 键盘流程回归，读写页用例写在 `tests/browser/writing.test.mjs`。视觉改动需截图并亲自检查。
- 结构变更先运行 `node scripts/architecture-baseline.mjs --check`，确认差异符合预期后再用 `--write` 更新。
- Android 按 `docs/ANDROID.md` 分别构建标准版和增强版，分别跑单测与 lint。没有正式 HTTPS 域名时只构建调试包。
- 提交信息用英文祈使句，首字母大写，无前缀。禁止强推、`git reset --hard` 以及删除 `.data/` 或任何 `*.sqlite*` 文件。
