# 可读导出（第一阶段）

作品的「检查与导出」和资产馆的导出弹窗共用浏览器下载区。首次选择「作品全册·文字版」，此后记住上次预设；可切换 Markdown 和独立阅读打印 HTML。旧 Story Pack 体检、诊断修复入口、Docker / 本机 CLI 命令位于「机器故事包与 CLI 导出」分区。

- **纯正文书稿**：作品简介、章序和场景序、精确已采用的稿件修订。采用 v3 后编辑到 v4，书稿仍包含 v3。内部场景标题替换为简单分隔符，未采用候选不补空。
- **作品全册·文字版**：基于既有 Story Pack 的过滤结果，包含父作品简介与继承设定、风格圣经、角色、实体属性与有向关系、分作用域的确认决定和活跃事实、已采用正文及 IF 分支概览。主线、每个父作品、各 IF 分支各自分组。分支概览不推测分支场景阅读顺序。
- **单篇**：稿件与版本菜单、场景正文工具区、资料原文和研究判断工具区提供「导出 Markdown」。支持稿件、日记、资料、判断的指定修订；有未保存改动时明确提示只导出已保存版本。

缺少画风或视觉参考不会阻止可读导出。未采用场景始终计入下载前提示，开关决定是否附在文件末尾。

## CLI

```sh
npm run export:readable -- --project <projectId> --preset book-text --format html --out ./book.html --db <database>
npm run export:readable -- --project <projectId> --preset manuscript --format md --include-missing-list --out ./manuscript.md --db <database>
npm run export:readable -- --document draft:<draftId> --revision 4 --format md --out ./draft.md --db <database>
```

`--document` 也支持 `diary:<noteId>`、`source:<sourceId>` 和 `judgment:<judgmentId>`。不传 `--revision` 时读取当前已保存版本；默认格式为 `md`，默认预设为 `book-text`。不传 `--db` 时沿用 Sth 数据目录配置。

目标目录须已存在，扩展名须与格式一致。CLI 只读打开数据库，拒绝路径中的符号链接 / junction、保留设备名、非普通文件、已存在的输出文件和重复参数。已有文件不会被覆盖，重新导出时选择新路径。整个采集使用同步 SQLite 读快照，渲染和文件写入发生在快照结束后。

## 接口与一致性

`export.readable.prepare` 是只读操作，接受以下两种输入：

```json
{ "target": "project", "projectId": "…", "preset": "book-text", "format": "md", "includeMissingList": false }
{ "target": "document", "kind": "draft", "id": "…", "revision": 3, "format": "html" }
```

返回规范化选项、标题、文件名、统计、缺漏清单、附件说明、模板版本和 SHA-256 `fingerprint`，不返回正文或文件字节。网页以 transient read 调用，不保存操作回执；普通客户端即使保留回执，也只保存准备结果。

下载地址：

```text
GET /api/web/exports/project/<id>?preset=book-text&format=md&includeMissingList=0&expected=<fingerprint>
GET /api/web/exports/document/draft/<id>?revision=3&format=html&expected=<fingerprint>
```

下载经过既有 Host / Origin 检查。配置 HTTPS 或[局域网入口](LAN_ACCESS.md)时，下载与其他网页接口一样要求有效网页会话 Cookie 或兼容用的 Basic Auth；个人操作 API 的 Bearer 凭据不能用于网页下载。附件响应带 `Cache-Control: no-store, no-transform`、`nosniff`、渲染后 UTF-8 字节的 `X-Sth-Export-Sha256`，以及 ASCII fallback / UTF-8 `filename*` 的 `Content-Disposition: attachment`。服务端重新采集一致快照，指纹不符时在文件响应头之前返回 409。通过校验后直接渲染该快照；响应上限 32 MiB。发送头后发生错误只中断连接。

网页先 fetch 同源附件响应，核对 HTTP 200、Content-Type、Content-Disposition、文件名与 32 MiB 大小边界；浏览器支持 Web Crypto 时还验证响应 SHA-256。不会依赖 `Content-Length`，因此 Cloudflare 等代理压缩或改为分块传输不会造成长度误报。失败和 409 保留当前页面并提供刷新入口，不会把 JSON 保存成正文，也不会二次导航产生新的版本竞态。选择 HTML 时也可用同源新标签直接阅读/打印；该响应只对离线 HTML 使用严格 CSP（允许其内嵌打印样式，不允许脚本、图片或网络资源），不改变主站 CSP。

指纹覆盖呈现内容、所选身份与修订、预设、格式、选项及 `sth-readable/1` 模板版本。全册复用 Story Pack 的内容身份作为输入的一部分，但有独立的可读导出指纹。渲染模板发生兼容性变更时需提升模板版本。文件名限制 UTF-16 长度，清理 Windows 非法字符和保留设备名，追加稳定身份摘要以区分同名作品。

## 格式与二期边界

两种格式从同一轻量呈现模型独立渲染。Markdown 使用 CommonMark / GFM 最小转义；保护块级语法与缩进，保留中文标点和破折号，段内单换行使用两空格硬换行。HTML 对作者文本和属性转义，仅允许生成的本地目录锚点链接，使用本地无衬线字体、固定暖纸色 CSS、打印页边距和章节分页。内嵌 CSS 只存在于下载文件中，工作台 CSP 不变，不渲染导出的 HTML。

引用先在原始精确修订上按 UTF-16 半开区间切片，再转义。全册中未收录的引用目标保留摘录并标注；不生成本地不存在的目标链接。

图片与音频本阶段均为「本次未包含文件」的文字说明，保留 `assetId`、`kind`、可用的 `name`；没有伪造的 `assets/` 路径，也不内嵌 base64。ZIP 真实附件、附件相对路径与二进制校验留待二期。现有 `sth-story-pack/1`、`export.pack.snapshot`、`export:pack` 的契约和行为不变。
