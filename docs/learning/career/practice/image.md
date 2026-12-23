

### 一、核心对话：[AstrBot 绘图插件推荐](conversation://535434bf-c001-4e56-a16e-111de64173df)（2026-11-20 ~ 2026-11-30）

几乎所有针对 `gpt-image-2 / 2.5 / 2.6` 噪点的排查、1:1 像素对比测试和落地修改都在这里，按时间线分为 5 段：

#### 1. 历史 68 张原图 Immerkaer $\sigma$ 噪点排查（2026-11-20）
- **量化结论**：
  - 含「高质量 / 精细 / 精致 / 高细节 / masterpiece / 8k」的提示词（35 张）：平场噪点均值 $\sigma = \mathbf{0.95}$（最高 `1.59`）
  - 不含空泛画质词（28 张）：$\sigma = \mathbf{0.68}$
  - 加防噪约束（`#82–#86`）：$\sigma = \mathbf{0.58}$
  - 明确「赛璐璐平涂硬边」（`#56`）：$\sigma = \mathbf{0.39}$（同角色 `#55` 为 `1.15`，直降 **66%**）
- **定位的 3 个漏点**：
  1. 新防噪规范当时只写在已停用的 `astrbot-agy/bridge.py`，没同步到 AstrBot 主人设（`可洛喵` / `gemini`）；
  2. 长篇英文否定词（约 500 字符的 `Avoid film grain, speckles, dithering...`）收益递减且反占注意力（`#85/#86` $\sigma = 0.64 / 0.76$）；
  3. `flare` 属轻量速度档，`sunburst` 为更细腻的稳定档。
- **反面典型 `#88`（爱莉希雅）**：$\sigma$ 飙回 `1.07`（耗时 `49.14s`、`3:4` 画反成 `1536×1024`），根因是主 LLM 把**「赛璐璐平涂」+「轻水彩质感」冲突画风缝合**，并堆了渐变轻纱、水晶花枝、逆光月色。

#### 2. Magpie vs CPA 同条件 A/B 实测（2026-11-20）
- 证实 Magpie（`:3425`）与 CPA（`:8317`）命中**同一个 ChatGPT Plus Codex OAuth 账号**（`chatgpt.com/backend-api/codex/images/generations`），换通道不改善噪点；CPA 响应体还实锤上游会**无视 `output_format="webp"` 强回 PNG**，且当时传 `quality="medium"` 仍按 `low` 执行。
- **真正的分水岭是提示词写法**：把 `Prompt B`（中文 + 赛璐璐结合水彩 + 轻纱花枝）换成 `Prompt A`（精简英文纯赛璐璐 + 显式 `Vertical 3:4 portrait framing.`）后：
  - 平场噪点 $\sigma$：`1.07 / 0.91` → **`0.29 ~ 0.32`**（降幅 >70%；后续线上 `#89` 压到 **`0.27`**）
  - 耗时：`49.14s / 47.04s` → **`23.86s ~ 28.34s`**
  - 像素方向：`1536×1024`（画反）→ **`1086×1448`**（准确）

#### 3. V1 → V2 → V3「零表面噪点 + 高设计感」三轮实测（2026-11-26）
配套留存了 3 份完整图文对比报告（含 1:1 像素放大图和指标表）：
- **[prompt_style_comparison.md](file:///Users/watermelon/.gemini/antigravity/brain/535434bf-c001-4e56-a16e-111de64173df/prompt_style_comparison.md)**（V1 横向对比）：1:1 放大检测确认诱噪元凶是 `painterly / watercolor / fuzzy texture`（`med = 4.23~10.41`，`grain% = 40%~59%`）和 `film still / halation / dust motes`（`med = 2.88`，`grain% = 39.8%`），而纯数字剧场版赛璐璐 `G3-C` 仅 `med = 2.17`（`grain% = 28.3%`）。
- **[prompt_clean_design_v2.md](file:///Users/watermelon/.gemini/antigravity/brain/535434bf-c001-4e56-a16e-111de64173df/prompt_clean_design_v2.md)**（V2 解耦去噪与画面设计）：移除压扁画面的 `flat color fills / hard-edged shadows / no soft airbrush gradients / uncluttered surfaces`，黄泉 `med` 由 `4.94 → 3.71`、咖啡馆由 `5.82 → 2.59`；但 `stone cathedral arches` 和密蕾丝仍带轻度余噪。
- **[prompt_design_v3.md](file:///Users/watermelon/.gemini/antigravity/brain/535434bf-c001-4e56-a16e-111de64173df/prompt_design_v3.md)**（V3 最终定稿）：
  - **背景材质去糙留简**：把粗糙石材/毛绒换成光滑白大理石、镜面水池、浅木窗框、薄纱与大留白后，黄泉 `med` 从 `3.71` 直降到 **`2.00`**（`grain% = 24.7%`）；
  - **开启 `quality="high"`**：耗时 `39.9s ~ 54.8s` 稳定输出 `1086×1448`，线条与细节明显更精致；
  - 提醒非海报需求禁用 `poster`，避免自动生成英文角标；
  - 随后落地到 `astrbot_plugin_image_generation_config.json`、`data_v4.db`（`可洛喵` / `gemini`）和 `bridge.py`（`PROMPT_VERSION="15"`）。

#### 4. 写词模型盲测（2026-11-27）
- 报告：[model_prompt_comparison.md](file:///Users/watermelon/.gemini/antigravity/brain/535434bf-c001-4e56-a16e-111de64173df/model_prompt_comparison.md)（`gpt-6.2-astra` vs `gpt-6.2-sol` vs `gemini-4-hydrogen`）。
- 结论：在 `quality="high"` + 零噪点渲染后缀下，**3 个模型出图表面洁净度完全同一水准**——说明画面干不干净由**渲染后缀规范**决定，与哪个文本模型写词无关；额外总结了“主体/参考图分工放第 1 句、零噪点后缀放倒数第 2 句、画幅方向放最后 1 句”。

#### 5. 最终降噪措施单独汇总（2026-11-29 22:36）& 合规验收（2026-11-30）
该对话末尾曾单独把**降低噪点的 4 条线上措施**摘出来列过一遍：
1. **API 参数锁定**：`quality="high"` + `output_format="png"`；
2. **正向「零噪点渲染后缀」锚点词**（放倒数第 2 句）：
   ```text
   ultra-clean digital 2D anime rendering, fine tapered variable-weight lineart, porcelain-smooth spotless skin and surfaces, multi-tiered cel-shading with clean translucent light gradients, zero grain
   ```
3. **黑名单**：禁用诱噪词（`painterly`、`semi-painterly`、`watercolor`、`impasto`、`film grain`、`paper or canvas texture`、`rough stone`、`fuzzy wool`、`halation`、`dust motes`）、空泛画质堆砌词（`高质量/精细/精致/高细节/masterpiece/best quality/ultra-detailed/8k`）、长篇负面清单，并废除旧版僵硬平涂词（`flat color fills`、`no soft airbrush gradients`、`uncluttered surfaces`）；
4. **背景材质光滑化 & 改图质感保护**：背景优先选光滑表面（大理石/水镜/浅木窗框/薄纱/天空）；改图（`use_context_images=true`）沿用原图画风不强压赛璐璐后缀。
- 11-30 复查最近 12 条任务时确认降噪后缀与禁词 **100% 合规**。

---

### 二、规则迁移对话：[NapCat Version Upgrade And Alternatives](conversation://2a002f46-6ee1-432b-bcf8-b9a5a2be0d3e)（2026-12-09）

在精简 `可洛喵` 人设（`6,393 → 3,033` 字）时，把上述完整的降噪与画图规范从人设里拆出，外置到：
- `/root/srv/astrbot/data/plugin_data/astrbot_plugin_image_generation/prompt_guide.md`（支持 mtime 热重载）；
- 新增 `core/llm/prompt_guide.py`（`@filter.on_llm_request` + 5 分钟黏性窗口），按意图以 `<image_generation_guide>` 临时注入，不进长期历史。

---

### 三、边缘相关 / 易混淆记录（供排查）

- **[Casual Greeting](conversation://85ea024a-f6a4-480f-b23f-2f8d975a419a)**（2026-12-14）：只是排查时读取了 `tools.py:222` 里“不堆画质词和噪点词”的引用行，无新的降噪讨论。
- **[可洛喵人设提示词优化](conversation://163f9c66-2b6b-4137-a733-100cf46d1e14)**（2026-10-10）：文档 [style_optimization_plan.md](file:///Users/watermelon/.gemini/antigravity/brain/163f9c66-2b6b-4137-a733-100cf46d1e14/style_optimization_plan.md) 中封杀了导致杂乱光斑/浮灰的 `floating embers / bioluminescent motes / drifting particles`，但针对的是 **Gemini 3.1 Flash**（`astrbot_plugin_simple_draw`），不是 GPT 绘图模型。
- 其余对话中的 `噪点 / 降噪 / denoise` 均属 UI 视觉噪音、ComfyUI `denoise` 参数、系统写入噪音或角色“降噪耳机”设定，已排除。

如果你需要我把上述最新线上 `prompt_guide.md` 的降噪条目拉出来核对，或者基于这些实测结论整理成一份独立文档，告诉我即可。