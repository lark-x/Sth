# Sth 写作界面设计

## 2026-12-25 v0.1.20 可切换界面密度（紧凑/舒展）+ 全局字号阶梯与布局栅格统一

- **新增可配置「界面密度」偏好（`compact` 紧凑 / `comfortable` 舒展）**：
  - 后端 [web-preferences.ts](src/web-preferences.ts)、冷启动脚本 [boot-theme.js](web/assets/boot-theme.js) 与前端 [reading.ts](frontend/workbench/reading.ts) 同步支持 `density`（默认 `compact`），写入 `html[data-density]` 并跨设备同步。
  - 设置页（`SettingsHome`）与阅读选项弹层（`ReadingOptions`）的「外观」分组内新增 `界面密度` 分段开关（文案 `紧凑 / 舒展`，避免与字体大小「标准」重名）。
- **重建五档字号阶梯与统一空间令牌（[tokens.css](frontend/styles/tokens.css)、[responsive.css](frontend/styles/responsive.css)、[surfaces.css](frontend/styles/surfaces.css)）**：
  - 移动端默认紧凑档：`根标题 26px` > `焦点卡标题 18px` > `正文 16.5px` / `列表主行 15px（font-medium）` > `行内摘要 13px` > `分组眉标 12px（.mobile-section）`；切换「舒展」档同步放大至 `28 / 19 / 17.5 / 16 / 13.5 / 12.5px` 并加宽卡片内边距、行高与组间距。
  - 全站统一 `--card-radius: 18px`（含 `.ios-group` 与 Konsta `.k-list.rounded-3xl`）与移动端 `16px` 水平外边距；分组眉标文字左缘统一与卡片内容区左缘对齐。
- **核心页面做减法与桌面端统一**：
  - `TodayPage`（移动端 & 桌面端）统一采用暖米纸底 + 浮升白卡语法；手机端空态隐藏 `待我过目`，`继续写作` 卡片去掉负边距与书名号对齐三行文字。
  - `BooksPage` 修正 `px-5`→`px-4` 外边距跳动；`RecordsListMobile` 突出陶土色新建按钮；`BooksPage` / `RecordsListMobile` / `ProjectMobileHub` 覆盖 Konsta 默认粗体为 `font-medium` 并接入 `--row-py` 密度行距。
  - `ProjectMobileHub` 移除图标灰底方块并合并底部孤立的「更换封面 / 入口切换」卡；`StoryStep` 调整标题与正文垂直节奏并将手机阅读态「编辑」按钮移至右下角与编辑态「完成」对齐。
  - `StudioShell` 桌面左侧导航轨去掉选中态浅粉底块，改为 `2.5px` 左侧陶土细指示条 + 染色图标文字，与手机端 `MobileTabBar` 视觉语言一致。

## 2026-12-25 v0.1.19 Hugeicons 现代极简图标体系 + 移动端视觉层次与质感精修

- **图标库切换为 Hugeicons（`@iconify-json/hugeicons`）**：卸载 `@iconify-json/f7`，`scripts/generate-solar-icons.mjs` 离线生成 83 个 CSP 安全的 `1.5px` 圆角 squircle 细线图标组件（底栏与侧栏激活态使用 AST 级双色调 `1.8px` + `16%` 暖陶土微填，`task-done-01` 为 `1.9px` 加粗线框，图库收藏保持实心心形）。
- **修复移动端四项视觉层次缺陷**：
  - `RecordsListMobile` 与 `BooksPage`（其他作品）改用 Konsta `#subtitle` / `#text` 插槽渲染次级信息，恢复温润灰石色（`text-ink-3` / `text-ink-2`），修复暗黑色副标题问题。
  - 深色模式 `AtelierSegmented` 激活滑块提升为 `--seg-thumb: #45433d` 与微亮描边，确保「主题 / 字体大小 / 行距」当前选项清晰可辨。
  - `theme.css` 覆写 Konsta `--color-ios-*-glass` 与 `--shadow-ios-*-glass`，`AtelierActionSheet` 收紧为 `!rounded-[22px]` 暖色磨砂浮层，去除塑料高光鼓包质感。
  - `ProjectMobileHub` 主操作按钮由过厚 `large` 调整为 `h-11`、`font-medium`，比例更克制协调。

## 2026-12-25 v0.1.18 Konsta UI v5（iOS）+ Framework7 图标 + 底部导航选中条重做

- **引入 Konsta UI v5（`konsta/vue`）iOS 主题**：全站根部接入 `<k-provider theme="ios" :dark="reader.theme === 'night'">`，同步在 `boot-theme.js` 与 `reading.ts` 切换 `html.dark`；在 `tokens.css` / `responsive.css` 与 `frontend/components/atelier/konsta-colors.ts` 将 Konsta 品牌色与表面色映射到 Claude 暖米纸（`#f5f4ee` / `#ffffff`）与暖炭（`#1c1b18` / `#272622`）及陶土强调色（`#c6613f` / `#cf6a47`），同时保留桌面端 `shadcn-vue` 既有 `--color-primary` 体系不冲突。
- **核心移动控件与页面迁移**：`AtelierActionSheet`（`k-actions` + `k-actions-group` + `k-actions-button`）、`AtelierSwitch`（`k-toggle`）、`AtelierSegmented`（`k-segmented` + `k-segmented-button`）以及 `ProjectMobileHub`、`BooksPage`（手机其他作品）、`RecordsListMobile`、`TodayComposerSheet`、`StoryStep`（手机主操作）统一改用 Konsta iOS 组件。
- **图标体系切换为 Apple SF 风格 Framework7 Icons（`@iconify-json/f7`）**：卸载 `@iconify-json/solar`，`scripts/generate-solar-icons.mjs` 离线生成 83 个 `fill="currentColor"` CSP 安全图标组件（含底栏实心/线框双态）。
- **彻底移除底部导航粉色椭圆**：`MobileTabBar` 选中态改为顶部居中 `2.5px × 28px` 陶土细指示条（CSSOM `translate3d` 弹簧滑动）+ 实心图标 + 加粗陶土文字，干净利落。
- **修复首页「今天」中段纯白断层**：移除 `RouteView.vue` 中 `<TodayPage class="min-h-0 flex-1 bg-paper">` 的强制白底覆盖，让暖米纸 `#f5f4ee` 从顶部状态栏无缝贯穿到底部速记条；任务/设置包装层同步改为 `bg-grouped-bg md:bg-paper`。

## 2026-12-25 v0.1.17 移动端暖纸视觉语言与原生弹层动效精修

- **暖纸底面与浮升白卡（Inverted Warm Parchment Elevation）**：Day 全站移动端底色由刺眼纯白改为 Claude 式暖米纸色 `--canvas: #f5f4ee`（正文读写画布专用温润象牙纸 `--reading-paper: #faf9f5`），内容分组统一为浮升纯白 `.ios-group`（`#ffffff` 配细发丝边与极轻投影），Night 同步校准为暖炭阶调（`#1c1b18` 底 / `#272622` 卡 / `#1f1e1b` 读写纸 / `#cf6a47` 陶土强调）。同步更新 `boot-theme.js`、`manifest.webmanifest`、`index.html` 与 `THEME_META_COLORS`，消除冷启动与顶底栏色差。
- **消灭悬浮双下巴与笨重胶囊**：`MobileTabBar` 重做为全宽贴底磨砂细边原生底栏（顶部 `0.5px` 发丝线、轻量 14px 柔和选中衬底），与「今天」底部单一浮升白岛速记条清晰分层；移除 `.mobile-pill` 与 `MobileBackButton` / `WorkbenchMobileHeader` 的白圆阴影泡泡，顶栏按钮改为无框触控图标并附带按压微缩反馈。
- **真正的原生感 Sheet 与速记弹层动效**：为移动端 `.mobile-sheet` 与 `[data-upper-composer]` 补充独立 GPU `translate3d` 弹簧滑入/滑出关键帧（覆盖桌面 `DialogContent` 原地放大闪现），移动端 `DialogOverlay` 移除全屏实时模糊，动作表取消按钮改为浮升白卡。
- **五大核心页排版与强调色统一**：「今天」补上轻盈日期副行、`待我过目` 空态收拢为单行安静状态、`继续写作` 与「作品概览 Hub」主按钮统一为陶土色（告别粗黑药丸）；`StoryStep` 顶栏改为低调作品名（消除与正文大标题重复），正文读写工具栏与「速记」保存按钮统一陶土主操作；「记录」搜索框改为浮升白胶囊配白圆筛选按钮。

## 2026-12-25 移动端路线 A · 阶段 2–4：原生操作流、功能降级、手势与离线速记（用户拍板）

- **统一底部操作表（`AtelierActionSheet`）**：手机端（`< 64rem`）的记录列表更多菜单、归属范围筛选、注释查找条数与操作、图库 `+` / 相册 / 详情更多菜单、搜索最近访问管理、拍板决定关联及素材画廊筛选全部改为底部 Action Sheet；桌面端保持原有 `DropdownMenu`。
- **「今天」页重构 + 上半区速记弹层（`TodayComposerSheet`）**：手机端移除居中欢迎语与底部常驻输入框，直出「继续写作 → 待我过目（含一键已阅）→ 未编入记录（含一键复制 AI 指令）」；底部固定触发栏点击弹出贴顶上半区速记弹层（`data-upper-composer`，彻底避开 iOS PWA 软键盘遮挡与跳动），选项折叠在弹层内部避免双层弹窗。
- **移动端作品概览 Hub（`ProjectMobileHub`）与干净顶栏**：书架在手机端进入 `/projects/:id?step=hub` 展示封面、进度、「继续写作」主按钮与 6 大模块分组入口；移除原顶栏 `切换作品模块` 下拉框，模块页与正文编辑器统一采用 `< 返回` + 清晰标题。
- **保存统一与手机正文阅读优先**：`/diaries/new` 非空正文接入防抖自动保存与离开自动冲刷（仅在冲突/未确认/仅标题空正文时拦截离开）；手机端 `StoryStep` 打开已有正文默认进入阅读态（轻点正文或底部「编辑」进入编辑态），编辑态底部工具栏提供 `撤销 / 重做 / 版本 / 设定 / 完成`。
- **移动端功能降级与单列对比**：`StoryComparePane` 在手机端改为单列合并行内差异（`unifiedParagraphs`）；`WorldStep` 与 `CastStep` 手机端默认只读概览（`CastStep` 支持「追加一条随手笔记」），重表单收归「在手机上临时编辑 / 完整编辑」且底部固定保存条；`ExportStep` 主推可读导出与摘要卡片，体检清单与 CLI 故事包折叠进「电脑端导出与体检工具」。
- **图库原生手势与 Android 壳融合**：`GalleryDetailView` 标记 `data-pinch-zoom`，支持双指缩放（1x–4x）、缩放后拖拽平移、双击 1x/2.2x 切换、左右滑动切图（`replace` 不污染返回栈）及顶部下拉关闭；新增 `haptics.ts` 并扩展 Android `SthNative` 桥接，同步系统栏主题色/图标亮暗与轻触反馈，软键盘弹起时跳过 `[data-upper-composer]` 的 `scrollIntoView`。
- **冷启动秒开与离线速记队列**：新增 `web/sw.js` 静态外壳缓存（`src/http/static.ts` 对 `/sw.js`、`/index.html` 返回 `no-cache`，绝不拦截 `/api/`、`/mcp`、`/.well-known/`）；新增 IndexedDB `local-cache.ts` 只读 SWR 快照（`today` / `diary:list:default` / `project:list` / `gallery:list:all`，登出与 401 立即清空）；新增 `offline-notes.ts` 仅缓存新建速记（`diary.create`），联网后严格先查 `receipt` 再补交。

## 2026-12-25 移动端路线 A · 阶段 1：导航地基重构（用户拍板）

- **移除左侧滑出抽屉与多层 `scroll-snap` / 边缘滑返黑科技**：彻底删除 `MobileHistory.vue`、`MobileMenuButton.vue`、`MobileStack.vue`、`use-drawer-scroll.ts`、`use-back-scroll.ts`、`use-edge-gesture.ts`、`edge-gesture-helpers.ts`、`scroll-snap-track.ts` 及相关 CSS 轨道；`ios-pwa.ts` 仅保留双指缩放拦截（并为未来看图容器预留 `[data-pinch-zoom]` 豁免），不再拦截屏幕左右 `20px` 单指触摸。
- **单一层级规则与严格根页底栏**：`MobileTabBar`（`今天 / 记录 / 作品 / 图库`）仅在 4 个一级根页（`routeDepthOf(route) === 0` 且未打开搜索/专注/软键盘）显示；进入单条记录、作品、正文、人物、相册、大图、构思、设置或任务等所有二级及详情页立即隐藏底栏，由页面自身单一上下文底栏接管。全站 `.mobile-sheet` 底部弹窗统一贴紧视口底边并避让安全区（键盘弹出时贴键盘上方），彻底消除悬空弹窗与双底栏堆叠。
- **四个一级根页左对齐大标题 + 统一右上角入口**：去掉左上汉堡菜单，使用 `.mobile-root-title` 左对齐标题，右上统一收口高频动作与「设置」圆钮（`MobileSettingsButton`，含 AI 已连接绿点）。
- **迁移原抽屉入口**：移动端全站搜索（`GlobalSearchDialog` embedded）吸收本地「最近访问」分组（支持置顶、修改侧栏名称、按别名搜索、从最近访问移除，空查询直达替换搜索历史条目）；移动端「设置」顶部新增「工作区」分组，收口「任务」与「全站搜索」（从设置进入任务时左上角显示返回箭头回到设置）。
- **确定性切页过渡**：全站移动端二级钻取与跨页跳转统一由 `<Transition>`（`nav-push` / `nav-pop` / `nav-modal-in` / `nav-modal-out`）驱动，离开节点立即 `inert` 与 `aria-hidden="true"`。

## 2026-12-24 Solar Icons 全站迁移与图库图片详情页单层底栏重做（用户拍板）

- **全站图标库切换为 Solar Icons（`Linear` + `Bold Duotone`）**：
  - 卸载 `@heroicons/vue`，引入开发依赖 `@iconify-json/solar`，由 `scripts/generate-solar-icons.mjs` 离线生成零运行时依赖、零内联 `style` 属性（严格满足 CSP `style-src 'self'`）的 `frontend/components/icons/solar.ts`（76 个 `Linear` 细线图标 + 7 个 `Bold Duotone` / `Bold` 激活态图标），并支持 `--check` 校验。
  - 手机底部悬浮胶囊（`MobileTabBar`，图标 `22px`）与桌面左侧导航轨（`StudioShell`）统一使用 `Linear` 未选中 / `Bold Duotone` 双色柔和选中态；桌面侧栏折叠/展开改用 `panel-left-close` / `panel-left-open`。图库收藏心形保留实心 `heart-bold`。
- **图库图片详情页（`/gallery?image=...`）精修为原生照片页单层底栏**：
  - 手机端进入图库子视图（`?compose` / `?image` / `?compare`）统一隐藏 4-Tab `MobileTabBar`（`data-mobile-tabs="hidden"`）。
  - **精简顶栏**：手机端仅保留返回、单行标题与 `...` 更多菜单，释放标题展示宽度；桌面端保留下载/分享/收藏图标。
  - **原生单层底栏**：手机端底部停靠单层操作栏（左侧 44px 收藏/分享/下载图标，右侧 `variant="accent"` 紧凑陶土「继续创作」胶囊按钮，去掉原通栏纯黑条、冗余缩略图与图库图标），兼顾安全区。
  - **统一分组卡片与紧凑相册芯片**：时间旁的「AI 生成 / 导入图片」改为无框浅底胶囊；`作品用途`、`相册` 与 `详细信息` 收拢为同一张圆角分组卡片；相册标签收紧为 `32px` 轻盈胶囊（配透明 `after:-inset-y-1.5` 扩展触控热区），`加入相册` 采用虚线描边同体量胶囊。
- **移动端原生 `scroll-snap` 覆盖式侧栏与零重绘返回手势（方案 1 + 方案 2）**：
  - 手机端侧栏升级为 CSS Grid + `scroll-snap-type: x mandatory` 覆盖式抽屉（`frontend/layouts/use-drawer-scroll.ts`），主页面原地不动、抽屉交由 iOS 原生 `UIScrollView` 合成线程驱动（可跑出原生阻尼与 120Hz 滚动），常驻离屏挂载且无投影溢出；`frontend/lib/ios-pwa.ts` 放行未锁定根页面的左侧 `20px` 边缘滚动，二级页/软键盘/搜索态自动锁定抽屉滚动。
  - `frontend/layouts/use-edge-gesture.ts` 精简为纯二级页右滑返回：去掉 `data-swipe-active` 与模板期 `drawerDragging` 重渲染（拖拽全程零 Vue 响应式重算），`touchstart` 预热底层 `.mobile-stack-list` 纹理，首帧零延迟直写并同帧 `rAF` 合批。
  - 移除独立移动端顶栏（`StudioShell`）与图片详情页顶/底栏（`GalleryDetailView`）的实时 `backdrop-blur-md`，避免滑动返回期间拖拽实时高斯模糊层。

## 2026-12-23 v0.1.7 iOS PWA 原生质感精修与暗色遮罩修复

- **零闪烁冷启动主题预加载**：新增符合 CSP `script-src 'self'` 的外置同步脚本 `web/assets/boot-theme.js`（首屏解析 `sth.reader.v1` 并立即写入 `data-theme` / `data-size` / `data-measure` / `data-spacing`、`data-mobile-surface="grouped"`、`theme-color` 与 `apple-mobile-web-app-status-bar-style`）；`web/manifest.webmanifest` 底色对齐暖纸米白 `#f5f3ec` 与 `#ffffff`，消除冷启动白屏与旧冷灰闪帧。
- **Retina 0.5px 物理发丝线与暗色 `--scrim` 遮罩修复**：`.ios-list` 分隔线在 `2dppx+` 屏幕经 `scaleY(0.5)` 渲染物理发丝线；新增 `--scrim` 语义令牌（浅色 `rgb(28 25 20 / 0.28)` / 深色 `rgb(0 0 0 / 0.60)`）替换 `DialogOverlay` 与 `AlertDialogContent` 中未生效的 `dark:bg-black/55`，修复暗色模式下弹窗遮罩发白问题。
- **全站底部 Sheet 跟手下拉关闭（`useSheetDrag`）**：在 `ModelPickerSheet`、`RecordSheet`、`TodayPage`（速记选项）、`TextModels`、`ReadingOptions`、`MorePage`（最近编辑）统一接入 rAF `translate3d` 跟手下拉手势与 `--ease-spring` 回弹/收起，内层列表滚动未到顶时自动让位。
- **再点当前底栏回顶与左缘返回投影**：在根列表页轻点当前已选底部 Tab 自动平滑滚回顶部；左缘右滑返回时叠加 `workspace-sheet--back-dragging` 投影与 `mobile-back-scrim` 随进度渐淡遮罩。
- **图片创作页（`ArtPage`）全屏原生工作室重做**：进入 `/gallery?compose=...` 时隐藏底部 `MobileTabBar`（`data-mobile-tabs="hidden"`）并切换为 iOS `.mobile-header`（居中标题 + 44px 返回/刷新）；成图采用无框全圆角画布配简洁底部操作条（成功态去掉 `图片结果 [已完成]` 冗余标签）；底部统一收敛为「今天」页同款 `22px` 圆角一体输入卡（顶部内嵌参考图 + `AtelierSegmented` 原图修改/按词重画，底部左下参数胶囊 + `PromptShelf` + 右下 `聊聊` 与陶土主按钮）；参数与整理操作收纳至可下拉关闭的「创作选项」Sheet（无 ComfyUI 时隐藏冗余生图通道），`SaveInspiration` 与 `PromptShelf` 同步升级为简洁圆钮与底部 Sheet。
- **全站文字层次与表面分组重构（Visual Hierarchy & Surface Grouping）**：新增 `frontend/lib/text-preview.ts`（`noteListPreview`），统一提取记录首句主标题与辅助摘要，告别无标题长段文本挤占行高。手机端 `TodayPage` 收起重复标题、展开时紧凑化顶部品牌标、采用暖陶土 `已记下` 胶囊与可旋转箭头分组快捷入口（`待我过目 / 还没编入的记录` 使用柔和分组卡 + Retina 发丝线 + 底部 `全部记录` 出口）；`RecordsPage`、`BooksPage`、`GlobalSearchDialog`、`MorePage`、`LoginScreen`、`CanonTab` 与 `ExportStep` 全面收敛为分组面层、全圆角搜索框与双层主次信息行；`TaskList` / `TaskDetail` 切换至独立 `bg-grouped-bg` 层并改用横滑胶囊筛选；`GalleryPage` 优化头栏/胶囊/详情卡与三个可下拉关闭的底部 Sheet（文案统一 `生图方式 / 生图通道 / 模型路由`）；`CreateDialog`、封面选择弹窗与 `StoryStep` 版本面板统一接入 `useSheetDrag`，`WorkbenchShell` 补齐移动端底部安全区，`theme.css` 补充 Sonner Toast 顶部安全区，`ModelPickerSheet` 厂商筛选芯片限定到当前角色模型池，并清理 `components/ui/` 中未生效的 `dark:` 工具类。

## 2026-12-23 v0.1.6 Magpie 真实生图模型拉取与冗余生图通道收敛

- **拉取全量真实模型并按元数据分类**：`discoverRouterModels` 优先请求 `GET /v1/models?kind=all`（非 401/403 失败时自动回退 `/v1/models`），读取 `kind`、`output_modalities` / `modalities`、`supported_endpoint_types` 与 `display_name`，过滤 `video` / `speech` / `transcription` / `audio` / `embedding` / `rerank` / `moderation` / `realtime` 模型，准确识别全部生图模型及 `image-edit`（`支持改图`）、视觉输入能力。
- **收敛冗余「生图引擎」层与修复自动优先级**：未配置本地 ComfyUI 时，「高级设置」不再显示冗余的「生图通道」单选组，配置了 ComfyUI 时才展示并禁用未配置项；选择路由器生图模型时若当前默认通道为 `comfyui` 则自动切回 `auto`；后端 `auto` 优先级在网页端已配置模型路由时优先走模型路由（文生图与原图编辑均如此）。
- **选择器分类芯片与副标题**：`ModelPickerSheet` 顶部默认聚焦对应类别（生图模式默认 `生图模型 (N)`、通用模式在同时存在两类时默认 `通用模型 (N)`），搜索仍覆盖全部模型；副标题展示去重后的显示名与来源厂商，改图模型标注 `支持改图` 徽标；「模型路由」计数徽标显示 `通用 N · 生图 M`。

## 2026-12-23 v0.1.5 流畅滑动手势、双主题精简与统一「AI 模型」页（用户拍板）

- **GPU 丝滑抽屉与边缘防连滑**：`StudioShell` 与 `MobileHistory` 拖动过程改为非响应式 `requestAnimationFrame` 直接写 DOM `translate3d` 与遮罩 `opacity`，松手统一由 `--ease-spring` 过渡收敛并补齐 `will-change` 与遮罩渐变；`ios-pwa.ts` 在移动端屏幕左右边缘 `20px` 非交互区执行 `touchstart` `preventDefault()` 压制浏览器边缘滑返/前进；四个一级标签（`今天 / 记录 / 作品 / 图库`）切换改用 `replaceState` 保持 depth-0 历史栈平坦，避免无限左滑。
- **删除「阅读」主题，仅保留 `浅色 / 深色`**：移除 `book` 主题色板、`THEME_META_COLORS.book` 与快捷键循环项；历史已存 `theme: "book"` 经 `normalizeReaderValue` 自动无感回落为 `day`（浅色）。
- **合并为单一「AI 模型」页（`/settings/models`，兼容 `/settings/art`）**：顶部统一配置一次模型路由并拉取全量列表，下方通过 `通用模型`（对话、理解、找注释、提示词整理）与 `生图模型`（图像生成与原图编辑）两行直接弹出 `ModelPickerSheet` 搜索式选择器（顶部搜索框 + 自动提取厂商前缀胶囊 + 当前使用置顶 + 分页加载 + 支持直接输入自定义模型名，点选即保存生效）；低频项（生图引擎、接口协议、多连接/OpenRouter 管理、环境变量说明）收纳至「高级设置」折叠区，不再用「文本模型 / 绘图服务」误导多模态模型。

## 2026-12-23 Claude-Atelier 质感升级：定制极简核心图标、原生字体、暖陶土配色与内嵌分组表单（用户拍板）

- **品牌标保留原版蓝色 `S` 折带矢量（`web/assets/app-icon.svg`），全站 UI 图标统一迁移至 `@heroicons/vue`**：应用内（今天页、抽屉、桌面导航轨、登录页）与主屏幕统一沿用原版 `web/assets/app-icon.svg`；彻底移除手写 `frontend/components/icons/CoreIcons.ts` 与 `@phosphor-icons/vue`，全站统一采用 `@heroicons/vue`（`24/outline` 细线常规态 + `24/solid` 实心选中态用于底部标签栏、桌面导航轨及图库收藏心形）。
- **方案 A · 悬浮液态毛玻璃一体胶囊底栏**：`MobileTabBar` 改为悬浮居中圆角毛玻璃胶囊（`--tabbar-glass` + `blur(24px) saturate(185%)` + `--tabbar-border` + `--tabbar-shadow`），移除底部贯穿横杠，选中态采用 CSSOM `translate3d` 滑动柔和陶土高亮胶囊（`--tabbar-active-bg` / `--tabbar-active-shadow`）搭配主题色实心图标与加粗标签；外框高度 `74px` / 矮屏 `62px`（含安全区），`MobileHistory` 抽屉底栏高度同步对齐。
- **精致全圆角分段器与左对齐单选列表**：`AtelierSegmented` 统一收紧为轻盈全圆角胶囊（`xs` 30px / `sm` 34px，去除移动端肥厚 44px 砖块与滑块生硬 `ring-1`）；`绘图引擎`、`模型选择`、`文字模型` 与 `归属作品` 列表移除左侧错位小灰点，状态改为标题旁精致胶囊徽标（`已就绪 / 未配置`），选中行带柔和陶土淡底与右侧实心圆形勾选徽章。
- **原生 Apple 字体优先与暖陶土统一色板**：`--font-sans` 将 `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC"` 提前至 `"Inter Local"` 与 `"Noto Sans SC Variable"` 之前，iOS/macOS 优先使用原生系统字体。Day / Night / Book 全站收敛为温润文学陶土体系（Day `#b85633`、Night `#d97757`、Book `#9a5532`），删除旧冷灰与高亮蓝覆写；危险/错误红 `--brand` 与品牌陶土强调色清晰分离。
- **反转分组抬升与内嵌分隔线（Inset Grouped Elevation）**：新增 `--grouped-bg`、`--grouped-card`、`--sheet-bg`、`--seg-thumb`、`--switch-thumb`、`--switch-off` 令牌以及 `.ios-group`、`.ios-list`、`.ios-list-icon` 样式——Day 下纯白卡片浮于温润米白底面（`#f5f3ec`），Night 下暖炭灰卡片（`#252420`）浮于深炭底面（`#1c1b18`），分隔线精确缩进至文字起点（带图标行 `3.125rem` / 桌面 `3.375rem`）。
- **去框中框表单与无框独立顶栏**：移动端设置首页去掉彩色方底托徽标，改用裸露 `size-5` 细线图标；独立全屏工具层（设置/任务）左上返回/关闭按钮使用无边框 `bare` 触控区；`/settings/art`、`/settings/models`、`/settings/connections` 及各半屏 Sheet 全部采用无边框行内表单与紧凑 `拉取模型` 胶囊按钮；`AtelierSwitch` 升级为白圆点 iOS 胶囊开关，`AtelierSegmented` 滑块使用 `--seg-thumb` 保证暗色下层次清晰。
- **直接内联外观切换（移除 `Aa` 预览弹层）**：设置页「外观」分组改为直接内联的 `主题 / 字体大小 / 行距`（桌面另含 `正文宽度`）分段控件，不再打开半屏弹层；正文/导航轨里的 `ReadingOptions` 同样去掉 3 张 `Aa` 色卡与示例句框，收紧为同样简洁的分段行。
- **移动端软键盘适配、双排速记框与无缝表面色**：软键盘弹出时自动隐藏 `MobileTabBar`、固定紧凑 `48px` `.mobile-header` 并折叠「今天」大欢迎语，轻点空白区可失焦收起键盘（保留 iOS 独立 PWA 聚焦兜底，仅在 `visualViewport` 缩小时锁定 `scrollTo(0, 0)`）；手机端「今天」速记改为全宽双排 `22px` 圆角卡（上排全宽 `Textarea` 配 `enterkeyhint="enter"` 与 `max-h-44`，下排左下 `+` 与可点元数据胶囊、右下 `36px` 圆钮配 `44px` 热区）；移动端 `html, body` 与 `theme-color` 默认统一为 `--paper`，独立设置/任务页经 `data-mobile-surface="grouped"` 切换为 `--grouped-bg`，消除状态栏与键盘边缘色带断层。

## 2026-12-23 Phosphor 图标、原生设置二级页与统一模型路由（用户拍板）

- **全站图标库切换为 `@phosphor-icons/vue`**：淘汰线框后台感的 `@lucide/vue`；底部标签栏与桌面导航轨启用「未选中 `regular` / 选中 `fill`」实心切换，图库收藏同步使用 `fill` 心形；设置页统一采用 `weight="duotone"` 搭配 `size-8 rounded-[10px]` 柔和底托徽标。移除 `theme.css` 中 Lucide `stroke-width` 规则。
- **原生 iOS 设置分层与半屏 Sheet 精修**：「文字模型」（`/settings/models`）与「绘图服务」（`/settings/art`）升级为独立推入式二级全屏页（横向 `nav-push` / `nav-pop` 转场，无底部标签栏，Inset Grouped `--side` 分组卡片）。「绘图服务」合并重复引擎按钮与状态列表为单一 `✓` 勾选列表，隐藏手机端环境变量说明；「主题与排版」「速记选项」「记录弹层」「紧凑文字模型」重做为带抓手、居中标题、发丝分隔线与分组卡片的原生半屏 Sheet。
- **统一 Magpie / OpenAI 兼容模型路由**：新增 `POST /api/web/models/discover` 拉取路由 `/v1/models` 并按命名特征推荐「文本 / 绘图」模型（复用密钥严格绑定同地址）；放宽本机/局域网自托管文本模型以 `cloud` 结尾的限制；`art_router_config` 支持在网页端直接配置免密或带密钥的绘图路由（AES-256-GCM 外置密钥加密，仅同地址复用），支持 `auto | images | chat` 协议（`auto` 仅在 `/images/*` 返回 `404/405/501` 时回退 `/chat/completions`），保留本地 ComfyUI 与环境变量回退兼容。

## 2026-12-23 抽屉接缝对齐与独立工具层（用户反馈）

- **保留停靠式底部标签栏（Docked Tab Bar），修正抽屉接缝**：创作/输入工作台在移动端仍使用停靠式 `MobileTabBar`，避免悬浮胶囊与速记框/编辑工具栏产生双层浮岛冲突。侧栏抽屉 `.mobile-library` 增加 `border-r border-line` 建立垂直边界，底部 `.mobile-library-footer` 高度精确对齐底栏（`61px` / 矮屏 `51px` + `env(safe-area-inset-bottom)`），使两者顶部 `1px` 分隔线连贯成同一水平基线。
- **移动端设置与任务升级为独立全屏工具层**：进入设置（`/settings`、`/settings/connections`）与任务（`/jobs` 及任务详情）时隐藏底部 `MobileTabBar`，采用纵向模态覆层转场（`nav-modal-in` / `nav-modal-out`）；根页顶栏左上角显示关闭按钮 `×`（`关闭设置` / `关闭任务`），子页保持返回 `<`；顶栏附带 `border-b border-line bg-paper` 明确层级边界；通过 `data-mobile-tabs="hidden"`（无动态 `<style>` 注入）让设置页底部弹层直接停靠视口底部并避让安全区。
- **设置页内嵌分组列表（Inset Grouped List）**：移动端设置页各分组统一采用 `--paper` 画布上的 `rounded-2xl bg-side` 分组容器与 `px-4` 行内留白，「连接」「文字模型」「绘图服务」「外观与排版」四行左边缘严格对齐，底部预留 `pb-safe`。

## 2026-12-23 iOS 主屏幕 PWA 限制、设置页与移动导航修正

- **iOS Safari / 添加到主屏幕原生约束**：`viewport` 锁定为 `initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover`，关闭 `format-detection`（telephone/email/address）；移动/粗指针环境下拦截 `gesture*` 与多指 `touchstart` 缩放，全局 `-webkit-text-size-adjust: 100%`、`overflow-x: hidden` 与 `touch-action: manipulation`。导航、顶栏与按钮禁用长按系统菜单与误选，保留输入区、正文和 `.select-all` 正常选择复制。
- **安全区与底栏高度对齐**：全站移动端顶栏（含全站搜索、图片构思、图库详情/对比）统一避让 `env(safe-area-inset-top)`；`--mobile-tab-height` 与 `MobileTabBar`（`60px + 1px` 边框 / 矮屏 `50px + 1px`）严格对齐，消除底部弹窗压边。
- **设置页一致性**：移动端「外观与排版」独立成「外观」分组并显示当前主题与字号摘要；「连接」「文字模型」「绘图服务」「外观与排版」四行左边缘严格对齐，未配置出图供应商时不渲染隐藏节点以消除多余分隔线；「关于」在移动端去卡片化与整页列表风格统一；「绘图服务」弹窗统一使用 `.mobile-sheet` 停靠在底栏上方；连接页替换原生 `<details>` 为 `AtelierDisclosure`，连接命令输入框使用 `text-field`（手机 16px）。
- **手势与路由栈修正**：修复抽屉左滑关闭速度符号反转，左缘返回增加 30% 距离或快速右滑阈值并同步旋屏宽度；刷新后残留 `sthPanel` 状态改用 `replaceState` 收起以免卡死；内部资源链接走 SPA `navigate`，研究子标签切换在列表态使用 `replace`，顶栏断点统一对齐 `64rem`（`md:`）。

## 2026-12-23 版本号与移动端导航修正（用户反馈）

- 页面必须可见当前版本号（如 `v0.1.1`），显示在侧栏品牌旁、设置页「关于 → 版本号」和登录页品牌旁；后端 `/api/health` 同步返回 `version`。每次更新部署前必须递增 `package.json` 与 `package-lock.json` 的版本号。
- 手机底部标签选中态使用图标下方的居中小尺寸圆角底托（48×30，中性色 `ink` 12%）配加粗图标与文字，不用整条贯穿的灰胶囊。设置、任务等辅助页不高亮四个一级标签中的任何一个。
- 手机侧栏宽度为屏宽 80%（上限 320px），配黑色半透明遮罩（最高 0.42）。左缘右滑打开、在抽屉任意位置左滑关闭，跟手拖动配滑动结束后的连续过渡，支持竖向滚动。

## 2026-12-22 手机工作台

### 导航与图库

- 手机常驻「今天、记录、作品、图库」四个等宽图文标签。图库用图片轮廓图标。底栏与底部安全区延续所在页面的底色，键盘弹出时底栏随可视区域上移。
- 一级页点左上角或从左边缘向右滑打开侧栏。主页面、输入区、底栏和安全区一起平移。侧栏底色延伸至自己的安全区。点主页面露出的部分或向左滑收起，收起后恢复主页面操作。详情页左上角返回实际来源，直达时返回对应列表。
- 侧栏提供全站搜索、最近访问和单列的任务入口。每条内容占一行，一次构思对应一条，重开时恢复上次查看的图和对话位置。支持置顶、修改侧栏名称和移除。访问记录和置顶保存在当前浏览器。从搜索结果返回时恢复查询和筛选。
- 侧栏左下齿轮进入设置，右下新建记录。设置收纳外观与排版、文字模型、绘图服务、助手连接、访问入口和退出登录。由侧栏进入设置时返回侧栏，由构思页补配服务时返回原草稿。正文阅读仍可就地调整排版。
- 图库默认两列瀑布流，按本地日期分组。组内从新到旧依次放入较短列，等高时从左开始。按图片比例预留高度，图下显示时分，同分钟多张时补秒。导入图标明导入时间。右上角加号可新建构思或导入图片。
- 点图进入详情。顶栏提供返回、下载原图和分享当前图片。首屏优先显示所点图片、完整时间和来源。下方横滑查看带时间的直接衍生图，通过「全部版本」查看同一构思的其他路线。「详细信息」按需展开感想、实际提示词、绘图方式、服务和参数。底栏上方提供带当前缩略图的「继续创作」。
- 有来源图时，在来源旁提供「对比」。进入后默认左右滑动切换来源图和当前图，显示各自时间。切到「分割线」后，拖动分隔条查看两图同一位置。横滑切图只在对比视图内生效，左侧边缘保留返回手势。退出时回到进入前的图片和浏览位置。
- 下载与分享绑定点按时的图片版本。分享优先发送图片文件，默认仅传画面，移除文件内嵌的提示词、工作流等创作信息。无法分享文件时提供下载。取消分享后停留在原图。
- 对话输入框提供次要动作「聊聊」和主动作「生成」，每条消息独立选择。前者只讨论，后者默认直接生成。打开「设置 → 绘图服务 → 生成前查看提示词」后，主动作改为「查看提示词」，可编辑后生成。输入框回车换行。对话和草稿随选定的图片版本保存。
- 从衍生图、全部版本或对话逐层返回，恢复上一页选中的图和阅读位置。返回瀑布流时恢复筛选、入口图片及它距视口顶部的偏移。浏览旧图期间有新结果，轻提示可查看，保持当前图片位置。
- 在绘图选项中切换单张与多张候选，默认单张。生成后停留在对话。单张完成后更新输入框旁的参考缩略图，多张在一条回复中按提交顺序排列，点图看详情，点「用这张继续」切换参考图。作者已切图、离开或开始写下一轮时，只提示完成。
- 图库提供收藏、相册和筛选。选图后可加入多个相册，明确区分「移出相册」与「移入回收站」。批量管理可选整个构思，显示所选张数和作品引用。回收站支持恢复。
- 图片详细信息支持选取提示词全文或片段存入提示词库。对话输入区的书本按钮可从库中引用。桌面 Web 的「设置 → AI 实验室」提供 Skill 编排、案例、对比评测和自动优化。手机网页与 Android 端隐藏实验室，直接访问也回到设置。

### 记录与作品
- 今天页底部常驻速记，提交后可以直接打开记录。上方可继续写最近一幕，按需展开待过目内容和未编入的记录。作品列表从「作品」进入。
- 作品名称旁切换六个模块。正文顶栏提供目录、专注写作和排版，底部工具提供复制、版本和本幕设定。通过版本面板查看修订、审阅、采用、对比和导出。

- 手机列表优先展示搜索和记录。右上角提供新建和更多操作，筛选由搜索框旁的按钮展开，收起时保留当前条件摘要。编辑页左上返回，右上显示保存状态和更多操作，底部工具随键盘上移并预留正文末行空间。
- 手机单条记录使用独立单行顶栏，提供返回来源、保存状态与更多操作。无标题时直接从正文开始。标题、日期、归属、标签、版本信息、编入情况、交给 AI 与导出放入「记录详情」。底部工具提供复制、「找注释」、条数菜单与「关联」。桌面保留行内属性与操作。
- 选中文字时显示「给选段找注释」。候选在手机底部面板、电脑对话框中按相关性排列。引文在说明之前，出处在说明下方，缺失标题时显示来源域名。单条直接加入，多条勾选后统一加入。收起后可继续编辑并重新打开结果。
- 正文里的 ①②③ 是可点击的注释编号。只展开当前一条，标出对应短语。手机在屏幕下方读注释，给原句保留阅读空间，关闭时回到原阅读位置。无法定位的注释保留在文末。历史修订支持阅读和复制。
- 日常编辑保持纯文本。多个文字模型在「设置」中管理。
- 输入框字号使用 `--text-field` / `text-field`，沿用 `--input-size`。原来的 `text-input` 在生产构建中会生成半透明边框色，导致文字过浅。

## 2026-12-16 v7 Three-Column Rail, Mobile Tab Bar & Redirect Architecture（用户拍板定型）

**本节在保留 v6 现代冷峻极简光学层级与 `--paper` 无边框平面、Book/Night 主题的前提下，建立桌面真三栏空间骨架、移动端方案 B 自适应导航与方向感知动效，并将深链接重定向收敛为服务端单跳直达。**

- **桌面端 Navigation Rail + 自适应二/三列分屏（Navigation Split View）**：
  - **第一列（`60px` Navigation Rail，`[data-studio-rail]`）**：全站常驻全局空间锚点（仅专注写作模式隐藏），固定收拢「今天 / 记录 / 作品 / 任务」四大一级入口与底部全局工具（新建作品、全站搜索 `⌘K`、主题与排版、访问入口切换、AI 状态与设置连接），激活项附带 CSSOM 驱动滑动竖标（遵守 CSP `style-src 'self'`）。
  - **第二列（语境工作栏，可按 `⌘\` 折展）**：作品页展开 `272px` `[data-studio-sidebar]`（顶部作品下拉切换 + 2×3 六模块切换 + `#studio-context-slot` 章节大纲/人物名录）；全部记录页由列表栏接管第二列；今天/任务/设置页自动平滑折起至 `0px`，避免空栏占位。
  - **第三列**：全幅 `--paper` 连续创作画布，作品页保留 48px 上下文融合顶栏。
- **移动端方案 B 底部常驻 Tab Bar（`今天 / 记录 / 作品 / 更多`）与层级钻取让位**：
  - 淘汰全局汉堡左滑抽屉；非深层编辑态下，底部常驻 `.atelier-tabbar` 四等分 Tab（支持按域路由记忆，重复点击当前 Tab 返回顶层列表），「更多」滑出面板收拢任务、设置与连接、AI 状态、入口切换与新建作品。
  - 作品页顶栏下方新增可横滑六模块条（`[data-mobile-project-steps]`），一触切换创作流。
  - **层级钻取隐藏规则（Hide Tab Bar on Push）**：进入单幕正文编辑器、单条记录编辑页、单个人物详情或软键盘弹出时，一级 Tab Bar 顺滑退场，底部交由上下文操作栏，避免双底栏堆叠；返回二级列表后立即复原。
- **方向感知空间编排与无缝叠层转场（消除 `mode="out-in"` 闪烁）**：
  - 路由控制器维护单调导航序号与路径深度，区分 `lateral`（平行交叉淡变 `view-crossfade`）、`push`（右进左退视差 `nav-push`）与 `pop`（左回右退 `nav-pop`）；移除主工作区与作品内页 `<Transition mode="out-in">` 白屏空窗；手机端「目录↔正文」「名单↔详情」「列表↔记录」升级为双向同步滑动栈（`.mobile-stack-*`），全面遵守 `prefers-reduced-motion: reduce`。
- **服务端 302 规范跳转、单跳 `navigation.resolve` 与资源不可变缓存**：
  - 纯路径别名与已鉴权单资源稳定链接（`/drafts/:id` 等，保留 `?revision=` 只读历史不跳转）由服务端直接返回 302 规范地址（含 `sceneId`），远程未登录严禁查库透漏；同步新增 `navigation.resolve` 操作与 `StoryStep` `focusPending` 锁，根治深链接闪跳第 1 幕问题，并为带哈希的 `/vue/*` 构建产物启用 `public, max-age=31536000, immutable` 强缓存。

## 历史参考：2026-12-16 v6 Modern Minimal Client Overhaul

**本节在保留 v4/v5 单一动态语境侧栏与 Book/Night 主题的前提下，重构界面空间骨架与光学字号层级，消除“灰底套白框”的网页模板感，转向 Apple Notes / Linear / Ulysses 式一体无缝桌面客户端架构。**

- **修复 `<Input>` / `<Textarea>` 字号冲突 Bug 与英雄标题尺度**：
  - 根治 `Input.vue` / `Textarea.vue` 中 `sm:text-ui` 覆盖上层 `text-title` 的 `tailwind-merge` 冲突：在 `frontend/lib/utils.ts` 注册 `'input'` 字号组并引入 `--text-input`（桌面 `13px` / `< 40rem` 移动 `16px`），让桌面端无边框可编辑大标题（`--text-title` 30px desktop / 24px mobile、`.page-title` 26px desktop / 22px mobile、`--text-head` 16px、`--text-body` 16.5px / 1.88）真正建立起清晰视觉落差。
- **桌面单一 48px 顶栏 + 全幅 `--paper` 无边框创作平面**：
  - `StudioShell` 桌面端采用 48px 单行上下文顶栏，正文页（`StoryStep`）顶部工具条通过 Vue `Teleport` 直接注入 `#studio-header-slot`，取消第二条浮岛横栏；全站工作区由“灰底堆白卡”转为全幅通栏 `--paper` 配合 `bg-canvas` 可折起左侧导航轨与发丝分隔线。
- **现代冷峻极简浅色调与紧凑上传控件**：
  - Day 主题升级为纯净 `#ffffff` 纸面、`#f6f7f9` 辅助井、`#0f1115` 深墨字与 `#2457e5` 克制强调蓝（同时完整保留 Day `--canvas: #f4f4f7`、Book `#efe9de` 与 Night `#0b0c10`）。`AssetPickerUpload` 新增 `compact` 模式收敛角色/世界设定页大段上传说明。
- **移动端原生停靠式 `.atelier-tabbar` 与可感知微动效**：
  - 移动端底部由悬浮胶囊改为 `flex-none` 视口停靠式磨砂栏（`.atelier-tabbar`，覆盖主导航及正文页手机工具条），彻底消除卡片与正文末行遮挡问题。
  - 新增桌面侧栏 240ms 宽/透明度平滑折叠（`.atelier-sidebar-rail`）、打字专注隐去顶栏控件（`.story-chrome-quiet`）、列表行悬停操作显现（`.row-actions-reveal`）及移动端列表/详情 `.pane-slide-in-right` / `.pane-slide-in-left` 转场（均受 `prefers-reduced-motion` 保护）。

## 历史参考：2026-12-15 v5 Literary Atelier × Native Craft

**本节在保留 v4 桌面单一动态语境侧栏与三主题底色体系的前提下，引入客户端级光学字体尺度、材质层级与阻尼物理动效，使 Web 与移动端呈现出温润、可信的文学桌面工坊质感，而不简单照搬通用系统模板。**

- **自托管 Inter + 双轨光学字号系统**：
  - 本地集成 `@fontsource-variable/inter`（Vite 离线打包 `.woff2`，声明 `"Inter Local"`），搭配 `"SF Pro Text", "Segoe UI Variable", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI"`，确保 Windows / macOS / 移动端拥有统一锐利的西文数字与中文混排表现，同时零外链依赖与零 CSP 放宽。
  - **控制面与阅读面双轨解耦**：控件层收紧为光学客户端比例（`--text-cap` 11px、`--text-meta` 12px、`--text-ui` 桌面 13px / `< 40rem` 移动 14px、`--text-row` 14px、`--text-excerpt` 12.5px、`--text-head` 15.5px、`.page-title` 22px、`--text-title` 桌面 26px / 移动 22px）；正文保持文学书页呼吸感（`--text-body` 默认 16.5px / 行高 1.85，配合 `data-size` 的 `small` 15.5px / `large` 20px / `xl` 23px）。
- **材质分层与原生精工控件（`frontend/components/atelier/`）**：
  - 引入 `.atelier-surface-group`（发丝细边框分组卡与列表容器）、`.atelier-dock`（高饱和磨砂底栏，桌面与手机端 `pb-32` 净空防止内容粘连）、以及带微弱顶部高光梯度与按压回弹的按钮材质（`.atelier-btn-primary` / `.atelier-btn-outline` / `.atelier-btn-accent`）。
  - 全站淘汰浏览器原生 `<details>`、`<select>` 与 `<input type="checkbox">`，统一由 `AtelierDisclosure`（CSS `grid-template-rows` 顺滑展开且支持表单 `@invalid.capture` 自动揭露）、`AtelierCheckbox`、`AtelierSwitch`、`AtelierSegmented`（CSSOM `translate3d` 滑动激活滑块，遵守 `style-src 'self'`）和 `AtelierSelect`（基于 Reka `DropdownMenu`）承接。
- **阻尼物理学动效与无缝转场**：
  - 定义 `--ease-out-expo`、`--ease-spring` 与 `--ease-press`，以 Vue `<Transition>` 驱动主路由视图切换（`view-fade`）、桌面侧抽屉（`drawer-left` / `drawer-right`）、移动端底部面板（`sheet-up`）、内联表单揭露（`inline-reveal`）及复制/状态反馈（`icon-pop`）；主题切换通过 `html.theme-transitioning` 触发 260ms 色彩平滑过渡，全面遵循 `prefers-reduced-motion: reduce`。
- **卡片交互克制与聚焦编辑**：
  - 首页「我的作品」与画廊卡片移除底部冗余独立黑块按钮，整卡直接可点并附带书脊微倾与矢量图标导引，仅保留「继续阅读」上下文捷径；人物与设定页将英雄标题合入单行无边框直接编辑框并消除层层嵌套框；碎片工作室将关联线索与状态筛查归拢到清晰单行操作条。

## 历史参考：2026-12-12 Apple Atelier (v4) 苹果原生精工工作台

**本节在保留 `PRODUCT.md` 核心循环与共享操作契约的前提下，将工作室界面从“线框后台双侧栏”重构为经过双端原型验证的 Apple Atelier（苹果原生精工风）工作台。**

- **三层景深系统与主题质感**：
  - **层级一 · 柔润底板（`--canvas`）**：作为全站承托层（Day `#f4f4f7`、Book 暖亚麻 `#efe9de`、Night 深岩黑 `#0b0c10`），彻底替代全屏纯白拼接感。
  - **层级二 · 浮升纸面与组卡（`--paper` / `.atelier-card`）**：大圆角（`rounded-3xl` / `rounded-2xl`）与环境微阴影承载创作正文、速记框、书架作品与分组设定卡；正文继续保持无衬线清晰排版（`.prose-sth`）。
  - **层级三 · 毛玻璃导航与浮岛胶囊（`.atelier-glass` / `.atelier-pill`）**：半透明模糊侧栏、正文悬浮控制条与手机底部胶囊均带柔和背景模糊与高光细描边，配合各主题单一强调色（Day 社论靛蓝 `#2f5bea` / Book 暖赭陶 `#9a5532` / Night 星辉蓝 `#6f97ff`），去掉默认黑块按钮与表格线框感。
- **彻底消灭桌面双侧栏（单一动态语境侧栏）**：
  - 桌面端（`>= 64rem`）全站只保留 **一条** `w-64` 毛玻璃左侧栏（`StudioShell`）。在「今天」承接全局导航与书架；进入作品后，同一条侧栏无缝切换为「返回今天 + 作品切换 + 6 模块双列紧凑开关」，并将「章节大纲」或「人物与地点名录」通过 Vue `Teleport` 直接嵌入同一侧栏下半区（`#studio-context-slot`），保证右侧写作区拥有整洁单一条悬浮玻璃胶囊工具栏与居中纸面，绝不再出现“侧栏旁再叠第二条侧栏”。
- **手机端原生单行顶栏 + 底部浮岛与 Sheet 抽屉**：
  - 窄屏（`< 64rem`）顶部严格保持 **1 行简洁顶栏**（`≡` 菜单 + 品牌 `S` + 当前标题 + 搜索/排版/AI 连接状态图标，保留 `pt-safe safe-top-base-3` 安全区与 `>= 44×44` 触控热区）。
  - 在作品「章节与正文」中隐藏多层工具条，将 80% 以上垂直视口留给正文；章节切换、版本对比、采用定稿与本幕设定全部收拢至底部悬浮毛玻璃胶囊与滑升式半屏 Sheet（`atelier-sheet`）。

## 历史方案（与 v4 冲突处以 v4 为准）

### 2026-12-12 Studio v3 现代文档工作台（用户拍板）

**本节取代旧版多行顶栏、①②③ 步骤条、作品封面横幅与白框表单卡片布局；`PRODUCT.md` 的创作循环、编辑归属与所有业务功能及工程底线保持不变。**

- **统一双区骨架（Craft / Notion / Linear 风格）**：
  - 左侧可折叠全局导航树（`--side`）：包含品牌入口、全站搜索（`⌘K`）、常用入口（今天 / 全部记录 / 任务）、可展开作品树（每部作品下按 章节与正文 / 人物与地点 / 世界与画风 / 拍板与事实 / 素材画廊 / 导出 切换，去除 `①②③④⑤⑥` 序号和「下一步」向导按钮），底部集中收纳 AI 连接状态、设置与连接、主题与排版入口。
  - 右侧无边框大画布（`--paper`）：仅保留一行紧凑上下文顶栏（移动端/折叠侧栏开关 + 面包屑 + 作品封面/AI 动态快捷入口），把尽量多的垂直空间留给阅读和创作；专注写作模式隐藏整条左侧导航树与顶栏。
  - 窄屏（`< 64rem`）收起常驻侧栏，通过顶栏左上角菜单打开左滑抽屉切换作品与页面，保留完整 `>= 44px` 触控热区。
- **去表单化与视觉色调**：
  - 全站升级为更纯净利落的中性纸墨阶调：Day 采用纯净白纸面（`#ffffff`）配微暖浅灰侧栏（`#f7f7f5`）和深炭墨字（`#18181b`）；Night 采用高对比墨黑界面（`#141517` / `#0f1012`）；Book 保持温润书纸质感。
  - 文本域统一关闭右下角拖拽斜线（`resize-none`）；「世界与画风」「人物与地点」「章节与正文」去掉大块嵌套白框与向导步骤感，采用大留白排版、发丝细分隔线与轻量柔和底色区块承载编辑区；人物名单列表固定清晰头像占位与单行标题，避免图文裁切。

### 早期试用样板（历史参考）

- 登录页与「今天」共用一幅轻量的港湾矢量插画。暖白纸面承载文字，深蓝墨色用于标题和主操作，灰蓝用于辅助区域。插画的落日色只用于装饰。
- 首页在 64rem 及以上把作品列在右侧。窄屏按速记、待我过目、未编入记录、我的作品顺序排列。
- 作品页以底线和字重标记当前标签。章节目录放在正文纸面之外，版本与采用状态放在正文上方，导出等次要操作放在下方。
- 手机六个作品标签固定在底部，保留完整的无障碍名称。专注模式隐藏作品顶栏、封面与章节目录，保留保存状态、排版与退出操作。
- 阅读偏好提供浅色、深色、阅读三种主题。主题变量随文档根节点切换，弹窗继承同一套颜色。字号、行距和正文宽度独立设置。
- 颜色和字号以 `frontend/theme.css` 为准。正文继续使用无衬线字体，保留键盘焦点与触摸尺寸。

## 2026-12-11 产品定位与页面结构（用户拍板）

**定位、首页和导航以本节和 `PRODUCT.md` 为准**，替代 12-07 节中的产品定位、首页内容、常驻五步栏和「更多工具」几条。12-07 节的按钮层级、卡片、所见即所得直改、视觉取值和工程底线继续有效。实际进度见 `PRODUCT.md`。

- AI 助手写正文主体；作者在电脑和手机网页上都能直接修改。每份内容和每个修订都显示最后编辑者（「我」或助手名称）与时间，不区分设备，不做段落级归属。
- 日记和随手记合并为「记录」，标题与日期可选。
- 首页「今天」从上到下：速记框 → 待我过目 → 还没编入的记录 → 我的作品。手机首屏可见速记框。
- 作品页标签：世界与画风 → 人物与地点 → 章节与正文 → 拍板与事实 → 素材画廊 → 导出。资产馆成为「素材画廊」标签；分步审阅台并入标签顺序，不再单独放在「更多工具」里。
- 「章节与正文」默认显示采用稿，打开即可修改，旁边标明最后编辑者；候选稿与比稿在这里展开。
- 全局入口只保留搜索、全部记录、任务、设置与连接。旧类型页面不进导航，旧地址跳转到新位置。
- 首页和作品顶栏的 AI 助手连接状态保持可见（沿用 12-07）。

## 2026-12-07 v2 审阅工作台更新（用户拍板；定位与导航已由 2026-12-11 节替代）

**本节的视觉、控件和工程规则仍是当前设计权威；定位、首页和导航以 2026-12-11 节为准。** 下文旧版读写页记录及通用 playbook 中与本节冲突的布局、导航和控件限制只作为历史参考；不再执行“纯 ghost 按钮、禁止卡片、只能用图标工具栏、先切编辑态才能修改”的限制。此处记录批准方向，不代表 v2 页面已经实现或通过验收。

**产品定位：AI 对话驱动创作，网页是以作品为中心的审阅与素材工作台（Project-Centered Review & Asset Workbench）。** 作者在 Hermes / Codex / Antigravity 中讨论并写入设定、角色、剧情与提案，在网页里审阅成果、上传参考素材、直接微调文字、确认 AI 提案、定稿采用并检查导出。网页与 AI 客户端继续共用后端操作及版本化内容。

- 首页展示作品、作品进度和待确认提案；进入作品后，所有步骤在同一个作品上下文内切换，不跳到全站角色或实体列表。
- 顶部常驻清晰的五步工作流栏：**① 世界与画风 → ② 角色与地点 → ③ 章节与故事 → ④ 拍板与事实 → ⑤ 检查与导出**。步骤使用中文名称，当前步骤可辨识，窄屏仍能找到当前步骤与下一步。
- 首页及作品顶栏可见 **AI 助手连接状态**，如「AI 已连接 (N)」或「未连接 AI · 点此配对」，可进入连接码与开场提示词入口。
- 日记、资料库、外部研究、插画与生成任务、生成模板、系统设置收进侧栏底部可折叠的 **「更多工具」**；保留原有 URL 与后端能力。

视觉保留两种暖白纸面 `--side` / `--paper`、三档墨色、细分隔线 `--line` 与唯一强调色 `--brand`，全站使用无衬线字体。普通主动作采用深墨色；强调色继续服务于未保存、失败和需要风险提示的确认，不取代按钮层级。

| 层级 | 统一样式与规则 | 典型动作 |
| --- | --- | --- |
| 主按钮 `default` | `--primary: var(--ink)`、`--primary-foreground: var(--paper)`，深墨实心底与暖白字；每屏 1–2 个 | 新建作品、保存修改、定稿采用、确认生效、上传参考图、生成连接码 |
| 次按钮 `outline` | `border border-input bg-paper text-ink`，清晰细框，`hover:bg-sel-paper`，不靠阴影识别边界 | 新建章节、对比版本、从素材库选图、下一步 |
| 弱按钮 `ghost` | 文字按钮，hover 使用中性选中底色，保留键盘焦点 | 返回、取消、展开更多 |
| 结构化审阅卡片 | `rounded-lg border border-line bg-paper`，分区标题与适当留白，无装饰阴影 | 作品档案、视觉参考、角色与地点资料、AI 提案、检查与导出 |

卡片是正式允许的内容分组方式，按任务组织相关信息；文本列表与连续正文仍保留适合阅读的排版。`--card` / `--card-foreground` 映射到 `--paper` / `--ink`，`--border` 映射到 `--line`；控件用更清晰的 `--input` 细框，在 paper 与 side 上均要可辨识。

**所见即所得直改**：角色与实体卡片直接展示有标签、可聚焦的输入区，不分“阅读 / 编辑”两种模式，不让作者猜点击位置；正文打开即可写，保留清楚的可写边界、占位提示与保存状态。角色 / 实体的修改通过显式「保存修改」提交，正文按既有自动保存契约提交，历史修订及生成中内容仍明确只读。不得把内部 entries、blocks、role 等结构变成用户必经操作。

**工程底线不变**：颜色和字号只用 `frontend/theme.css` token，`.vue` 中不写硬编码十六进制色值或 `text-[..px]`。通用控件复用 shadcn-vue；严格保持 CSP `style-src 'self'`，不引入运行时注入 `<style>` 的组件或放宽 CSP。保存回执、`expectedRevision`、冲突保留草稿、采用确认、焦点恢复与手机触控要求继续适用。v2 页面验收必须核对本节的导航、按钮层级、卡片边界与直接编辑，不能以旧版样板或通过类型检查代替。

## 旧版读写页记录（2026-11-28，历史参考）

以下记录前一轮设计依据与验收要求，冲突项以顶部 v2 更新为准。旧轮次进度与所有权见[全站执行记录](docs/COHESIVE_UI_EXECUTION.md)，实际发布身份仍以[交付验收](docs/ACCEPTANCE.md)为准。既有历史验收不代表 v2 设计已完成。

## 产品与界面目标

Sth 是作者与多个 AI 助手共用的创作工作区。作者在助手里提出想法，在网页里读稿、改稿、选择版本并核对依据。日记、长篇、角色与资料通过同一份版本化内容连接起来。

网页需要让作者迅速判断自己在哪本书、哪一章、哪份稿件里，然后持续阅读和写作。界面以正文为视觉中心，导航、版本、采用状态和依据在需要的位置提供。

## 参考及其用途

2026-11-28 已检索并打开以下官方产品界面，下载原始截图逐张核对。参考关系落实到具体屏幕与交互。

| 参考 | 已核对的依据 | 在 Sth 落实的内容 |
| --- | --- | --- |
| Ulysses，主要参考 | Mac 与 iPhone 官方截图，Library、Sheet List、Editor 说明 | 借鉴三栏结构与选中层级语言（色值、宽度为 Sth 自定，非 Ulysses 实测值）、真实文稿摘要、工具栏克制风格、正文空间、逐屏移动导航 |
| iA Writer，正文参考 | Quick Tour 中 Editor 与 Library 的实际界面 | 正文行宽（字符数口径）、较轻的周边控件、可收起的导航和专注阅读 |
| Outline，Web 项目参考 | 官网文档界面及公开的 theme、Sidebar、DocumentBreadcrumb、Button 实现 | 间距变量与字体族（字号为 Sth 自定，Outline 无 fontSize 变量）、文档导航、工具栏、菜单、加载与保存反馈 |
| Novelcrafter，场景依据参考 | 官方 Adding Codex entries as scene context | 当前场景选择人物与资料，写作前看清本次使用的内容 |

> 2026-11-29 核实更新（副手核查）：实测 Ulysses 官方截图像素取样为一灰两白（Library `#EDEDED`、Sheet List/Editor `#FFFFFF`），两侧栏基本等宽；本文件原先的两档灰与 224/272 不等宽均为 Sth 自定，非来自 Ulysses 实测。iA Writer 设置中没有行高/段距项，仅有缩进与固定行宽（64/72/80 字符）选项，原"段距"参考已删除，不作为调值依据。Outline `shared/styles/theme.ts` 证实 spacing 与字体族变量存在，但全文无 fontSize 变量，字号在组件硬编码，Sth 的字号变量体系为自建。Ulysses 现行官方截图已是 39/42 版（Liquid Glass 视觉、浮动玻璃工具栏），早期"紧凑工具栏"描述的形态已过时，仅底色判断仍成立。"采用稿/候选稿"的摘要语义是 Sth 原创，Ulysses 没有对应概念，不作为视觉验收参照。

[Ulysses 官方截图](https://www.ulysses.app/press/media/) · [Ulysses 界面导览](https://help.ulysses.app/en_US/first-steps-library-editor) · [iA Writer 导览](https://ia.net/writer/how-to/quick-tour) · [Outline 项目](https://github.com/outline/outline) · [Novelcrafter 场景上下文](https://www.novelcrafter.com/courses/codex-cookbook/codex-scenes)

Outline 使用 React。Sth 继续用现有 Vue 3 与业务接口实现这些界面规则。具体可研究其统一主题、文档路径和侧栏组件之间的关系。[主题实现](https://github.com/outline/outline/blob/main/shared/styles/theme.ts) · [文档路径](https://github.com/outline/outline/blob/main/app/components/DocumentBreadcrumb.tsx) · [侧栏实现](https://github.com/outline/outline/tree/main/app/components/Sidebar)

## 改造前的问题

1. 旧主题由 `web/assets/notebook.css`、`frontend/styles.css` 和域样式共同传播。文稿框架局部改为白底后，按钮、选中、焦点和次要文字仍继承绿色。
2. 首页与资料管理采用旧式导航和表单，文稿页使用另一套三栏布局。字体、控件大小、对齐与页面密度需要统一。
3. 当前截图中，多条场景摘要重复“打开场景查看候选稿或开始写作”。全库预览时左栏还会突出预览稿所属作品，容易与中栏“全部文稿”的范围混淆。
4. 读稿首屏同时出现大标题、稿件下拉、版本下拉和状态。依据、来源和历史又在正文下反复占位，正文的视觉权重不足。
5. 手机首页的顶栏与速记表单占去大半屏，资料页的筛选也遮住首条内容。依据空态仍暴露组稿关联流程，作者需要先理解内部概念。

## 视觉方向

全站复用同一个 `ManuscriptFrame` 与 `LibraryPanels` 实例。资料库依次提供最近写过、日记、全部文稿、作品树、角色与资料；任务和设置固定在底部。读稿采用资料库／文稿列表／正文三栏；首页、角色、资料和设置仅隐藏中栏，保留相同导航与树的展开状态。手机显示单个 pane，辅助页从顶栏打开资料库，用“返回当前页面”或 Esc 恢复原页面位置；这次临时展开不增加浏览器历史条目。

控件全面采用 shadcn-vue（用户 2026-11-29 确认）：组件源码由 shadcn-vue CLI 复制进项目，底层为 Reka UI，样式使用 Tailwind CSS v4，图标通过 `@lucide/vue` 按名引入。按钮、徽标、卡片、标签页、提示、对话框、确认框、命令面板（Ctrl K）、消息提示、滚动区、分栏等通用控件一律使用组件库，不在领域代码里手写同类控件。主题只有一套：组件库约定的语义变量（`--background`、`--primary`、`--border` 等）映射到 Sth 的两种底色、三档文字色、选中灰和唯一强调色，集中定义在一个主题 CSS 文件中，领域样式只保留布局与任务特有表达。路由和业务状态由各自模块负责，组件不承担保存、采用、历史或焦点恢复。原「不引入 Tailwind」的约定作废。原型工程见 `.pai/temp/proto`。

旧版桌面资料库宽 236px，文稿列表宽 300px，本稿面板宽 340px；手机触控目标至少 44px。文稿列表每行放标题、两行摘录和至多一个浅色标签（未保存、生成中、采用稿、素材），字数、修订号、时间按需查看。v2 常显保存状态与「定稿采用」主按钮，「对比版本」用描边次按钮，低频动作再收进菜单；本幕设定使用「出场角色与地点」「AI 写稿与依据」「字数与修订」三个中文页签，结构化内容允许细框卡片分组。图标按钮必须有可访问名称与 Tooltip。不设底部快捷键条，按 ? 打开键盘说明。

底色只有两种暖白（用户 2026-11-29 确认，v2 保留）：侧栏与辅助区用 side，正文与卡片用 paper。强调色只有一种，用于未保存、失败和需要风险提示的确认；「保存修改」「定稿采用」等常规主动作使用 default 深墨按钮。选中态一律用灰底，不加彩色边条。全站只用无衬线字体，正文不用宋体（用户 2026-11-29 确认）。

当前主题取值如下。

| 用途 | 变量 | 取值 |
| --- | --- | --- |
| 资料库、本稿面板 | `--side` | `#f1f4f5` |
| 文稿列表、正文 | `--paper` | `#fffefa` |
| 主文字 | `--ink` | `#203747` |
| 次要文字 | `--ink-2` | `#50616b` |
| 弱文字、分节标题 | `--ink-3` | `#65747d` |
| 分隔线 | `--line` | `#dde3e5` |
| 选中（侧栏 / 纸面；当前栏用 strong 档） | `--sel-side` `--sel-side-strong` `--sel-paper` `--sel-paper-strong` | `#e4eaed` `#d4dfe4` `#eff3f4` `#dfe8ec` |
| 浅色标签底 | `--chip` | `#e9eef0` |
| 正文判断引用下划线 | `--mark` | `#e2eaed` |
| 唯一强调色 | `--brand` | `#b4462a` |
| 键盘焦点 | `--ring` | `#57778c`，2px 半透明圈 |

字号只用这几档 token：`text-cap` 11px（分节标题）、`text-meta` 12px、`text-ui` 14px、`text-row` 15px（列表标题）、`text-head` 20px（栏标题）、`text-title` 32px（正文标题）、`text-body` 17px / 1.9 倍行高（正文）。字体栈为 Noto Sans SC、PingFang SC、Microsoft YaHei UI、system-ui。正文行宽 36em，段距 1.1em，不首行缩进。

普通列表、设置与管理页标题统一使用 `--page-title-size`（24px）和 `--page-title-leading`（1.4），字重 600。正文标题仍按阅读层级处理；手机字段至少 16px。领域普通链接规则不得覆盖 `.ui-button` 的颜色。共享输入类型过滤使用 `:where()`，防止排除 checkbox 等条件意外提高 textarea 和 select 的优先级；正文与速记可据此设置自己的高度和字体。

品牌保留 Sth 名称，字标、图标与工具栏采用同一套中性表达。按钮统一尺寸、字重和状态。桌面控制在紧凑行内，手机操作保留足够触控面积。

## 书库、列表与编辑器

桌面以资料库（236px）、文稿列表（300px）、正文、本稿面板（340px）四栏呈现，本稿面板可收起。平板优先显示列表和正文，手机按资料库、列表、正文逐级进入。断点只用 `40rem`、`64rem`、`80rem`、`96rem`，具体规则见 `docs/FRONTEND_DESIGN_GUIDELINES.md`「令牌」。

- 资料库按最近写过、日记、作品组织。展开作品后显示章节、未编入章节、角色与资料。任务和设置放在次要位置。
- 列表标题、计数和当前导航必须表达同一范围。全库预览显示全库选中状态，作品和章节范围在选择后明确切换。
- 一幕在列表中占一行。摘要显示可辨识的原文，并说明来自采用稿还是候选稿。无稿场景使用已有梗概、时间或地点。搜索与排序置于轻量工具栏，操作时展开。
- 正文上方只有一层主要工具栏，常显当前修订和采用状态，以“稿件与版本”展开切稿及版本选择。完整稿名只在正文标题常显一次，菜单保留完整身份；桌面显示作品与章节路径，手机路径放入版本菜单。历史稿在进入时可辨识，编辑历史稿时说明将创建新修订。当前选中、最新候选与章节采用稿各有明确表达。
- 明确采用某版稿件后更新章节采用记录。切稿与版本浏览时保留未保存内容、列表选择和正文位置。
- 比稿时正文区并排显示两份候选，本稿面板收起，资料库和文稿列表保留（列表用 Shift+↑↓ 换另一份）。窄于 `64rem` 时只显示正文区，主动打开资料库时以浮层盖在正文上。Esc 退出比稿后恢复读稿布局，不改作者的专注偏好。手机仍使用同段左右切换。
- 空场景呈现可直接开始写作的纸面和必要的入口。章内新建默认归入当前章，创建后直接落笔。作品范围需要先选章或建章。保存与编排冲突时保留新稿，重试沿用同一场景并核对最新章节，避免重复创建。本轮已实现该路径，并覆盖响应丢失、离页、并发选章及刷新恢复。

## 本次依据与 AI 交接

依据面板由正文工具栏打开。优先呈现可读的原文、人物条目和作者确认的决定，再显示来源名称与版本，详细组稿记录和完整提示词按需展开。

显示的依据必须符合现有明确关联，并跟随正在阅读的稿件修订。普通助手草稿、手写稿以及旧记录可能没有确认关联，空态简短说明当前情况。作者主动准备新稿时再进入选择与关联操作，当前可用资料与历史稿实际依据分别有明确入口。

桌面打开右侧依据后按可读宽度收起书库或列表。手机使用全屏面板，标题和关闭动作常驻。关闭后恢复正文选段、滚动和焦点。来自 Hermes、Codex、Antigravity 的链接仍定位同一文稿 ID、版本及明确记录的选段。

## 手机与其余页面

- 首页的速记入口和首条最近编辑在 390px 首屏内同时可见。日期与品牌降低视觉权重。
- 正文首屏优先显示目标句及前后文，工具栏包括返回、编辑、依据和更多。切稿与版本选择按需展开。
- 资料与角色从作品上下文进入，列表先显示内容，筛选按需展开。归档会话、作者资料和引用材料通过明确的内容类型与搜索条件查找。
- 手机资料列表的范围与计数独立一行，筛选、类型和工作区位于下一行，避免作品名被工具挤成竖排。浮层锚定完整工具区，关闭时不保留可交互或越界内容。
- 作品管理、章节编排、配置、任务、媒体、设置和旧页面承接入口使用同一套导航、字体、菜单、按钮与状态规则。

## 交付顺序与验收

本轮先完成六组真实页面样板，再抽取经真实消费者验证的公共模式，随后覆盖全部领域。首页日记、目录读写、比稿依据采用、角色资料、设置任务、旧章节页面均在样板范围。使用四类页面组织：阅读写作、集合列表、详情审阅、设置任务。相同任务共用结构，不把所有页面套进同一种卡片布局。

控件 default/outline/secondary/ghost/danger 区分主次与风险；桌面普通高度 40px、紧凑 36px，手机和粗指针至少 44px。忙碌反馈保留标签和尺寸，失败提示靠近原操作。禁用、焦点、按下、加载和错误都是必须设计的状态。原生表单、链接、键盘和读屏语义保留。

动效围绕状态变化：控件颜色 120ms、菜单 180ms、面板约 240ms。手机导航反映层级方向，编辑器只轻淡入，避免变换正文祖先影响固定依据面板和选段。菜单依赖 Reka presence，依据组件独立处理展示退场；动画不拥有保存、采用、历史、滚动锁或焦点恢复。减少动态直接切换，快速反向、卸载和断点变化可随时取消。原生旧页 dialog 使用渐进增强，缺少 display/overlay 离散过渡的浏览器立即关闭。

页面正文保留真实长文；资料标题与摘要可以分层截断但完整原始内容必须可访问。严格区分选中、最新、采用，以及历史确认依据、当前可用资料、下一稿准备。不能用单一“已保存”掩盖本地草稿或未知回执。

1. 使用同一中文长稿、日记、多章三稿样例，给出桌面、平板和手机的高保真页面样稿。参考截图与 Sth 当前图并排核对，记录具体差距及处理结果。
2. 建立统一的颜色、字体、间距、图标与控件变量，再实现资料库、文稿列表、读写工具栏和正文。
3. 完成长篇比稿、采用、历史、IF 与依据面板，将稿件身份和上下文贯穿整条路径。
4. 统一首页和其余业务页面，逐条核对从作品进入角色、资料、编排、任务后返回原稿的体验。
5. 在同一提交上完成视觉与操作验收，记录每项状态，再更新安装包及本机部署。

执行采用[迭代计划中的模型与工作流程](docs/WORKSPACE_ITERATION.md#本轮工作流程)，模型优先级、并发和临时调用失败均以该处为权威记录。共享设计与接口明确后再并行，主代理在整合构建上独立验收。

视觉验收使用 1280×800、768×1024、390×844、320×640。主代理亲自查看完整中文正文、候选切换、历史提示、采用状态、比稿、非空依据、空态、保存冲突与恢复截图。首页和表单也使用相同设计规则。

视觉验收记录正文空间、导航范围、摘要可辨识度、字体实际呈现、控件一致性与跨页连续性。操作验收记录读写、版本、来源、返回和恢复。两项均达到本文件要求后，前端阶段才可标记完成。真实 iOS 与 WKWebView 继续按后续设备阶段记录。

## v4.1 客户端视觉与人机分层收口（2026-12）

- **单主强调色与沉稳按钮**：主按钮（`--primary`）切换为高对比深墨（浅色 `#181a20` / 纸色 `#26201a` / 深色 `#eef1f7`），常规提交按钮不再大面积亮蓝抢眼；唯一品牌高亮 `--accent-brand`（浅色 `#2f5bea` / 纸色 `#9a5532` / 深色 `#6f97ff`）仅用于激活导航、聚焦环、文字链接、拍板确认及 AI 变更标记。禁用/无修改的保存按钮降调展示。
- **表面层级与克制圆角**：卡片统一 `rounded-2xl` 配合 1px 发丝边框和轻量阴影；内嵌控件 `rounded-lg` / `rounded-xl`；悬浮抽屉统一使用高不透明 `.atelier-drawer` 防止正文透底。
- **人机协作渐进披露**：默认展示作者直觉编写与拍板字段（WorldStep 四项核心视觉圣经、Facts 适用范围/说明/值、StoryStep 立即直改上下文），将低频或主要由 Harness/MCP 维护的技术字段（StyleBible 其余四项、导出代号 `slug`、`Facts` 导出标识与值类型、离线 CLI 故事包命令）收入默认折叠 `<details>`；「全部记录」加入防抖自动保存；「今天」桌面 ≥ `64rem` 采用双栏看板并保持手机与 DOM 顺序 `['note', 'review', 'records', 'projects']` 一致。
