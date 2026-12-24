# Sth 业务操作字段参考

由 `node docs/api/generate.mjs` 根据当前工作目录的操作注册表生成。更新业务契约后重新生成；用 `--check` 检查是否过期。

共 218 个操作：108 个读取、110 个写入。数据库格式标识为 4，不是 HTTP API 版本。

第一次调用从 [接口文档](../API.md) 的资料例子开始；认证、完整路由和复杂示例见 [接口详细参考](../API_REFERENCE.md)。业务含义与验收标准见 [需求文档](../REQUIREMENTS.md)。

每个操作的表格列出输入和 result 的顶层字段。嵌套对象、联合类型的条件必填和数组成员约束，以 [完整契约 JSON](operations.json) 中对应操作的 inputSchema/outputSchema 为准。原始英文说明来自服务注册表，保留其业务语义。JSON Schema 的 default 是声明信息，不能代替实现中的默认处理。

“必填”只说明该字段是否必须出现；可选字段省略、传 null、传空数组可能具有不同语义。条件成对字段还受运行时业务校验。完整 JSON 可以用于程序校验，不能仅凭顶层表格构造复杂请求。

## 操作目录

| 领域 | 数量 | 操作 |
| --- | --- | --- |
| 资产文件 | 3 | [asset.import](#asset-import)、[asset.read](#asset-read)、[asset.list](#asset-list) |
| 作品与世界设定 | 5 | [project.create](#project-create)、[project.list](#project-list)、[project.profile.read](#project-profile-read)、[project.profile.revise](#project-profile-revise)、[project.inventory](#project-inventory) |
| 角色与日记 | 27 | [character.create](#character-create)、[character.list](#character-list)、[character.read](#character-read)、[character.revise](#character-revise)、[character.adopt-entries](#character-adopt-entries)、[character.backlinks](#character-backlinks)、[diary.create](#diary-create)、[diary.read](#diary-read)、[diary.list](#diary-list)、[diary.revise](#diary-revise)、[diary.backlinks](#diary-backlinks)、[diary.organize](#diary-organize)、[diary.organize-batch](#diary-organize-batch)、[diary.tags.list](#diary-tags-list)、[diary.link.save](#diary-link-save)、[diary.link.respond](#diary-link-respond)、[diary.link.remove](#diary-link-remove)、[diary.related](#diary-related)、[diary.cluster.list](#diary-cluster-list)、[diary.cluster.read](#diary-cluster-read)、[diary.cluster.create](#diary-cluster-create)、[diary.cluster.revise](#diary-cluster-revise)、[diary.cluster.delete](#diary-cluster-delete)、[diary.annotations.find](#diary-annotations-find)、[diary.annotations.get](#diary-annotations-get)、[diary.annotations.read](#diary-annotations-read)、[diary.annotations.change](#diary-annotations-change) |
| 资料与研究 | 37 | [source.create](#source-create)、[source.read](#source-read)、[source.list](#source-list)、[source.search](#source-search)、[source.revise](#source-revise)、[source.history](#source-history)、[source.backlinks](#source-backlinks)、[source.impact](#source-impact)、[judgment.create](#judgment-create)、[judgment.read](#judgment-read)、[judgment.revise](#judgment-revise)、[judgment.list](#judgment-list)、[external.providers](#external-providers)、[external.search](#external-search)、[external.read](#external-read)、[external.get](#external-get)、[external.list](#external-list)、[external.retry](#external-retry)、[external.archive](#external-archive)、[external.import](#external-import)、[research.story.create](#research-story-create)、[research.story.list](#research-story-list)、[research.story.read](#research-story-read)、[research.story.revise](#research-story-revise)、[research.telling.create](#research-telling-create)、[research.telling.revise](#research-telling-revise)、[research.telling.read](#research-telling-read)、[research.question.create](#research-question-create)、[research.question.list](#research-question-list)、[research.question.read](#research-question-read)、[research.question.revise](#research-question-revise)、[research.question.relate](#research-question-relate)、[research.note.link](#research-note-link)、[research.note.links](#research-note-links)、[research.note.targets](#research-note-targets)、[research.reflection.create](#research-reflection-create)、[research.search](#research-search) |
| 实体与关系 | 8 | [entity.create](#entity-create)、[entity.read](#entity-read)、[entity.list](#entity-list)、[entity.revise](#entity-revise)、[entity.relation.add](#entity-relation-add)、[entity.relation.remove](#entity-relation-remove)、[entity.relation.list](#entity-relation-list)、[entity.backlinks](#entity-backlinks) |
| 章节场景与稿件 | 19 | [chapter.create](#chapter-create)、[chapter.list](#chapter-list)、[chapter.read](#chapter-read)、[chapter.revise](#chapter-revise)、[chapter.arrange](#chapter-arrange)、[chapter.scene.create](#chapter-scene-create)、[scene.create](#scene-create)、[scene.list](#scene-list)、[scene.read](#scene-read)、[scene.revise](#scene-revise)、[scene.revisions](#scene-revisions)、[scene.adopt](#scene-adopt)、[scene.branch](#scene-branch)、[draft.create](#draft-create)、[draft.list](#draft-list)、[draft.read](#draft-read)、[draft.revise](#draft-revise)、[draft.revisions](#draft-revisions)、[draft.compare](#draft-compare) |
| 事件叙事与分支 | 11 | [event.save](#event-save)、[event.read](#event-read)、[event.list](#event-list)、[event.order](#event-order)、[event.relations](#event-relations)、[narrative.save](#narrative-save)、[narrative.read](#narrative-read)、[narrative.list](#narrative-list)、[branch.list](#branch-list)、[branch.read](#branch-read)、[branch.save](#branch-save) |
| 拍板决定与待决问题 | 16 | [decision.propose](#decision-propose)、[decision.confirm](#decision-confirm)、[decision.read](#decision-read)、[decision.list](#decision-list)、[decision.revisions](#decision-revisions)、[question.save](#question-save)、[question.resolve](#question-resolve)、[question.reopen](#question-reopen)、[question.read](#question-read)、[question.list](#question-list)、[question.revisions](#question-revisions)、[story.context](#story-context)、[story.fact.set](#story-fact-set)、[story.fact.read](#story-fact-read)、[story.fact.list](#story-fact-list)、[story.fact.delete](#story-fact-delete) |
| 故事包导出 | 2 | [export.pack.snapshot](#export-pack-snapshot)、[export.readable.prepare](#export-readable-prepare) |
| 模板与文字生成 | 28 | [generations.evidence.list](#generations-evidence-list)、[generations.evidence.attach](#generations-evidence-attach)、[templates.list](#templates-list)、[templates.get](#templates-get)、[templates.create](#templates-create)、[templates.update](#templates-update)、[writing.requirements.list](#writing-requirements-list)、[writing.requirements.get](#writing-requirements-get)、[writing.requirements.set](#writing-requirements-set)、[generation.plans.list](#generation-plans-list)、[generation.plans.get](#generation-plans-get)、[generation.plans.create](#generation-plans-create)、[generation.plans.update](#generation-plans-update)、[generations.prepare](#generations-prepare)、[generations.save](#generations-save)、[generations.start](#generations-start)、[generations.list](#generations-list)、[generations.get](#generations-get)、[generations.prompt](#generations-prompt)、[generations.prompt.page](#generations-prompt-page)、[generations.result.get](#generations-result-get)、[generation.batches.create](#generation-batches-create)、[generation.batches.get](#generation-batches-get)、[generation.batches.list](#generation-batches-list)、[generation.batches.cancel](#generation-batches-cancel)、[generation.batches.retry-confirmed-failures](#generation-batches-retry-confirmed-failures)、[generation.models.read](#generation-models-read)、[generation.models.change](#generation-models-change) |
| 构图出图与任务 | 13 | [composition.create](#composition-create)、[composition.read](#composition-read)、[composition.list](#composition-list)、[composition.select](#composition-select)、[jobs.create](#jobs-create)、[jobs.list](#jobs-list)、[jobs.read](#jobs-read)、[jobs.cancel](#jobs-cancel)、[jobs.retry](#jobs-retry)、[jobs.reconcile](#jobs-reconcile)、[media.list](#media-list)、[media.read](#media-read)、[tasks.list](#tasks-list) |
| 图库与场景构思 | 22 | [gallery.list](#gallery-list)、[gallery.read](#gallery-read)、[gallery.favorite](#gallery-favorite)、[gallery.trash](#gallery-trash)、[gallery.restore](#gallery-restore)、[gallery.metadata.set](#gallery-metadata-set)、[gallery.album.list](#gallery-album-list)、[gallery.album.create](#gallery-album-create)、[gallery.album.rename](#gallery-album-rename)、[gallery.album.delete](#gallery-album-delete)、[gallery.album.add](#gallery-album-add)、[gallery.album.remove](#gallery-album-remove)、[art.settings.read](#art-settings-read)、[art.settings.change](#art-settings-change)、[art.branch.open](#art-branch-open)、[art.idea.list](#art-idea-list)、[art.branch.read](#art-branch-read)、[art.draft.save](#art-draft-save)、[art.chat.send](#art-chat-send)、[art.generate](#art-generate)、[art.group.get](#art-group-get)、[art.group.retry](#art-group-retry) |
| AI 实验室 | 21 | [lab.bootstrap](#lab-bootstrap)、[lab.prompts.get](#lab-prompts-get)、[lab.prompts.save](#lab-prompts-save)、[lab.prompts.activate](#lab-prompts-activate)、[lab.prompts.rollback](#lab-prompts-rollback)、[lab.skills.get](#lab-skills-get)、[lab.skills.save](#lab-skills-save)、[lab.skills.activate](#lab-skills-activate)、[lab.skills.rollback](#lab-skills-rollback)、[lab.cases.save](#lab-cases-save)、[lab.cases.import_failure](#lab-cases-import_failure)、[lab.cases.review](#lab-cases-review)、[lab.cases.expand](#lab-cases-expand)、[lab.jobs.create_trial](#lab-jobs-create_trial)、[lab.jobs.optimize](#lab-jobs-optimize)、[lab.jobs.get](#lab-jobs-get)、[lab.jobs.list](#lab-jobs-list)、[lab.reviews.create](#lab-reviews-create)、[lab.reviews.get](#lab-reviews-get)、[lab.reviews.list](#lab-reviews-list)、[lab.reviews.decide](#lab-reviews-decide) |
| 最近写作与资产审阅 | 6 | [manuscript.recent](#manuscript-recent)、[provenance.activity.list](#provenance-activity-list)、[provenance.review.set](#provenance-review-set)、[workspace.search](#workspace-search)、[workspace.today](#workspace-today)、[navigation.resolve](#navigation-resolve) |

## 资产文件

<a id="asset-import"></a>

### asset.import

类型：**写入**。契约位置：`operations[0]`。

Import an immutable image (PNG, JPEG, GIF, WebP) or audio file (WAV, MP3, Ogg Opus/Vorbis, FLAC). Provide canonical base64 without a data URL, up to 8 MiB decoded. Identical bytes reuse the first asset. Use its assetId in character entry blocks.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `contentType` | 是 | string | 最短长度 1；最长长度 100 |
| `data` | 是 | string | 最短长度 4；最长长度 11184812 |
| `name` | 否 | string | 最短长度 1；最长长度 240 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `assetId` | 是 | string | 最短长度 1；最长长度 128 |
| `kind` | 是 | "image" / "audio" | — |
| `name` | 否 | string | 最短长度 1；最长长度 240 |
| `contentType` | 是 | string | — |
| `byteLength` | 是 | integer | 最小值 1 |
| `sha256` | 是 | string | — |
| `href` | 是 | string | — |

<a id="asset-read"></a>

### asset.read

类型：**读取**。契约位置：`operations[1]`。

Read immutable metadata and the owner content link of an imported asset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `assetId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `assetId` | 是 | string | 最短长度 1；最长长度 128 |
| `kind` | 是 | "image" / "audio" | — |
| `name` | 否 | string | 最短长度 1；最长长度 240 |
| `contentType` | 是 | string | — |
| `byteLength` | 是 | integer | 最小值 1 |
| `sha256` | 是 | string | — |
| `href` | 是 | string | — |

<a id="asset-list"></a>

### asset.list

类型：**读取**。契约位置：`operations[2]`。

List reusable imported images or audio in insertion order. Page with limit and offset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 否 | "image" / "audio" | — |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { assetId, kind, name, contentType, byteLength, sha256, href }&gt; | 元素约束：不接受额外属性 |

## 作品与世界设定

<a id="project-create"></a>

### project.create

类型：**写入**。契约位置：`operations[3]`。

Create a project with a title.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |

<a id="project-list"></a>

### project.list

类型：**读取**。契约位置：`operations[4]`。

List projects in ID order. Set includeProgress for scene counts and the last edited scene (updatedAt in Unix milliseconds).

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |
| `includeProgress` | 否 | boolean | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { projectId, title, sceneCount, recentScene }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="project-profile-read"></a>

### project.profile.read

类型：**读取**。契约位置：`operations[5]`。

Read a current or historical project profile. An unsaved profile has revision 0. resolveInheritance merges fields from up to four current ancestors, root first; arrays replace inherited arrays. styleBibleSources records each field origin and its revision. Historical reads pin the child profile; ancestor profiles are current.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `resolveInheritance` | 否 | boolean | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `kind` | 是 | "standalone" / "universe" / "world" | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentProjectId` | 否 | string | 最短长度 1；最长长度 128 |
| `summary` | 是 | string | 最长长度 100000 |
| `styleBible` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |
| `updatedAt` | 否 | string | — |
| `parentChain` | 否 | array&lt;object { projectId, title, revision, kind, slug, parentProjectId, summary }&gt; | 最多项 4；元素约束：不接受额外属性 |
| `resolvedStyleBible` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |
| `styleBibleSources` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |

<a id="project-profile-revise"></a>

### project.profile.revise

类型：**写入**。契约位置：`operations[6]`。

Revise a project profile using expectedRevision (0 before the first save). Omitted fields are preserved. Null clears slug, parentProjectId, or styleBible. Unchanged content does not create a revision. The hierarchy may have at most four ancestors, including for descendants of a moved project.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `kind` | 否 | "standalone" / "universe" / "world" | — |
| `slug` | 否 | string / null | — |
| `parentProjectId` | 否 | string / null | — |
| `summary` | 否 | string | 最长长度 100000 |
| `styleBible` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } / null | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `kind` | 是 | "standalone" / "universe" / "world" | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentProjectId` | 否 | string | 最短长度 1；最长长度 128 |
| `summary` | 是 | string | 最长长度 100000 |
| `styleBible` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |
| `updatedAt` | 否 | string | — |
| `parentChain` | 否 | array&lt;object { projectId, title, revision, kind, slug, parentProjectId, summary }&gt; | 最多项 4；元素约束：不接受额外属性 |
| `resolvedStyleBible` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |
| `styleBibleSources` | 否 | object { aesthetic, eraAndCulture, paletteKeywords, lightingMood, architectureMaterials, framingRules, negativeConstraints, masterAssetIds, notes } | 不接受额外属性 |

<a id="project-inventory"></a>

### project.inventory

类型：**读取**。契约位置：`operations[7]`。

Inventory every resource of one project in a single consistent read: chapter and scene adoption progress with actionable gaps, characters and entities split by ownership (owned / inherited from ancestors / referenced shared), linked sources, judgments, diaries, IF branches, and assets actually referenced by this project counted apart from the whole workspace asset pool.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `project` | 是 | object { projectId, title } | 不接受额外属性 |
| `parentChain` | 是 | array&lt;object { projectId, title }&gt; | 最多项 4；元素约束：不接受额外属性 |
| `counts` | 是 | object { chapters, scenes, adoptedScenes, adoptedWithNewerDraft, unadoptedScenes, emptyScenes, multiCandidateScenes, charactersOwned, charactersInherited, charactersReferenced, entitiesOwned, entitiesInherited, entitiesReferenced, relations, sources, judgments, diaries, branches, events, narratives, pendingDecisions, confirmedDecisions, openQuestions, facts, projectAssets, workspaceAssets } | 不接受额外属性 |
| `chapters` | 是 | array&lt;object { chapterId, title, position, revision, href, scenes }&gt; | 元素约束：不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, name, revision, ownership, href, projectId }&gt; | 元素约束：不接受额外属性 |
| `entities` | 是 | array&lt;object { entityId, name, kind, revision, ownership, href, projectId }&gt; | 元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, kind, title, href, origin }&gt; | 元素约束：不接受额外属性 |
| `judgments` | 是 | array&lt;object { judgmentId, revision, title, href, scope }&gt; | 元素约束：不接受额外属性 |
| `diaries` | 是 | array&lt;object { noteId, revision, title, diaryDate, href, characterId, characterName }&gt; | 元素约束：不接受额外属性 |
| `branches` | 是 | array&lt;object { branchId, name, divergence, href }&gt; | 元素约束：不接受额外属性 |
| `gaps` | 是 | array&lt;object { code, kind, id, title, detail, href }&gt; | 元素约束：不接受额外属性 |
| `assets` | 是 | array&lt;object { assetId, kind, name, contentType, href, owners }&gt; | 元素约束：不接受额外属性 |

## 角色与日记

<a id="character-create"></a>

### character.create

类型：**写入**。契约位置：`operations[8]`。

Create a character with an optional name, description (also accepted as persona), project, and ordered entries. Entry IDs can be omitted and will be assigned. A personal character can be reused across projects.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300 |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 否 | string | 最长长度 100000 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `entries` | 否 | array&lt;object { label, blocks, role, exportPolicy, entryId }&gt; | 元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `authorName` | 否 | string | 最长长度 300；正则 "\\S" |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 是 | string | 最长长度 100000 |
| `entries` | 是 | array&lt;object { entryId, label, blocks, role, exportPolicy }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

<a id="character-list"></a>

### character.list

类型：**读取**。契约位置：`operations[9]`。

List characters in ID order. Use name for a case-insensitive exact match and projectId to filter by assignment. Omit projectId to search across all assignments and personal characters. Use limit and offset to page through matches and choose a characterId.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { characterId, name, revision, href, projectId, authorName, description, persona, entries }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="character-read"></a>

### character.read

类型：**读取**。契约位置：`operations[10]`。

Read the current character and its ordered entries by stable ID. Supply revision for a historical snapshot.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `authorName` | 否 | string | 最长长度 300；正则 "\\S" |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 是 | string | 最长长度 100000 |
| `entries` | 是 | array&lt;object { entryId, label, blocks, role, exportPolicy }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

<a id="character-revise"></a>

### character.revise

类型：**写入**。契约位置：`operations[11]`。

Revise a character using the current revision as expectedRevision. Omit fields to keep them, use an empty name or description to clear it, and send entries with their entry IDs to preserve identity. Supplied entries replace the previous entries, including optional role and exportPolicy; omit those entry fields to clear them. Use [] to clear entries.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 否 | string | 最长长度 300 |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 否 | string | 最长长度 100000 |
| `entries` | 否 | array&lt;object { label, blocks, role, exportPolicy, entryId }&gt; | 元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `authorName` | 否 | string | 最长长度 300；正则 "\\S" |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 是 | string | 最长长度 100000 |
| `entries` | 是 | array&lt;object { entryId, label, blocks, role, exportPolicy }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

<a id="character-adopt-entries"></a>

### character.adopt-entries

类型：**写入**。契约位置：`operations[12]`。

Append only the author-selected entries from exact source or draft passages and pinned judgments. Supply a UTF-16 range (or location) for repeated passages. Identical entries are reused and other character fields are preserved. Supply expectedRevision if the adoption must apply to a particular character revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `entries` | 是 | array&lt;object { label, role, exportPolicy, text, references }&gt; | 最少项 1；最多项 50；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `characterId` | 是 | string | 最短长度 1；最长长度 128 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `authorName` | 否 | string | 最长长度 300；正则 "\\S" |
| `description` | 否 | string | 最长长度 100000 |
| `persona` | 是 | string | 最长长度 100000 |
| `entries` | 是 | array&lt;object { entryId, label, blocks, role, exportPolicy }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

<a id="character-backlinks"></a>

### character.backlinks

类型：**读取**。契约位置：`operations[13]`。

List character entry blocks that link to a source, scene, draft, diary, character or judgment. Filter by target revision, or set currentOnly to return only links in current character versions. Use limit and offset to page.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 是 | "source" / "scene" / "draft" / "diary" / "character" / "judgment" | — |
| `id` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `currentOnly` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { characterId, name, revision, href, projectId, entryId, label, blockIndex, reference }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="diary-create"></a>

### diary.create

类型：**写入**。契约位置：`operations[14]`。

Save a record (a diary entry or a quick note). title and diaryDate are optional: omit them or pass "" for an untitled or undated record. The output title then falls back to the first line of the body and untitled is true. When given, diaryDate is YYYY-MM-DD. For a character diary, use character.read and supply both its characterId and current expectedCharacterRevision. An assigned character sets the diary project if omitted. A personal character can be used in any project. To cite sources, provide sourcePins with a sourceId, revision, and exact excerpt from source.read.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 否 | string | 最长长度 300 |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^(\\d{4}-\\d{2}-\\d{2})?$" |
| `characterId` | 否 | string | 最短长度 1；最长长度 128 |
| `expectedCharacterRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `untitled` | 否 | true | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^\\d{4}-\\d{2}-\\d{2}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |
| `character` | 否 | object { characterId, name, revision } | 不接受额外属性 |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "localDateField": "diaryDate",
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="diary-read"></a>

### diary.read

类型：**读取**。契约位置：`operations[15]`。

Read the latest diary by its noteId or supply revision to read a historical version. Includes pinned character and linked source versions when present.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `untitled` | 否 | true | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^\\d{4}-\\d{2}-\\d{2}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |
| `character` | 否 | object { characterId, name, revision } | 不接受额外属性 |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="diary-list"></a>

### diary.list

类型：**读取**。契约位置：`operations[16]`。

List records (diary entries and quick notes) by most recent edit first, across web, assistants and generation. Filter by projectId, unassignedOnly (universal pool), unusedOnly / usedOnly, tag, or clusterId. Request includeUpdatedAt for Unix milliseconds (0 for unknown).

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `unassignedOnly` | 否 | boolean | — |
| `unusedOnly` | 否 | boolean | — |
| `usedOnly` | 否 | boolean | — |
| `tag` | 否 | string | 最短长度 1；最长长度 40；正则 "\\S" |
| `clusterId` | 否 | string | 最短长度 1；最长长度 128 |
| `includeUpdatedAt` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { noteId, title, untitled, body, diaryDate, revision, href, projectId, tags, character, sourcePins, updatedAt }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="diary-revise"></a>

### diary.revise

类型：**写入**。契约位置：`operations[17]`。

Revise a record body, title, and date using its current revision as expectedRevision. Omit title or diaryDate to keep the current value, or pass "" to clear it. When untitled is true the title is derived from the body, so do not send it back as title. The diary keeps its project and character pin. Omit sourcePins to carry the old pins forward, or provide a replacement list. Use [] to clear pins from the new revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 否 | string | 最长长度 300 |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^(\\d{4}-\\d{2}-\\d{2})?$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `untitled` | 否 | true | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^\\d{4}-\\d{2}-\\d{2}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |
| `character` | 否 | object { characterId, name, revision } | 不接受额外属性 |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "localDateField": "diaryDate",
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="diary-backlinks"></a>

### diary.backlinks

类型：**读取**。契约位置：`operations[18]`。

List the scenes, candidate drafts and character entries that cite a record (diary entry or quick note). current is true when the citation is in the latest revision of that scene, draft or character. adopted marks an exact draft revision currently selected by its scene, including older revisions. projectId denotes current chapter placement. Filter by the cited record revision, or set currentOnly to return only current citations. Page with limit and nextOffset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `currentOnly` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { kind, id, revision, title, href, recordRevision, excerpt, current, adopted, projectId }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `nextOffset` | 否 | integer | 最小值 1；最大值 9007199254740991 |

<a id="diary-organize"></a>

### diary.organize

类型：**写入**。契约位置：`operations[19]`。

Organize a record by moving it between the universal brain-dump pool (projectId: null) and a specific project (projectId), and/or replacing its tags.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `projectId` | 否 | string / null | — |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `untitled` | 否 | true | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `diaryDate` | 否 | string | 正则 "^\\d{4}-\\d{2}-\\d{2}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `tags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |
| `character` | 否 | object { characterId, name, revision } | 不接受额外属性 |
| `sourcePins` | 否 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="diary-organize-batch"></a>

### diary.organize-batch

类型：**写入**。契约位置：`operations[20]`。

Atomically assign records to a project (null returns them to the pool) and/or append tags. Check each content revision and previous project, preserving concurrent tags. Does not edit the text or cite records.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `notes` | 是 | array&lt;object { noteId, expectedRevision, expectedProjectId }&gt; | 最少项 1；最多项 50；元素约束：不接受额外属性 |
| `projectId` | 否 | string / null | — |
| `addTags` | 否 | array&lt;string&gt; | 最多项 20；元素约束：最短长度 1；最长长度 40；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteIds` | 是 | array&lt;string&gt; | 最多项 50；元素约束：最短长度 1；最长长度 128 |

<a id="diary-tags-list"></a>

### diary.tags.list

类型：**读取**。契约位置：`operations[21]`。

List record tags ordered by usage count, optionally filtered by projectId or unassignedOnly.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `unassignedOnly` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 100；声明默认值 50 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { tag, count }&gt; | 元素约束：不接受额外属性 |

<a id="diary-link-save"></a>

### diary.link.save

类型：**写入**。契约位置：`operations[22]`。

Create or update an undirected link between two records with an optional reason. Author links save as confirmed; AI harness links save as suggested without overriding confirmed or dismissed links.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `targetNoteId` | 是 | string | 最短长度 1；最长长度 128 |
| `reason` | 否 | string | 最长长度 500 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `linkId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteAId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteBId` | 是 | string | 最短长度 1；最长长度 128 |
| `status` | 是 | "confirmed" / "suggested" / "dismissed" | — |
| `reason` | 是 | string | 最长长度 500 |
| `actorKind` | 是 | "human" / "harness" | — |
| `actorLabel` | 是 | string | 最短长度 1；最长长度 120 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |

<a id="diary-link-respond"></a>

### diary.link.respond

类型：**写入**。契约位置：`operations[23]`。

Confirm or dismiss a suggested or existing record link.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `linkId` | 是 | string | 最短长度 1；最长长度 128 |
| `status` | 是 | "confirmed" / "dismissed" | — |
| `reason` | 否 | string | 最长长度 500 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `linkId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteAId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteBId` | 是 | string | 最短长度 1；最长长度 128 |
| `status` | 是 | "confirmed" / "suggested" / "dismissed" | — |
| `reason` | 是 | string | 最长长度 500 |
| `actorKind` | 是 | "human" / "harness" | — |
| `actorLabel` | 是 | string | 最短长度 1；最长长度 120 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |

<a id="diary-link-remove"></a>

### diary.link.remove

类型：**写入**。契约位置：`operations[24]`。

Delete a record link.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `linkId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `linkId` | 是 | string | 最短长度 1；最长长度 128 |
| `removed` | 是 | true | — |

<a id="diary-related"></a>

### diary.related

类型：**读取**。契约位置：`operations[25]`。

Read confirmed links, AI-suggested links, clusters, and explainable auto-discovered related records (via shared characters/entities, tags, clusters, and distinctive terms) for a record.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 30；声明默认值 12 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `confirmed` | 是 | array&lt;object { linkId, noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, status, reason, actorKind, actorLabel, updatedAt }&gt; | 元素约束：不接受额外属性 |
| `suggested` | 是 | array&lt;object { linkId, noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, status, reason, actorKind, actorLabel, updatedAt }&gt; | 元素约束：不接受额外属性 |
| `autoRelated` | 是 | array&lt;object { noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, score, reasons }&gt; | 元素约束：不接受额外属性 |
| `clusters` | 是 | array&lt;object { clusterId, title, summary, projectId, revision, itemCount, actorKind, actorLabel, createdAt, updatedAt }&gt; | 元素约束：不接受额外属性 |

<a id="diary-cluster-list"></a>

### diary.cluster.list

类型：**读取**。契约位置：`operations[26]`。

List story clusters (碎片故事团), optionally filtered by projectId, unassignedOnly, or containing a noteId.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `unassignedOnly` | 否 | boolean | — |
| `noteId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { clusterId, title, summary, projectId, revision, itemCount, actorKind, actorLabel, createdAt, updatedAt }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="diary-cluster-read"></a>

### diary.cluster.read

类型：**读取**。契约位置：`operations[27]`。

Read a story cluster and its ordered record items.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 4000 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `itemCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `actorKind` | 是 | "human" / "harness" | — |
| `actorLabel` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `items` | 是 | array&lt;object { noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, position, note, used, addedAt }&gt; | 元素约束：不接受额外属性 |

<a id="diary-cluster-create"></a>

### diary.cluster.create

类型：**写入**。契约位置：`operations[28]`。

Create a story cluster (故事团 / 线索堆) optionally bound to a project and initial records.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 否 | string | 最长长度 4000 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `noteIds` | 否 | array&lt;string&gt; | 最多项 200；元素约束：最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 4000 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `itemCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `actorKind` | 是 | "human" / "harness" | — |
| `actorLabel` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `items` | 是 | array&lt;object { noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, position, note, used, addedAt }&gt; | 元素约束：不接受额外属性 |

<a id="diary-cluster-revise"></a>

### diary.cluster.revise

类型：**写入**。契约位置：`operations[29]`。

Revise a story cluster title, summary, project scope, or member records using expectedRevision (supports full noteIds replacement or incremental addNoteIds/removeNoteIds).

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `summary` | 否 | string | 最长长度 4000 |
| `projectId` | 否 | string / null | — |
| `noteIds` | 否 | array&lt;string&gt; | 最多项 200；元素约束：最短长度 1；最长长度 128 |
| `addNoteIds` | 否 | array&lt;string&gt; | 最多项 50；元素约束：最短长度 1；最长长度 128 |
| `removeNoteIds` | 否 | array&lt;string&gt; | 最多项 50；元素约束：最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 4000 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `itemCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `actorKind` | 是 | "human" / "harness" | — |
| `actorLabel` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `items` | 是 | array&lt;object { noteId, title, untitled, excerpt, diaryDate, projectId, tags, revision, href, position, note, used, addedAt }&gt; | 元素约束：不接受额外属性 |

<a id="diary-cluster-delete"></a>

### diary.cluster.delete

类型：**写入**。契约位置：`operations[30]`。

Dissolve a story cluster without deleting its member records.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `clusterId` | 是 | string | 最短长度 1；最长长度 128 |
| `deleted` | 是 | true | — |

<a id="diary-annotations-find"></a>

### diary.annotations.find

类型：**写入**。契约位置：`operations[31]`。

Start one requested annotation search on a saved diary revision. Sends the full diary body to the default model unless selection is supplied (UTF-16 start inclusive, end exclusive). The search service gets short public queries only. Poll diary.annotations.get. Does not change the diary.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `selection` | 否 | object { start, end } | 不接受额外属性 |
| `count` | 否 | integer | 最小值 1；最大值 10；声明默认值 2 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `count` | 是 | integer | 最小值 1；最大值 10；声明默认值 2 |
| `selection` | 是 | object { start, end } / null | — |
| `status` | 是 | "queued" / "running" / "failed" / "succeeded" | — |
| `items` | 是 | array&lt;object { title, quote, note, source, url, range, capturedAt }&gt; | 最多项 10；元素约束：不接受额外属性 |
| `message` | 否 | string | — |

<a id="diary-annotations-get"></a>

### diary.annotations.get

类型：**读取**。契约位置：`operations[32]`。

Read this caller’s temporary annotation suggestions by job ID. Indexes start at zero. Candidates are not saved notes.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `count` | 是 | integer | 最小值 1；最大值 10；声明默认值 2 |
| `selection` | 是 | object { start, end } / null | — |
| `status` | 是 | "queued" / "running" / "failed" / "succeeded" | — |
| `items` | 是 | array&lt;object { title, quote, note, source, url, range, capturedAt }&gt; | 最多项 10；元素约束：不接受额外属性 |
| `message` | 否 | string | — |

<a id="diary-annotations-read"></a>

### diary.annotations.read

类型：**读取**。契约位置：`operations[33]`。

Read annotations for one diary, optionally at a historical revision. Includes original captures and recoverable deleted annotations. Null range means at the end of this diary. Follow nextOffset with the returned revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `items` | 是 | array&lt;object { title, quote, note, source, url, range, capturedAt, annotationId, original, deleted }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `nextOffset` | 否 | integer | 最小值 1 |

<a id="diary-annotations-change"></a>

### diary.annotations.change

类型：**写入**。契约位置：`operations[34]`。

Save selected zero-based suggestion indexes for the same diary, edit a note, move it to a selection or to the end (null), delete, restore or reset its captured content. Each change creates one diary revision without altering its body, pins or prior versions.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `change` | 是 | object { action, jobId, indexes } / object { action, annotationId, content } / object { action, annotationId, range } / object { action, annotationId } | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `annotationIds` | 是 | array&lt;string&gt; | 最多项 10；元素约束：最短长度 1；最长长度 128 |

## 资料与研究

<a id="source-create"></a>

### source.create

类型：**写入**。契约位置：`operations[35]`。

Save a setting, inspiration, or excerpt with its original text and optional origin. Omit projectIds for a personal source or attach the same source to multiple projects.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 是 | "setting" / "inspiration" / "excerpt" | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `origin` | 否 | string | 最长长度 4000；正则 "\\S" |
| `projectIds` | 否 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `kind` | 是 | "setting" / "inspiration" / "excerpt" | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `projectIds` | 是 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `origin` | 否 | string | 最长长度 4000；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="source-read"></a>

### source.read

类型：**读取**。契约位置：`operations[36]`。

Read an exact source revision by ID, or omit revision for the latest. Supply a UTF-16 range to return a body window identified by context.bodyRange. contextChars sets the surrounding size on each side (default 200, use 0 for the selection alone).

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `range` | 否 | object { start, end } | 不接受额外属性；Zero-based, half-open UTF-16 code unit range in the exact source revision body. |
| `contextChars` | 否 | integer | 最小值 0；最大值 4000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `kind` | 是 | "setting" / "inspiration" / "excerpt" | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `projectIds` | 是 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `origin` | 否 | string | 最长长度 4000；正则 "\\S" |
| `body` | 是 | string | 最短长度 1；最长长度 100000 |
| `context` | 否 | object { range, bodyRange } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision",
    "rangeField": "context.range"
  }
}
```

<a id="source-list"></a>

### source.list

类型：**读取**。契约位置：`operations[37]`。

List latest source summaries ordered by title then ID. Filter by kind or attached projectId. Omit projectId to include personal and project sources. Use limit and offset to page.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 否 | "setting" / "inspiration" / "excerpt" | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sourceId, revision, kind, title, href, projectIds, origin }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="source-search"></a>

### source.search

类型：**读取**。契约位置：`operations[38]`。

Find local sources by a literal, case-sensitive substring of title, body, or origin. Search a specific revision with sourceId and revision. Supply matchLimit or matchOffset to include paged UTF-16 body matches in occurrence order, including overlapping matches. Use source.read with a match range for context.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `query` | 是 | string | 最长长度 500；正则 "\\S" |
| `kind` | 否 | "setting" / "inspiration" / "excerpt" | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |
| `sourceId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `matchLimit` | 否 | integer | 最小值 1；最大值 50 |
| `matchOffset` | 否 | integer | 最小值 0；最大值 100000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sourceId, revision, kind, title, href, projectIds, origin, matches }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="source-revise"></a>

### source.revise

类型：**写入**。契约位置：`operations[39]`。

Revise source fields using the latest revision as expectedRevision. Omitted fields retain their values. Pass null to clear origin, or supply projectIds to replace project attachments, including [] to make the source personal. Existing pins keep their original revisions.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `kind` | 否 | "setting" / "inspiration" / "excerpt" | — |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `body` | 否 | string | 最长长度 100000；正则 "\\S" |
| `origin` | 否 | string / null | — |
| `projectIds` | 否 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `kind` | 是 | "setting" / "inspiration" / "excerpt" | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `projectIds` | 是 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `origin` | 否 | string | 最长长度 4000；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="source-history"></a>

### source.history

类型：**读取**。契约位置：`operations[40]`。

List immutable source revisions from newest to oldest. Read a listed revision for its original text. Use limit and offset to page.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sourceId, revision, kind, title, href, projectIds, origin }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="source-backlinks"></a>

### source.backlinks

类型：**读取**。契约位置：`operations[41]`。

List diary, scene, draft, and judgment revisions that cite a source, including historical versions and judgment evidence stance. Filter by source revision, ownerKind, or owner projectId. Provide revision and range to find overlapping citations. An excerpt without stored coordinates is included only if it occurs exactly once in that revision. Use limit and offset to page.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `range` | 否 | object { start, end } | 不接受额外属性；Zero-based, half-open UTF-16 code unit range in the exact source revision body. |
| `ownerKind` | 否 | "diary" / "scene" / "draft" / "judgment" | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { owner, pin, stance }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="source-impact"></a>

### source.impact

类型：**读取**。契约位置：`operations[42]`。

List pinned revisions and generation prompt snapshots affected by a source. Omit revision to include all source revisions. Filter by kind or currentOnly (latest resource revisions only). Each result shows one shortest path. Page with limit and nextOffset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `kind` | 否 | "judgment" / "event" / "narrative" / "scene" / "draft" / "character" / "diary" / "generation" | — |
| `currentOnly` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sourceRevision, kind, id, revision, title, href, state, via }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `nextOffset` | 否 | integer | 最小值 1；最大值 9007199254740991 |

<a id="judgment-create"></a>

### judgment.create

类型：**写入**。契约位置：`operations[43]`。

Save a reusable interpretation with its statement, optional scope and project, and exact source pins marked support or counter.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `statement` | 是 | string | 最长长度 4000；正则 "\\S" |
| `scope` | 否 | string | 最长长度 4000；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `evidence` | 否 | array&lt;object { stance, pin }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `judgmentId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `scope` | 否 | string | 最长长度 4000；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `statement` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 是 | array&lt;object { stance, pin }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="judgment-read"></a>

### judgment.read

类型：**读取**。契约位置：`operations[44]`。

Read a judgment and the exact sources it used. Supply revision for a historical judgment, or omit it for the latest one.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `judgmentId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `judgmentId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `scope` | 否 | string | 最长长度 4000；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `statement` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 是 | array&lt;object { stance, pin }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="judgment-revise"></a>

### judgment.revise

类型：**写入**。契约位置：`operations[45]`。

Revise a judgment using its current expectedRevision. Omitted fields carry forward. Null clears scope or projectId, and an evidence array replaces the previous list, including [] to clear it.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `judgmentId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `statement` | 否 | string | 最长长度 4000；正则 "\\S" |
| `scope` | 否 | string / null | — |
| `projectId` | 否 | string / null | — |
| `evidence` | 否 | array&lt;object { stance, pin }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `judgmentId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `scope` | 否 | string | 最长长度 4000；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `statement` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 是 | array&lt;object { stance, pin }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="judgment-list"></a>

### judgment.list

类型：**读取**。契约位置：`operations[46]`。

List latest judgment summaries ordered by title and ID. Filter by projectId and use limit and offset to page. Read a judgment for its statement and evidence.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { judgmentId, revision, href, title, scope, projectId }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="external-providers"></a>

### external.providers

类型：**读取**。契约位置：`operations[47]`。

List configured external research providers in default preference order.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { provider, label, kind }&gt; | 元素约束：不接受额外属性 |
| `defaultProvider` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |

<a id="external-search"></a>

### external.search

类型：**写入**。契约位置：`operations[48]`。

Queue a search with a configured research provider. Poll external.get by jobId. Use the returned nextCursor to queue the next search page with the same query.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `provider` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `query` | 是 | string | 最长长度 500；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 20 |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `kind` | 是 | "search" / "read" | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" | — |
| `query` | 否 | string | 最长长度 500；正则 "\\S" |
| `docId` | 否 | string | 最长长度 512；正则 "\\S" |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |
| `attempts` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `error` | 否 | object { code, message, retryable } | 不接受额外属性 |

<a id="external-read"></a>

### external.read

类型：**写入**。契约位置：`operations[49]`。

Queue retrieval of original document text and context. Pass a provider and docId from search. Use nextCursor to continue provider context.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `docId` | 是 | string | 最长长度 512；正则 "\\S" |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `kind` | 是 | "search" / "read" | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" | — |
| `query` | 否 | string | 最长长度 500；正则 "\\S" |
| `docId` | 否 | string | 最长长度 512；正则 "\\S" |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |
| `attempts` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `error` | 否 | object { code, message, retryable } | 不接受额外属性 |

<a id="external-get"></a>

### external.get

类型：**读取**。契约位置：`operations[50]`。

Read the current state or persisted result of a research job. Use a fresh step ID when polling. Page locally stored original text with docId and nextOffset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `docId` | 否 | string | 最长长度 512；正则 "\\S" |
| `offset` | 否 | integer | 最小值 0；最大值 2000000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `kind` | 是 | "search" / "read" | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" | — |
| `query` | 否 | string | 最长长度 500；正则 "\\S" |
| `docId` | 否 | string | 最长长度 512；正则 "\\S" |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |
| `attempts` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `error` | 否 | object { code, message, retryable } | 不接受额外属性 |
| `result` | 否 | object { items, nextCursor } / object { documents, nextCursor } | — |

<a id="external-list"></a>

### external.list

类型：**读取**。契约位置：`operations[51]`。

List persisted research jobs in newest-first order. Open a result with external.get.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { jobId, provider, kind, status, query, docId, cursor, attempts, createdAt, updatedAt, error }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="external-retry"></a>

### external.retry

类型：**写入**。契约位置：`operations[52]`。

Queue another attempt of a retryable failed research job with its original input and jobId.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `kind` | 是 | "search" / "read" | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" | — |
| `query` | 否 | string | 最长长度 500；正则 "\\S" |
| `docId` | 否 | string | 最长长度 512；正则 "\\S" |
| `cursor` | 否 | string | 最短长度 1；最长长度 1024 |
| `attempts` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | — |
| `updatedAt` | 是 | string | — |
| `error` | 否 | object { code, message, retryable } | 不接受额外属性 |

<a id="external-archive"></a>

### external.archive

类型：**写入**。契约位置：`operations[53]`。

Archive a stored original document or exact excerpt in the source library. Use start and end UTF-16 offsets to identify a specific occurrence.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128 |
| `docId` | 是 | string | 最长长度 512；正则 "\\S" |
| `projectIds` | 否 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `start` | 否 | integer | 最小值 0；最大值 2000000 |
| `end` | 否 | integer | 最小值 0；最大值 2000000 |
| `excerpt` | 否 | string | 最长长度 100000；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `docId` | 是 | string | 最长长度 512；正则 "\\S" |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `projectIds` | 是 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `start` | 否 | integer | 最小值 0；最大值 2000000 |
| `end` | 否 | integer | 最小值 0；最大值 2000000 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="external-import"></a>

### external.import

类型：**写入**。契约位置：`operations[54]`。

Archive original provider text already read by an assistant. Use the exact provider document ID (Akasha readSource chunkId), title, body and citation. This records caller-supplied text and makes no provider request.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `docId` | 是 | string | 最长长度 512；正则 "\\S" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `origin` | 是 | string | 最长长度 4000；正则 "\\S" |
| `url` | 否 | string | 最长长度 4000；正则 "^https?://" |
| `upstreamRevision` | 否 | string | 最短长度 1；最长长度 128 |
| `license` | 否 | string | 最长长度 500；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `projectIds` | 否 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `provider` | 是 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `docId` | 是 | string | 最长长度 512；正则 "\\S" |
| `sourceId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | 最长长度 2048；正则 "^/[A-Za-z0-9][A-Za-z0-9_./%?=&amp;#~+@:-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `projectIds` | 是 | array&lt;string&gt; | 最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128 |
| `start` | 否 | integer | 最小值 0；最大值 2000000 |
| `end` | 否 | integer | 最小值 0；最大值 2000000 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="research-story-create"></a>

### research.story.create

类型：**写入**。契约位置：`operations[55]`。

Save a story with its first telling and optional sources, or archive an explicit external read selection with external. questionId adds it to a kept question; noteId links a record to the new telling and its first real excerpt. questionId and noteId cannot be combined.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `summary` | 否 | string | 最长长度 100000 |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `aliases` | 否 | array&lt;string&gt; | 最多项 30；元素约束：最短长度 1；最长长度 120；正则 "\\S" |
| `origin` | 否 | string | 最长长度 100000 |
| `excerpt` | 否 | string | 最长长度 100000 |
| `sourceHref` | 否 | string | 最长长度 2000 |
| `tellingTitle` | 否 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `sources` | 否 | array&lt;object { title, pending, provider, location, href, version, readAt, excerpt }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `external` | 否 | object { jobId, docId, start, end } | 不接受额外属性 |
| `questionId` | 否 | string | 最短长度 1；最长长度 128 |
| `noteId` | 否 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 100000 |
| `aliases` | 是 | array&lt;string&gt; | 最多项 30；元素约束：最短长度 1；最长长度 120；正则 "\\S" |
| `origin` | 否 | string | 最长长度 100000 |
| `excerpt` | 否 | string | 最长长度 100000 |
| `sourceHref` | 否 | string | 最长长度 2000 |
| `href` | 是 | string | — |
| `noteCount` | 是 | integer | 最小值 0 |
| `questionCount` | 是 | integer | 最小值 0 |
| `tellingCount` | 是 | integer | 最小值 0 |
| `body` | 是 | string | 最长长度 100000 |
| `tellings` | 是 | array&lt;object { storyId, tellingId, title, revision, body, sources }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |
| `relatedQuestions` | 是 | array&lt;object { questionId, revision, title, href }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-story-list"></a>

### research.story.list

类型：**读取**。契约位置：`operations[56]`。

List saved stories, optionally filtering story metadata, current tellings and their sources, and linked records. Use limit and offset for stable paging.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `query` | 否 | string | 最长长度 300 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { storyId, revision, title, summary, aliases, origin, excerpt, sourceHref, href, noteCount, questionCount, tellingCount }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="research-story-read"></a>

### research.story.read

类型：**读取**。契约位置：`operations[57]`。

Read story metadata with all current tellings, sources, linked records and questions. The compatibility body previews the first telling. Use research.telling.read for an exact historical revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 100000 |
| `aliases` | 是 | array&lt;string&gt; | 最多项 30；元素约束：最短长度 1；最长长度 120；正则 "\\S" |
| `origin` | 否 | string | 最长长度 100000 |
| `excerpt` | 否 | string | 最长长度 100000 |
| `sourceHref` | 否 | string | 最长长度 2000 |
| `href` | 是 | string | — |
| `noteCount` | 是 | integer | 最小值 0 |
| `questionCount` | 是 | integer | 最小值 0 |
| `tellingCount` | 是 | integer | 最小值 0 |
| `body` | 是 | string | 最长长度 100000 |
| `tellings` | 是 | array&lt;object { storyId, tellingId, title, revision, body, sources }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |
| `relatedQuestions` | 是 | array&lt;object { questionId, revision, title, href }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-story-revise"></a>

### research.story.revise

类型：**写入**。契约位置：`operations[58]`。

Revise a saved story's metadata with an expected revision. Tellings, sources and body are not changed.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 否 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `summary` | 否 | string | 最长长度 100000 |
| `aliases` | 否 | array&lt;string&gt; | 最多项 30；元素约束：最短长度 1；最长长度 120；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 100000 |
| `aliases` | 是 | array&lt;string&gt; | 最多项 30；元素约束：最短长度 1；最长长度 120；正则 "\\S" |
| `origin` | 否 | string | 最长长度 100000 |
| `excerpt` | 否 | string | 最长长度 100000 |
| `sourceHref` | 否 | string | 最长长度 2000 |
| `href` | 是 | string | — |
| `noteCount` | 是 | integer | 最小值 0 |
| `questionCount` | 是 | integer | 最小值 0 |
| `tellingCount` | 是 | integer | 最小值 0 |
| `body` | 是 | string | 最长长度 100000 |
| `tellings` | 是 | array&lt;object { storyId, tellingId, title, revision, body, sources }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |
| `relatedQuestions` | 是 | array&lt;object { questionId, revision, title, href }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-telling-create"></a>

### research.telling.create

类型：**写入**。契约位置：`operations[59]`。

Add another telling to an existing story, with its own sources or an explicit external read selection to archive. questionId adds the story to a kept question; noteId links a record to this telling revision and its first real excerpt when the record is not linked yet.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `sources` | 否 | array&lt;object { title, pending, provider, location, href, version, readAt, excerpt }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `external` | 否 | object { jobId, docId, start, end } | 不接受额外属性 |
| `questionId` | 否 | string | 最短长度 1；最长长度 128 |
| `noteId` | 否 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `tellingId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `body` | 是 | string | 最长长度 100000 |
| `sources` | 是 | array&lt;object { sourceId, status, title, provider, location, href, version, readAt, excerpt, archivedSourceId, archivedRevision }&gt; | 元素约束：不接受额外属性 |

<a id="research-telling-revise"></a>

### research.telling.revise

类型：**写入**。契约位置：`operations[60]`。

Revise a telling with an expected revision. Existing sources are carried forward; supplied sources are appended. Older revisions and their source snapshots never change.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `tellingId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `sources` | 否 | array&lt;object { title, pending, provider, location, href, version, readAt, excerpt }&gt; | 最多项 50；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `tellingId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `body` | 是 | string | 最长长度 100000 |
| `sources` | 是 | array&lt;object { sourceId, status, title, provider, location, href, version, readAt, excerpt, archivedSourceId, archivedRevision }&gt; | 元素约束：不接受额外属性 |

<a id="research-telling-read"></a>

### research.telling.read

类型：**读取**。契约位置：`operations[61]`。

Read a telling by ID, or a historical revision with its immutable source snapshot.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `tellingId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `tellingId` | 是 | string | 最短长度 1；最长长度 128 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `body` | 是 | string | 最长长度 100000 |
| `sources` | 是 | array&lt;object { sourceId, status, title, provider, location, href, version, readAt, excerpt, archivedSourceId, archivedRevision }&gt; | 元素约束：不接受额外属性 |

<a id="research-question-create"></a>

### research.question.create

类型：**写入**。契约位置：`operations[62]`。

Keep a research question before or after finding stories.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `stories` | 是 | array&lt;object { storyId, revision, title, summary, href }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-question-list"></a>

### research.question.list

类型：**读取**。契约位置：`operations[63]`。

List kept research questions and their linked stories and records.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `query` | 否 | string | 最长长度 300 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { questionId, revision, title, href, stories, notes }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="research-question-read"></a>

### research.question.read

类型：**读取**。契约位置：`operations[64]`。

Read a kept research question, its stories and all linked records.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `stories` | 是 | array&lt;object { storyId, revision, title, summary, href }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-question-revise"></a>

### research.question.revise

类型：**写入**。契约位置：`operations[65]`。

Rename a kept research question with an expected revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `stories` | 是 | array&lt;object { storyId, revision, title, summary, href }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="research-question-relate"></a>

### research.question.relate

类型：**写入**。契约位置：`operations[66]`。

Add or remove a story from a kept question.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `storyId` | 是 | string | 最短长度 1；最长长度 128 |
| `action` | 是 | "add" / "remove" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `stories` | 是 | array&lt;object { storyId, revision, title, summary, href }&gt; | 元素约束：不接受额外属性 |
| `notes` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

<a id="research-note-link"></a>

### research.note.link

类型：**写入**。契约位置：`operations[67]`。

Link a record to a story or question. A story link can fix a telling revision and a source excerpt. add creates a missing link without changing an existing one; set explicitly replaces the anchor; remove is idempotent.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `targetKind` | 是 | "story" / "question" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 128 |
| `action` | 是 | "add" / "set" / "remove" | — |
| `storyRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `tellingId` | 否 | string | 最短长度 1；最长长度 128 |
| `tellingRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `sourceId` | 否 | string | 最短长度 1；最长长度 128 |
| `excerpt` | 否 | string | 最长长度 100000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `links` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

<a id="research-note-links"></a>

### research.note.links

类型：**读取**。契约位置：`operations[68]`。

List all records linked to a story or a question, with their fixed anchors.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `targetKind` | 是 | "story" / "question" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `links` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

<a id="research-note-targets"></a>

### research.note.targets

类型：**读取**。契约位置：`operations[69]`。

List every story and question a record is linked to, with each link anchor.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `links` | 是 | array&lt;object { noteId, title, preview, revision, href, targetKind, targetId, targetTitle, storyRevision, tellingId, tellingTitle, tellingRevision, sourceId, sourceVersion, excerpt }&gt; | 元素约束：不接受额外属性 |

<a id="research-reflection-create"></a>

### research.reflection.create

类型：**写入**。契约位置：`operations[70]`。

Create one real record and link it to a story or question in the same transaction. For a story, an optional telling revision and source fix the context.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 否 | string | 最长长度 300 |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `targetKind` | 是 | "story" / "question" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 128 |
| `tellingId` | 否 | string | 最短长度 1；最长长度 128 |
| `tellingRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `sourceId` | 否 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `noteId` | 是 | string | 最短长度 1；最长长度 128 |
| `href` | 是 | string | — |

<a id="research-search"></a>

### research.search

类型：**读取**。契约位置：`operations[71]`。

Recall saved stories or discover contrasting accounts with cited evidence. Local only.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `query` | 是 | string | 最长长度 500；正则 "\\S" |
| `mode` | 是 | "recall" / "discover" | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { story, matchKind, matchReason }&gt; | 最多项 50；元素约束：不接受额外属性 |

## 实体与关系

<a id="entity-create"></a>

### entity.create

类型：**写入**。契约位置：`operations[72]`。

Create a canon entity with a name, kind, optional project, slug, parent, flat attributes and ordered entries. Project assignment is immutable; a personal entity can be reused across projects.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 否 | string | 最长长度 100000 |
| `attributes` | 否 | object（键值映射） | 最多属性 32；不接受额外属性 |
| `entries` | 否 | array&lt;object { entryId, label, role, exportPolicy, blocks }&gt; | 元素约束：不接受额外属性 |
| `kind` | 是 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentEntityId` | 否 | string | 最短长度 1；最长长度 128 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `kind` | 是 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentEntityId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `summary` | 是 | string | 最长长度 100000 |
| `attributes` | 否 | object（键值映射） | 最多属性 32；不接受额外属性 |
| `entries` | 是 | array&lt;object { entryId, label, role, exportPolicy, blocks }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name",
    "revisionField": "revision"
  }
}
```

<a id="entity-read"></a>

### entity.read

类型：**读取**。契约位置：`operations[73]`。

Read an entity and ordered entries at its current or exact historical revision. Historical kind, slug and parent are preserved.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `kind` | 是 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentEntityId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `summary` | 是 | string | 最长长度 100000 |
| `attributes` | 否 | object（键值映射） | 最多属性 32；不接受额外属性 |
| `entries` | 是 | array&lt;object { entryId, label, role, exportPolicy, blocks }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name",
    "revisionField": "revision"
  }
}
```

<a id="entity-list"></a>

### entity.list

类型：**读取**。契约位置：`operations[74]`。

List entities in ID order. Omit projectId or parentEntityId for all assignments; null selects personal or root entities. name is a case-insensitive exact match; query is a literal case-insensitive name substring. Combine kind, slug and pagination as needed.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string / null | — |
| `kind` | 否 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `parentEntityId` | 否 | string / null | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `query` | 否 | string | 最长长度 300；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { entityId, projectId, kind, slug, parentEntityId, revision, name, href, summary, attributes, entries }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="entity-revise"></a>

### entity.revise

类型：**写入**。契约位置：`operations[75]`。

Revise using the current expectedRevision. Omitted fields carry forward. Null clears slug, parentEntityId or attributes; [] clears entries. Entry IDs preserve identity. An unchanged request creates no revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `kind` | 否 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `summary` | 否 | string | 最长长度 100000 |
| `slug` | 否 | string / null | — |
| `parentEntityId` | 否 | string / null | — |
| `attributes` | 否 | object（键值映射） / null | — |
| `entries` | 否 | array&lt;object { entryId, label, role, exportPolicy, blocks }&gt; | 元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `projectId` | 否 | string | 最短长度 1；最长长度 128 |
| `kind` | 是 | "world" / "location" / "item" / "faction" / "concept" / "creature" | — |
| `slug` | 否 | string | 正则 "^[a-z][a-z0-9_-]{0,63}$" |
| `parentEntityId` | 否 | string | 最短长度 1；最长长度 128 |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `summary` | 是 | string | 最长长度 100000 |
| `attributes` | 否 | object（键值映射） | 最多属性 32；不接受额外属性 |
| `entries` | 是 | array&lt;object { entryId, label, role, exportPolicy, blocks }&gt; | 元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name",
    "revisionField": "revision"
  }
}
```

<a id="entity-relation-add"></a>

### entity.relation.add

类型：**写入**。契约位置：`operations[76]`。

Add a directed relation using the from entity current revision as expectedRevision. A new relation advances that entity revision. An existing triple is reused without change; a differing note conflicts. Remove then add to change the note.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `fromEntityId` | 是 | string | 最短长度 1；最长长度 128 |
| `toEntityId` | 是 | string | 最短长度 1；最长长度 128 |
| `relation` | 是 | "located_in" / "adjacent_to" / "belongs_to" / "uses" / "produces" / "opposes" / "related_to" | — |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `note` | 否 | string | 最长长度 100000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entity` | 是 | object { entityId, projectId, kind, slug, parentEntityId, revision, name, href, summary, attributes, entries } | 不接受额外属性 |
| `relation` | 是 | object { relationId, fromEntityId, toEntityId, relation, note, createdAt } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "entity.href",
    "labelField": "entity.name",
    "revisionField": "entity.revision"
  }
}
```

<a id="entity-relation-remove"></a>

### entity.relation.remove

类型：**写入**。契约位置：`operations[77]`。

Remove a directed relation triple using the from entity current expectedRevision. Removal advances its revision; an already absent relation returns removed false. stepId replays the original result.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `fromEntityId` | 是 | string | 最短长度 1；最长长度 128 |
| `toEntityId` | 是 | string | 最短长度 1；最长长度 128 |
| `relation` | 是 | "located_in" / "adjacent_to" / "belongs_to" / "uses" / "produces" / "opposes" / "related_to" | — |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entity` | 是 | object { entityId, projectId, kind, slug, parentEntityId, revision, name, href, summary, attributes, entries } | 不接受额外属性 |
| `removed` | 是 | boolean | — |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "entity.href",
    "labelField": "entity.name",
    "revisionField": "entity.revision"
  }
}
```

<a id="entity-relation-list"></a>

### entity.relation.list

类型：**读取**。契约位置：`operations[78]`。

List current incoming, outgoing or both directions of relations for an entity, ordered by relation ID. Relations are current graph edges; entity.read revision selects content history only.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `entityId` | 是 | string | 最短长度 1；最长长度 128 |
| `direction` | 否 | "outgoing" / "incoming" / "both" | — |
| `relation` | 否 | "located_in" / "adjacent_to" / "belongs_to" / "uses" / "produces" / "opposes" / "related_to" | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { relationId, fromEntityId, toEntityId, relation, note, createdAt }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="entity-backlinks"></a>

### entity.backlinks

类型：**读取**。契约位置：`operations[79]`。

List entity entry blocks referencing an exact resource ID, optionally an exact target revision. currentOnly restricts owners to current versions; otherwise history is included. Page in entity ID, newest owner revision, entry and block order.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 是 | "source" / "scene" / "draft" / "diary" / "character" / "judgment" / "entity" | — |
| `id` | 是 | string | 最短长度 1；最长长度 128 |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `currentOnly` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { entityId, projectId, kind, slug, parentEntityId, revision, name, href, entryId, label, blockIndex, reference }&gt; | 最多项 50；元素约束：不接受额外属性 |

## 章节场景与稿件

<a id="chapter-create"></a>

### chapter.create

类型：**写入**。契约位置：`operations[80]`。

Create a chapter at the end of a project. Use project.list to find its projectId.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `position` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `sceneCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="chapter-list"></a>

### chapter.list

类型：**读取**。契约位置：`operations[81]`。

List chapters in project and chapter order. Filter by projectId or exact title. Use limit and offset to page through matches.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { chapterId, projectId, title, revision, position, href, sceneCount }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="chapter-read"></a>

### chapter.read

类型：**读取**。契约位置：`operations[82]`。

Read a chapter and a page of its ordered scene summaries with adopted draft references. Use scene.read for the adopted text.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `position` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `sceneCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `scenes` | 是 | array&lt;object { sceneId, revision, title, href, time, place, placement, branchId, branchFrom, adopted }&gt; | 最多项 50；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="chapter-revise"></a>

### chapter.revise

类型：**写入**。契约位置：`operations[83]`。

Rename a chapter using its current revision as expectedRevision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `position` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `sceneCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="chapter-arrange"></a>

### chapter.arrange

类型：**写入**。契约位置：`operations[84]`。

Set the complete ordered list of scene IDs in a chapter using its current revision. Read all chapter.read pages first. Scenes omitted from the list become independent. A scene must be independent or already in this chapter. To move a scene, remove it from its previous chapter first.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneIds` | 是 | array&lt;string&gt; | 元素约束：最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `position` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `sceneCount` | 是 | integer | 最小值 0；最大值 9007199254740991 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="chapter-scene-create"></a>

### chapter.scene.create

类型：**写入**。契约位置：`operations[85]`。

Create a mainline scene at the end of an existing chapter in one operation.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `chapterId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `entities` | 否 | array&lt;object { entityId, revision, role }&gt; | 最多项 32；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="scene-create"></a>

### scene.create

类型：**写入**。契约位置：`operations[86]`。

Create an independent scene. Pin exact character revisions and source excerpts, and cite in records the records (diary entries or quick notes) it is based on so they count as used in the story. Use chapter.arrange to place a mainline scene, or supply branchId to create an IF continuation scene.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `characters` | 否 | array&lt;object { characterId, revision }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 否 | array&lt;object { sourceId, revision, excerpt, range }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt }&gt; | 最多项 20；元素约束：不接受额外属性；A record (diary entry or quick note) this content is based on: its noteId, the exact revision read with diary.read, and optionally a verbatim excerpt from that revision. |
| `entities` | 否 | array&lt;object { entityId, revision, role }&gt; | 最多项 32；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="scene-list"></a>

### scene.list

类型：**读取**。契约位置：`operations[87]`。

List current scenes by project, chapter, exact title, origin scene (branchOf), or branchId. Use branchId null for mainline, and chapterId null for scenes without chapter placement.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `chapterId` | 否 | string / null | — |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `branchOf` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sceneId, revision, title, href, time, place, placement, branchId, branchFrom, adopted }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="scene-read"></a>

### scene.read

类型：**读取**。契约位置：`operations[88]`。

Read a scene at its latest or specified revision, including the pinned personas, source excerpts, and adopted draft text at that revision. Placement reflects the current chapter order.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="scene-revise"></a>

### scene.revise

类型：**写入**。契约位置：`operations[89]`。

Revise scene context using the current revision as expectedRevision. Optionally guard placement with expectedChapterId. Omitted fields are preserved. Null clears time or place. Supplied characters, sources, records or entities arrays replace previous pins; [] clears them. The adopted draft stays at its selected version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `expectedChapterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `time` | 否 | string / null | — |
| `place` | 否 | string / null | — |
| `characters` | 否 | array&lt;object { characterId, revision }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 否 | array&lt;object { sourceId, revision, excerpt, range }&gt; | 最多项 20；数组元素唯一；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt }&gt; | 最多项 20；元素约束：不接受额外属性；A record (diary entry or quick note) this content is based on: its noteId, the exact revision read with diary.read, and optionally a verbatim excerpt from that revision. |
| `entities` | 否 | array&lt;object { entityId, revision, role }&gt; | 最多项 32；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="scene-revisions"></a>

### scene.revisions

类型：**读取**。契约位置：`operations[90]`。

List a scene's revisions newest first, including the adopted draft reference at each revision. Use scene.read with a revision for the complete snapshot.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { sceneId, revision, title, href, time, place, placement, branchId, branchFrom, adopted }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="scene-adopt"></a>

### scene.adopt

类型：**写入**。契约位置：`operations[91]`。

Adopt an exact candidate draft revision in a scene at the author's direction. Supply the current scene revision as expectedRevision. All candidates and their revisions remain available.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `draftRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="scene-branch"></a>

### scene.branch

类型：**写入**。契约位置：`operations[92]`。

Fork an exact scene version into an IF with its own drafts. Supply branchName to name it and narrative to anchor a selected telling. With a telling, sharedEvents optionally carries forward exact events it marks as known. An explicit draft, the telling draft, or the adopted draft anchors the fork.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `divergence` | 是 | string | 最长长度 1000；正则 "\\S" |
| `draft` | 否 | object { draftId, revision } | 不接受额外属性 |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `branchName` | 否 | string | 最长长度 300；正则 "\\S" |
| `narrative` | 否 | object { narrativeId, revision } | 不接受额外属性 |
| `sharedEvents` | 否 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `time` | 否 | string | 最长长度 1000；正则 "\\S" |
| `place` | 否 | string | 最长长度 1000；正则 "\\S" |
| `placement` | 否 | object { chapterId, projectId, position } | 不接受额外属性 |
| `branchId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchFrom` | 否 | object { sceneId, revision, draft, divergence } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, revision, name, persona }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `sources` | 是 | array&lt;object { sourceId, revision, excerpt, range, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |
| `entities` | 否 | array&lt;object { entityId, revision, role, name, kind, slug, href }&gt; | 最多项 32；元素约束：不接受额外属性 |
| `adopted` | 否 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="draft-create"></a>

### draft.create

类型：**写入**。契约位置：`operations[93]`。

Save a new candidate for a scene. Provide the exact sceneRevision used for its context, title, and body. Use a separate call for each telling and scene.adopt when the author chooses one. When the text draws on records (diary entries or quick notes), cite each in records with its noteId and the exact revision from diary.read, optionally with a verbatim excerpt; this marks the record as used in the story.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `records` | 否 | array&lt;object { noteId, revision, excerpt }&gt; | 最多项 20；元素约束：不接受额外属性；A record (diary entry or quick note) this content is based on: its noteId, the exact revision read with diary.read, and optionally a verbatim excerpt from that revision. |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `sceneHref` | 是 | string | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="draft-list"></a>

### draft.list

类型：**读取**。契约位置：`operations[94]`。

List the current version of each candidate in a scene in creation order. Use draft.read for text and scene.read for the selected version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="draft-read"></a>

### draft.read

类型：**读取**。契约位置：`operations[95]`。

Read a candidate's current or exact revision, including its text and the sceneHref for its exact sceneRevision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `sceneHref` | 是 | string | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="draft-revise"></a>

### draft.revise

类型：**写入**。契约位置：`operations[96]`。

Revise a candidate using its current revision as expectedRevision. Omitted fields are preserved. Specify sceneRevision only to use different scene context. Omit records to keep the cited records, or provide a replacement list; [] clears them. Use scene.adopt separately to select the revised text.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 否 | string | 最长长度 300；正则 "\\S" |
| `body` | 否 | string | 最长长度 100000；正则 "\\S" |
| `records` | 否 | array&lt;object { noteId, revision, excerpt }&gt; | 最多项 20；元素约束：不接受额外属性；A record (diary entry or quick note) this content is based on: its noteId, the exact revision read with diary.read, and optionally a verbatim excerpt from that revision. |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `sceneHref` | 是 | string | — |
| `body` | 是 | string | 最长长度 100000；正则 "\\S" |
| `records` | 否 | array&lt;object { noteId, revision, excerpt, title, href }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title",
    "revisionField": "revision"
  }
}
```

<a id="draft-revisions"></a>

### draft.revisions

类型：**读取**。契约位置：`operations[97]`。

List a candidate's revisions newest first. Use draft.read to retrieve the body of a listed revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `draftId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="draft-compare"></a>

### draft.compare

类型：**读取**。契约位置：`operations[98]`。

Return two exact draft revisions side by side for comparison. Both must belong to the specified scene. The drafts may be two versions of the same candidate.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `left` | 是 | object { draftId, revision } | 不接受额外属性 |
| `right` | 是 | object { draftId, revision } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `left` | 是 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |
| `right` | 是 | object { draftId, revision, sceneId, sceneRevision, title, href, sceneHref, body, records } | 不接受额外属性 |

## 事件叙事与分支

<a id="event-save"></a>

### event.save

类型：**写入**。契约位置：`operations[99]`。

Save an event with a title and summary. Evidence is optional for original fiction and RP. Pin excerpts or judgments when using sources. On revision, omitted evidence is preserved and an empty array clears it. Supply eventId and expectedRevision to revise. Branch ownership is fixed. Null or omitted branchId creates a mainline event.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `eventId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `branchId` | 否 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `summary` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 否 | array&lt;object { kind, sourceId, revision, excerpt, range } / object { kind, draftId, revision, excerpt, range } / object { kind, judgmentId, revision }&gt; | 最多项 20；数组元素唯一 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `eventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `branchId` | 是 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `summary` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 是 | array&lt;object { kind, sourceId, revision, excerpt, range, href } / object { kind, draftId, revision, excerpt, range, href } / object { kind, judgmentId, revision, href }&gt; | 最多项 20；数组元素唯一 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="event-read"></a>

### event.read

类型：**读取**。契约位置：`operations[100]`。

Read an event and pinned evidence at its latest or specified revision. For direct ordering relations, use event.relations.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `eventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `eventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `branchId` | 是 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `summary` | 是 | string | 最长长度 4000；正则 "\\S" |
| `evidence` | 是 | array&lt;object { kind, sourceId, revision, excerpt, range, href } / object { kind, draftId, revision, excerpt, range, href } / object { kind, judgmentId, revision, href }&gt; | 最多项 20；数组元素唯一 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="event-list"></a>

### event.list

类型：**读取**。契约位置：`operations[101]`。

List latest events owned by the selected IF branch. Omit branchId or pass null for mainline events. Use branch.read for explicitly shared event versions.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 否 | string / null | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { eventId, revision, branchId, title, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="event-order"></a>

### event.order

类型：**写入**。契约位置：`operations[102]`。

Add or remove a direct before/after relation using action (default add). By default use the branch of the first event. Specify branchId to correct an IF relation involving events shared at its fork. Adding a cycle is rejected.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `beforeEventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `afterEventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `action` | 否 | "add" / "remove" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `beforeEventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `afterEventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

<a id="event-relations"></a>

### event.relations

类型：**读取**。契约位置：`operations[103]`。

List explicitly recorded before/after relations for an event. Omit branchId for the owning branch, or specify the IF branch in which the event is shared.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `eventId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { beforeEventId, afterEventId }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="narrative-save"></a>

### narrative.save

类型：**写入**。契约位置：`operations[104]`。

Create a telling for an exact scene version, or replace its full snapshot using narrativeId and expectedRevision. eventOrder controls presentation. knownEvents explicitly permits exact event versions for the selected viewpoint, including earlier knowledge outside the telling. Provide draft to link a same-scene version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `eventOrder` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `viewpoint` | 是 | object { kind } / object { kind, characterId, revision } | — |
| `knownEvents` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `draft` | 否 | object { draftId, revision } | 不接受额外属性 |
| `narrativeId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `narrativeId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `branchId` | 是 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `eventOrder` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `viewpoint` | 是 | object { kind } / object { kind, characterId, revision } | — |
| `knownEvents` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `draft` | 否 | object { draftId, revision } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="narrative-read"></a>

### narrative.read

类型：**读取**。契约位置：`operations[105]`。

Read the author-facing telling at its latest or specified revision, with exact event order, viewpoint, knowledge, and any pinned draft.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `narrativeId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `narrativeId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `branchId` | 是 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `eventOrder` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `viewpoint` | 是 | object { kind } / object { kind, characterId, revision } | — |
| `knownEvents` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `draft` | 否 | object { draftId, revision } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="narrative-list"></a>

### narrative.list

类型：**读取**。契约位置：`operations[106]`。

List the latest version of each telling for a scene. Use narrative.read to retrieve a full version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { narrativeId, revision, sceneId, sceneRevision, branchId, title, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="branch-list"></a>

### branch.list

类型：**读取**。契约位置：`operations[107]`。

Find IF branches by exact name or originSceneId, newest first. Results link to the latest checkpoint on the branch detail page.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `originSceneId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { branchId, revision, name, originSceneId, originSceneRevision, latestSceneId, latestSceneRevision, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="branch-read"></a>

### branch.read

类型：**读取**。契约位置：`operations[108]`。

Read an IF branch at its latest or specified checkpoint revision, with exact origin, shared knowledge, resume scene, and branch-local character states.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `originSceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `originSceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `latestSceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `latestSceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `divergence` | 是 | string | 最长长度 1000；正则 "\\S" |
| `originDraft` | 否 | object { draftId, revision } | 不接受额外属性 |
| `originNarrative` | 否 | object { narrativeId, revision } | 不接受额外属性 |
| `sharedEvents` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `checkpoint` | 是 | object { sceneId, sceneRevision, narrative, draft, note, characterStates } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

<a id="branch-save"></a>

### branch.save

类型：**写入**。契约位置：`operations[109]`。

Save a checkpoint in an IF branch using its current expectedRevision. Pin a scene in that branch, and optionally a telling, draft, and note. Omit characterStates to carry forward local states, or pass an array to replace them. Use scene.create with branchId to add a continuation scene.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `narrative` | 否 | object { narrativeId, revision } | 不接受额外属性 |
| `draft` | 否 | object { draftId, revision } | 不接受额外属性 |
| `note` | 否 | string | 最长长度 1000；正则 "\\S" |
| `characterStates` | 否 | array&lt;object { characterId, revision, state }&gt; | 最多项 32；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `name` | 是 | string | 最长长度 300；正则 "\\S" |
| `originSceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `originSceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `latestSceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `latestSceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `divergence` | 是 | string | 最长长度 1000；正则 "\\S" |
| `originDraft` | 否 | object { draftId, revision } | 不接受额外属性 |
| `originNarrative` | 否 | object { narrativeId, revision } | 不接受额外属性 |
| `sharedEvents` | 是 | array&lt;object { eventId, revision }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `checkpoint` | 是 | object { sceneId, sceneRevision, narrative, draft, note, characterStates } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "name"
  }
}
```

## 拍板决定与待决问题

<a id="decision-propose"></a>

### decision.propose

类型：**写入**。契约位置：`operations[110]`。

Propose an author decision in a project and optional IF branch. To replace the pending proposal, keep decisionId and supply expectedRevision. This always appends an unconfirmed version. A previous author confirmation stays effective until decision.confirm explicitly confirms a proposal. Omitted basis preserves the last pinned basis, and an empty basis clears it.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `body` | 是 | string | 最长长度 4000；正则 "\\S" |
| `basis` | 否 | object { sources, scene, checkpoint } | 不接受额外属性 |
| `decisionId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, confirmation, basis }`。条件字段见完整 JSON Schema。

<a id="decision-confirm"></a>

### decision.confirm

类型：**写入**。契约位置：`operations[111]`。

Only after an explicit author instruction, confirm one exact proposed revision using the current decision expectedRevision. authorConfirmed must be true and confirmedBy must identify the author. The server records confirmation time and copies the exact proposal and pinned basis to a new confirmed version. Author identity is the caller assertion, under the existing personal-workspace trust model.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `decisionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `proposalRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `authorConfirmed` | 是 | true | — |
| `confirmedBy` | 是 | string | 最长长度 300；正则 "\\S" |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, confirmation, basis }`。条件字段见完整 JSON Schema。

<a id="decision-read"></a>

### decision.read

类型：**读取**。契约位置：`operations[112]`。

Read the latest or an exact decision version, including immutable author confirmation and materialized source, scene adoption and checkpoint basis.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `decisionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, confirmation, basis }`。条件字段见完整 JSON Schema。

<a id="decision-list"></a>

### decision.list

类型：**读取**。契约位置：`operations[113]`。

List decisions in exactly one project and branch at an optional contextRevision. Omitted branchId means mainline. status proposed lists pending heads, and status confirmed lists effective confirmed versions even while a newer proposal is pending. Use decision.read for the full pinned basis.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `contextRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |
| `status` | 否 | "proposed" / "confirmed" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, confirmation }&gt; | 最多项 50 |

<a id="decision-revisions"></a>

### decision.revisions

类型：**读取**。契约位置：`operations[114]`。

Page through all proposal and confirmation versions of a stable decision ID, newest first.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `decisionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, decisionId, status, confirmation }&gt; | 最多项 50 |

<a id="question-save"></a>

### question.save

类型：**写入**。契约位置：`operations[115]`。

Create or revise an open question in a fixed project and branch. Supply questionId and expectedRevision to revise. Omitted basis preserves pinned context. A resolved question must first be explicitly reopened with question.reopen.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `body` | 是 | string | 最长长度 4000；正则 "\\S" |
| `basis` | 否 | object { sources, scene, checkpoint } | 不接受额外属性 |
| `questionId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution, basis }`。条件字段见完整 JSON Schema。

<a id="question-resolve"></a>

### question.resolve

类型：**写入**。契约位置：`operations[116]`。

Resolve or change the resolution of a question using an exact confirmed decision version in the same project and branch. expectedRevision protects concurrent edits. Later decision proposals or confirmations do not change this pinned answer.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `decision` | 是 | object { decisionId, revision } | 不接受额外属性 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution, basis }`。条件字段见完整 JSON Schema。

<a id="question-reopen"></a>

### question.reopen

类型：**写入**。契约位置：`operations[117]`。

Explicitly reopen a resolved question, appending an open version and retaining the historical pinned answer.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution, basis }`。条件字段见完整 JSON Schema。

<a id="question-read"></a>

### question.read

类型：**读取**。契约位置：`operations[118]`。

Read the latest or an exact historical question version and its pinned confirmed answer, if resolved.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

结果根类型：`object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, basis } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution, basis }`。条件字段见完整 JSON Schema。

<a id="question-list"></a>

### question.list

类型：**读取**。契约位置：`operations[119]`。

List the latest question versions in exactly one project and branch, optionally at a contextRevision and filtered by open or resolved status.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `contextRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |
| `status` | 否 | "open" / "resolved" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution }&gt; | 最多项 50 |

<a id="question-revisions"></a>

### question.revisions

类型：**读取**。契约位置：`operations[120]`。

Page through all versions, resolutions, and reopenings of a stable question ID, newest first.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `questionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status } / object { projectId, branchId, revision, contextRevision, title, body, createdAt, questionId, status, resolution }&gt; | 最多项 50 |

<a id="story-context"></a>

### story.context

类型：**读取**。契约位置：`operations[121]`。

Read a shareable author context in one project and branch, with pending proposals, effective confirmed decisions, open questions and pinned resolutions. Reuse the returned revision as contextRevision to reconstruct older context or page consistently. limit and offset apply independently to each section, with hasMore per section. Optionally pin an exact IF checkpointRevision using existing branch checkpoints. This operation also returns readable text.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `contextRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |
| `checkpointRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 是 | string / null | — |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `pendingDecisions` | 是 | object { items, hasMore } | 不接受额外属性 |
| `confirmedDecisions` | 是 | object { items, hasMore } | 不接受额外属性 |
| `openQuestions` | 是 | object { items, hasMore } | 不接受额外属性 |
| `resolvedQuestions` | 是 | object { items, hasMore } | 不接受额外属性 |
| `checkpoint` | 否 | object { branchId, revision, name, originSceneId, originSceneRevision, latestSceneId, latestSceneRevision, href, divergence, originDraft, originNarrative, sharedEvents, checkpoint } | 不接受额外属性 |
| `text` | 是 | string | — |

<a id="story-fact-set"></a>

### story.fact.set

类型：**写入**。契约位置：`operations[122]`。

Set a complete fact in one project and optional branch. expectedRevision 0 creates a new key; otherwise supply the current revision to replace or revive it. Omitted optional content fields are cleared. Values must match valueType. Identical active content is a no-op. Basis pins exact confirmed decisions in the same scope and exact source excerpts.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `key` | 是 | string | 正则 "^[a-z][a-z0-9_.-]{0,63}$" |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `scope` | 是 | "world" / "character" / "entity" / "branch" | — |
| `valueType` | 是 | "boolean" / "integer" / "string" | — |
| `value` | 是 | boolean / integer / string | — |
| `characterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `entityId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 否 | object { sceneId, revision } | 不接受额外属性 |
| `note` | 否 | string | 最长长度 4000 |
| `basis` | 否 | object { decision, sources } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `factId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 是 | string / null | — |
| `key` | 是 | string | 正则 "^[a-z][a-z0-9_.-]{0,63}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `status` | 是 | "active" / "deleted" | — |
| `createdAt` | 是 | string | — |
| `scope` | 是 | "world" / "character" / "entity" / "branch" | — |
| `valueType` | 是 | "boolean" / "integer" / "string" | — |
| `value` | 是 | boolean / integer / string | — |
| `characterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `entityId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 否 | object { sceneId, revision } | 不接受额外属性 |
| `note` | 否 | string | 最长长度 4000 |
| `basis` | 否 | object { decision, sources } | 不接受额外属性 |

<a id="story-fact-read"></a>

### story.fact.read

类型：**读取**。契约位置：`operations[123]`。

Read the latest or an exact historical fact revision, including tombstones and immutable basis pins.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `factId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `factId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 是 | string / null | — |
| `key` | 是 | string | 正则 "^[a-z][a-z0-9_.-]{0,63}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `status` | 是 | "active" / "deleted" | — |
| `createdAt` | 是 | string | — |
| `scope` | 是 | "world" / "character" / "entity" / "branch" | — |
| `valueType` | 是 | "boolean" / "integer" / "string" | — |
| `value` | 是 | boolean / integer / string | — |
| `characterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `entityId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 否 | object { sceneId, revision } | 不接受额外属性 |
| `note` | 否 | string | 最长长度 4000 |
| `basis` | 否 | object { decision, sources } | 不接受额外属性 |

<a id="story-fact-list"></a>

### story.fact.list

类型：**读取**。契约位置：`operations[124]`。

List current facts ordered by key and factId. Omitted or null branchId selects the project baseline. includeBaseline merges baseline keys into a selected branch; branch entries, including tombstones, override baseline before filtering and pagination. includeDeleted defaults to false. keyPrefix is a literal, case-sensitive prefix.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 否 | string / null | — |
| `includeBaseline` | 否 | boolean | — |
| `sceneId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scope` | 否 | "world" / "character" / "entity" / "branch" | — |
| `characterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `entityId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `keyPrefix` | 否 | string | 最长长度 64 |
| `includeDeleted` | 否 | boolean | — |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { factId, projectId, branchId, key, revision, status, createdAt, scope, valueType, value, characterId, entityId, scene, note, basis }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="story-fact-delete"></a>

### story.fact.delete

类型：**写入**。契约位置：`operations[125]`。

Append a deleted revision while preserving the fact identity and history. Supply its current expectedRevision; deleting an already deleted head is a no-op. Omitted note keeps the previous note.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `factId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `note` | 否 | string | 最长长度 4000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `factId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `branchId` | 是 | string / null | — |
| `key` | 是 | string | 正则 "^[a-z][a-z0-9_.-]{0,63}$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `status` | 是 | "active" / "deleted" | — |
| `createdAt` | 是 | string | — |
| `scope` | 是 | "world" / "character" / "entity" / "branch" | — |
| `valueType` | 是 | "boolean" / "integer" / "string" | — |
| `value` | 是 | boolean / integer / string | — |
| `characterId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `entityId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 否 | object { sceneId, revision } | 不接受额外属性 |
| `note` | 否 | string | 最长长度 4000 |
| `basis` | 否 | object { decision, sources } | 不接受额外属性 |

## 故事包导出

<a id="export-pack-snapshot"></a>

### export.pack.snapshot

类型：**读取**。契约位置：`operations[126]`。

Build a deterministic sth-story-pack/1 snapshot without file I/O. Includes current assigned cards, exact scene and adopted draft pins, effective confirmed decisions, active facts and asset metadata. Parent baselines and project branches default on; unadopted drafts and wip/excluded entries require explicit opt-in. Entities contains items and relations; story events, causal eventOrder and narratives are scoped to included scenes and branches. Run the standalone export:pack CLI to write or verify files.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最短长度 1；最长长度 128 |
| `includeParent` | 否 | boolean | 声明默认值 true |
| `includeBranches` | 否 | boolean | 声明默认值 true |
| `includeUnadoptedScenes` | 否 | boolean | 声明默认值 false |
| `includeWipEntries` | 否 | boolean | 声明默认值 false |
| `requireSlugs` | 否 | boolean | 声明默认值 false |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `schemaVersion` | 是 | "sth-story-pack/1" | — |
| `world` | 是 | object { project, parentChain, styleBible, styleBibleSources, confirmedDecisions, openQuestionsCount } | 不接受额外属性 |
| `entities` | 是 | object { items, relations } | 不接受额外属性 |
| `characters` | 是 | array&lt;object { characterId, name, revision, href, projectId, authorName, description, persona, entries }&gt; | 元素约束：不接受额外属性 |
| `story` | 是 | object { chapters, events, eventOrder, narratives, branches, facts, records } | 不接受额外属性 |
| `assets` | 是 | array&lt;object { assetId, kind, name, contentType, byteLength, sha256, filePath, href }&gt; | 元素约束：不接受额外属性 |
| `contentSha256` | 是 | string | 正则 "^[a-f0-9]{64}$" |
| `counts` | 是 | object { chapters, scenes, adoptedScenes, branches, entities, relations, characters, confirmedDecisions, facts, assets, records } | 不接受额外属性 |
| `validation` | 是 | object { errors, warnings } | 不接受额外属性 |

<a id="export-readable-prepare"></a>

### export.readable.prepare

类型：**读取**。契约位置：`operations[127]`。

Prepare a deterministic readable Markdown or offline HTML export of a project (book-text or manuscript) or an exact document revision. Returns options, counts, omissions, attachment notices, filename and fingerprint; never file bytes. Download through the owner HTTP export route or export:readable CLI.

**输入 input**

结果根类型：`object { target, projectId, preset, format, includeMissingList } / object { target, kind, id, revision, format }`。条件字段见完整 JSON Schema。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `options` | 是 | object { target, projectId, preset, format, includeMissingList } / object { target, kind, id, revision, format } | — |
| `title` | 是 | string | — |
| `filename` | 是 | string | — |
| `fingerprint` | 是 | string | 正则 "^[a-f0-9]{64}$" |
| `templateVersion` | 是 | "sth-readable/1" | — |
| `counts` | 是 | object { chapters, scenes, adoptedScenes, characters, entities, relations, decisions, facts, branches, documents, attachments } | 不接受额外属性 |
| `missing` | 是 | array&lt;object { code, id, title, message }&gt; | 元素约束：不接受额外属性 |
| `attachments` | 是 | array&lt;object { assetId, kind, name }&gt; | 元素约束：不接受额外属性 |
| `attachmentNotice` | 是 | string | — |

## 模板与文字生成

<a id="generations-evidence-list"></a>

### generations.evidence.list

类型：**读取**。契约位置：`operations[128]`。

Read explicit generation associations for an exact manuscript scene or draft revision. Scene preparation targets are not proof of a draft origin. Draft associations require an explicit author confirmation. Never infer an output relationship from matching text or input references.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `sceneId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `draftId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `draftRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { generation, relation, passages }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `hasMore` | 是 | boolean | — |

<a id="generations-evidence-attach"></a>

### generations.evidence.attach

类型：**写入**。契约位置：`operations[129]`。

After the author has inspected and explicitly confirmed which completed generation was used for a draft, associate that exact draft revision. This records the author assertion, not proof of external model use. Optional passages are explicit UTF-16 output ranges tied to reference indices. Immutable associations never carry forward to revised drafts.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `draftId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `draftRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `authorConfirmed` | 是 | true | — |
| `passages` | 否 | array&lt;object { start, end, referenceIndex }&gt; | 最多项 200；数组元素唯一；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "prepared" / "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" | — |
| `sourceGenerationId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `startedAt` | 否 | string | — |
| `finishedAt` | 否 | string | — |
| `result` | 否 | object { resultId, title, href } | 不接受额外属性 |
| `error` | 否 | object { code, message } | 不接受额外属性 |

<a id="templates-list"></a>

### templates.list

类型：**读取**。契约位置：`operations[130]`。

Find reusable structure templates by title. Built-ins also accept Chinese names such as 日记, 短篇故事, 短篇小说, 剧本 and 分镜. Exact titles take precedence. Get a template to read its ordered fields.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { templateId, title, revision, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="templates-get"></a>

### templates.get

类型：**读取**。契约位置：`operations[131]`。

Read a template and its ordered fields. Supply revision to retrieve an exact historical definition.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `kind` | 是 | "diary" / "short-story" / "screenplay" / "shot-list" / "custom" | — |
| `fields` | 是 | array&lt;object { key, label, description, required, type, maxLength } / object { key, label, description, required, type, minimum, maximum } / object { key, label, description, required, type } / object { key, label, description, required, type, fields, minItems, maxItems }&gt; | 最少项 1；最多项 32 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="templates-create"></a>

### templates.create

类型：**写入**。契约位置：`operations[132]`。

Create a reusable structure template. Field order is significant. Fields are required by default. A sections field repeats a group of child fields.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `kind` | 是 | "diary" / "short-story" / "screenplay" / "shot-list" / "custom" | — |
| `fields` | 是 | array&lt;object { key, label, description, required, type, maxLength } / object { key, label, description, required, type, minimum, maximum } / object { key, label, description, required, type } / object { key, label, description, required, type, fields, minItems, maxItems }&gt; | 最少项 1；最多项 32 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `kind` | 是 | "diary" / "short-story" / "screenplay" / "shot-list" / "custom" | — |
| `fields` | 是 | array&lt;object { key, label, description, required, type, maxLength } / object { key, label, description, required, type, minimum, maximum } / object { key, label, description, required, type } / object { key, label, description, required, type, fields, minItems, maxItems }&gt; | 最少项 1；最多项 32 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="templates-update"></a>

### templates.update

类型：**写入**。契约位置：`operations[133]`。

Save a full new template revision. Supply expectedRevision from the current template. Earlier generations retain their pinned versions.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `kind` | 是 | "diary" / "short-story" / "screenplay" / "shot-list" / "custom" | — |
| `fields` | 是 | array&lt;object { key, label, description, required, type, maxLength } / object { key, label, description, required, type, minimum, maximum } / object { key, label, description, required, type } / object { key, label, description, required, type, fields, minItems, maxItems }&gt; | 最少项 1；最多项 32 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `kind` | 是 | "diary" / "short-story" / "screenplay" / "shot-list" / "custom" | — |
| `fields` | 是 | array&lt;object { key, label, description, required, type, maxLength } / object { key, label, description, required, type, minimum, maximum } / object { key, label, description, required, type } / object { key, label, description, required, type, fields, minItems, maxItems }&gt; | 最少项 1；最多项 32 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="writing-requirements-list"></a>

### writing.requirements.list

类型：**读取**。契约位置：`operations[134]`。

List reusable writing requirements. Use name for an exact case-insensitive title match.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { requirementId, title, revision, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="writing-requirements-get"></a>

### writing.requirements.get

类型：**读取**。契约位置：`operations[135]`。

Read reusable writing requirements including viewpoint, tone, and constraints. Supply revision for a historical version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `requirementId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `requirementId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `viewpoint` | 否 | string | 最长长度 20000；正则 "\\S" |
| `tone` | 否 | string | 最长长度 20000；正则 "\\S" |
| `constraints` | 否 | array&lt;string&gt; | 最少项 1；最多项 20；元素约束：最长长度 20000；正则 "\\S" |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="writing-requirements-set"></a>

### writing.requirements.set

类型：**写入**。契约位置：`operations[136]`。

Create reusable writing requirements or save a full revision by supplying both requirementId and expectedRevision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `requirementId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `viewpoint` | 否 | string | 最长长度 20000；正则 "\\S" |
| `tone` | 否 | string | 最长长度 20000；正则 "\\S" |
| `constraints` | 否 | array&lt;string&gt; | 最少项 1；最多项 20；元素约束：最长长度 20000；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `requirementId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `viewpoint` | 否 | string | 最长长度 20000；正则 "\\S" |
| `tone` | 否 | string | 最长长度 20000；正则 "\\S" |
| `constraints` | 否 | array&lt;string&gt; | 最少项 1；最多项 20；元素约束：最长长度 20000；正则 "\\S" |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-plans-list"></a>

### generation.plans.list

类型：**读取**。契约位置：`operations[137]`。

Find named delegation plans. Use name for an exact case-insensitive match when the author names a plan.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 否 | string | 最长长度 300；正则 "\\S" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { planId, title, revision, href }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="generation-plans-get"></a>

### generation.plans.get

类型：**读取**。契约位置：`operations[138]`。

Read a named delegation plan, its provider alias, model, and supported request parameters. Supply revision for a historical version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `executor` | 是 | "openai-compatible" | — |
| `provider` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `model` | 是 | string | 最长长度 300；正则 "\\S" |
| `parameters` | 是 | object { temperature, topP, maxOutputTokens, responseFormat } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-plans-create"></a>

### generation.plans.create

类型：**写入**。契约位置：`operations[139]`。

Create a named OpenAI-compatible text delegation plan using a server-configured provider alias and requested model. Omitted parameters use the provider defaults.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `executor` | 是 | "openai-compatible" | — |
| `provider` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `model` | 是 | string | 最长长度 300；正则 "\\S" |
| `parameters` | 是 | object { temperature, topP, maxOutputTokens, responseFormat } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `executor` | 是 | "openai-compatible" | — |
| `provider` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `model` | 是 | string | 最长长度 300；正则 "\\S" |
| `parameters` | 是 | object { temperature, topP, maxOutputTokens, responseFormat } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-plans-update"></a>

### generation.plans.update

类型：**写入**。契约位置：`operations[140]`。

Save a full new named plan revision. Supply expectedRevision from the current plan. Queued and historical delegations retain their pinned plan.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `executor` | 是 | "openai-compatible" | — |
| `provider` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `model` | 是 | string | 最长长度 300；正则 "\\S" |
| `parameters` | 是 | object { temperature, topP, maxOutputTokens, responseFormat } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `revision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `href` | 是 | string | — |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `executor` | 是 | "openai-compatible" | — |
| `provider` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `model` | 是 | string | 最长长度 300；正则 "\\S" |
| `parameters` | 是 | object { temperature, topP, maxOutputTokens, responseFormat } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-prepare"></a>

### generations.prepare

类型：**写入**。契约位置：`operations[141]`。

Prepare and persist Sth writing context. Pin a saved telling with story (narrativeId, revision, branchId, using null for mainline). For an IF, optionally add checkpointRevision from a checkpoint that pins this exact telling. Only the viewpoint character can contribute local state. Optional authorContext requires projectId, branchId (null for mainline), and exact contextRevision (0 is the empty context). It must match the project and selected branch. Omitted generation projectId uses authorContext.projectId. Confirmed decisions are binding constraints. Proposals and open questions remain unconfirmed. All sections are read across pages, up to 200 items combined and 200,000 UTF-8 bytes, with larger contexts rejected. Character viewpoints withhold all free-form author context and its item metadata. Explicit references can select pinned judgments, events, and source ranges. Character references include the description by default. Set includeDescription to false and select entryIds or entryId and original zero-based blockIndex to use specific blocks. Call generations.save with the structured draft.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `brief` | 是 | string | 最长长度 20000；正则 "\\S" |
| `inputs` | 否 | object（键值映射） | — |
| `templateId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `templateRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `requirementId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `requirementRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `references` | 否 | array&lt;object { kind, id, revision, excerpt, includeDescription, entryIds, selections } / object { kind, id, revision, excerpt, range } / object { kind, id, revision, excerpt }&gt; | 最多项 32 |
| `story` | 否 | object { narrativeId, revision, branchId, checkpointRevision } | 不接受额外属性 |
| `authorContext` | 否 | object { projectId, branchId, contextRevision } | 不接受额外属性 |
| `manuscript` | 否 | object { sceneId, sceneRevision } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "prepared" / "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" | — |
| `sourceGenerationId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `startedAt` | 否 | string | — |
| `finishedAt` | 否 | string | — |
| `result` | 否 | object { resultId, title, href } | 不接受额外属性 |
| `error` | 否 | object { code, message } | 不接受额外属性 |
| `composition` | 是 | object { title, projectId, brief, inputs, template, requirements, story, authorContext, references, messages } | 不接受额外属性 |
| `plan` | 否 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `execution` | 是 | object { requestedModel, reportedModel, reportedModelSource, providerResponseId, finishReason, providerEndpoint, requestOptions } | 不接受额外属性 |
| `rawOutput` | 否 | string | — |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-save"></a>

### generations.save

类型：**写入**。契约位置：`operations[142]`。

Validate and save the actual structured draft composed in the current chat for a prepared generation. Supply reportedModel only if the current executor reported it. A prepared generation can produce one immutable result.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `output` | 是 | 任意 JSON | — |
| `reportedModel` | 否 | string | 最长长度 300；正则 "\\S" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "prepared" / "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" | — |
| `sourceGenerationId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `startedAt` | 否 | string | — |
| `finishedAt` | 否 | string | — |
| `result` | 否 | object { resultId, title, href } | 不接受额外属性 |
| `error` | 否 | object { code, message } | 不接受额外属性 |
| `composition` | 是 | object { title, projectId, brief, inputs, template, requirements, story, authorContext, references, messages } | 不接受额外属性 |
| `plan` | 否 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `execution` | 是 | object { requestedModel, reportedModel, reportedModelSource, providerResponseId, finishReason, providerEndpoint, requestOptions } | 不接受额外属性 |
| `rawOutput` | 否 | string | — |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-start"></a>

### generations.start

类型：**写入**。契约位置：`operations[143]`。

Queue one external draft only when the author explicitly requests a named plan. Use the identified planId and a current-chat generationId from generations.prepare. The delegated draft has its own record and shares the exact prepared inputs. Use generations.get with a fresh step to check progress.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `planRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "prepared" / "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" | — |
| `sourceGenerationId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `startedAt` | 否 | string | — |
| `finishedAt` | 否 | string | — |
| `result` | 否 | object { resultId, title, href } | 不接受额外属性 |
| `error` | 否 | object { code, message } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-list"></a>

### generations.list

类型：**读取**。契约位置：`operations[144]`。

List current-chat and delegated generation records. Filter by projectId or omit it to include all projects and personal drafts.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { generationId, title, href, projectId, mode, status, sourceGenerationId, createdAt, startedAt, finishedAt, result, error }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="generations-get"></a>

### generations.get

类型：**读取**。契约位置：`operations[145]`。

Read generation status, pinned context and plan, requested and reported models, validation errors, and result link. Use a fresh step when polling.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "prepared" / "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" | — |
| `sourceGenerationId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `startedAt` | 否 | string | — |
| `finishedAt` | 否 | string | — |
| `result` | 否 | object { resultId, title, href } | 不接受额外属性 |
| `error` | 否 | object { code, message } | 不接受额外属性 |
| `composition` | 是 | object { title, projectId, brief, inputs, template, requirements, story, authorContext, references, messages } | 不接受额外属性 |
| `plan` | 否 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `execution` | 是 | object { requestedModel, reportedModel, reportedModelSource, providerResponseId, finishReason, providerEndpoint, requestOptions } | 不接受额外属性 |
| `rawOutput` | 否 | string | — |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-prompt"></a>

### generations.prompt

类型：**读取**。契约位置：`operations[146]`。

Read the ordered Sth prompt with pinned provenance and dispatch status. Selected media parts carry immutable asset metadata and SHA-256. Historical records may lack provenance and dispatch evidence. Current-chat records describe context provided by Sth.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "current-chat" / "delegation" | — |
| `status` | 是 | "provided" / "prepared" / "sent" / "unknown" | — |
| `historical` | 是 | boolean | — |
| `messages` | 是 | array&lt;object { role, parts }&gt; | 元素约束：不接受额外属性 |
| `provenance` | 是 | array&lt;object { kind, path, id, revision, contextRevision, referenceKind, entryId, entryLabel, blockIndex, blockType, target, disposition, messageIndex, partIndex, start, end }&gt; | 元素约束：不接受额外属性 |
| `parameters` | 是 | object { plan, requestOptions } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generations-prompt-page"></a>

### generations.prompt.page

类型：**读取**。契约位置：`operations[147]`。

Read a bounded fragment of the saved prompt messages array (default) or provenance array. Start without a cursor. Keep the same generationId and section, and pass nextCursor as cursor with a fresh stepId until it is null. Join fragments as-is in start order and parse the joined JSON once. Start, end (exclusive), totalLength and cursors count UTF-16 code units in the serialized array.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `section` | 否 | "messages" / "provenance" | — |
| `cursor` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `section` | 是 | "messages" / "provenance" | — |
| `start` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `end` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `totalLength` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `fragment` | 是 | string | — |
| `nextCursor` | 是 | integer / null | — |

<a id="generations-result-get"></a>

### generations.result.get

类型：**读取**。契约位置：`operations[148]`。

Read the saved structured output by resultId from the generation record.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `resultId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `resultId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `generationId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `createdAt` | 是 | string | — |
| `output` | 是 | object（键值映射） | — |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-batches-create"></a>

### generation.batches.create

类型：**写入**。契约位置：`operations[149]`。

Queue one delegated generation per prepared generation ID, in the specified order. Only use this operation when the author explicitly specifies a named text plan. All items pin the same plan revision. Use the same step ID to replay the submission.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `planId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `planRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `generationIds` | 是 | array&lt;string&gt; | 最少项 1；最多项 50；数组元素唯一；元素约束：最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" / "partial" | — |
| `counts` | 是 | object { queued, running, succeeded, failed, uncertain, canceled } | 不接受额外属性 |
| `plan` | 是 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `items` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `attempts` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `nextAttemptOffset` | 否 | integer | 最小值 1 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-batches-get"></a>

### generation.batches.get

类型：**读取**。契约位置：`operations[150]`。

Read a named text batch with its current item states and paginated history of attempts in position and attempt order. Use a fresh operation step to refresh progress.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `attemptLimit` | 否 | integer | 最小值 1；最大值 100 |
| `attemptOffset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" / "partial" | — |
| `counts` | 是 | object { queued, running, succeeded, failed, uncertain, canceled } | 不接受额外属性 |
| `plan` | 是 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `items` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `attempts` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `nextAttemptOffset` | 否 | integer | 最小值 1 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-batches-list"></a>

### generation.batches.list

类型：**读取**。契约位置：`operations[151]`。

List named text batches with counts of current item states and links to their details.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { batchId, title, href, createdAt, status, counts, plan }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="generation-batches-cancel"></a>

### generation.batches.cancel

类型：**写入**。契约位置：`operations[152]`。

Cancel the remaining queued attempts in a batch. In-flight attempts continue and can retain their results. Existing terminal attempts remain readable.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" / "partial" | — |
| `counts` | 是 | object { queued, running, succeeded, failed, uncertain, canceled } | 不接受额外属性 |
| `plan` | 是 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `items` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `attempts` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `nextAttemptOffset` | 否 | integer | 最小值 1 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-batches-retry-confirmed-failures"></a>

### generation.batches.retry-confirmed-failures

类型：**写入**。契约位置：`operations[153]`。

Explicitly retry confirmed failures using the original pinned plan and inputs. Omit positions to retry all currently failed items. Each retry creates an independent attempt and preserves earlier outcomes. Uncertain or canceled attempts are ineligible.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `positions` | 否 | array&lt;integer&gt; | 最少项 1；最多项 50；数组元素唯一；元素约束：最小值 1；最大值 50 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `batchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "uncertain" / "canceled" / "partial" | — |
| `counts` | 是 | object { queued, running, succeeded, failed, uncertain, canceled } | 不接受额外属性 |
| `plan` | 是 | object { planId, revision, href, title, executor, provider, model, parameters } | 不接受额外属性 |
| `items` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `attempts` | 是 | array&lt;object { position, attempt, generation }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `nextAttemptOffset` | 否 | integer | 最小值 1 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="generation-models-read"></a>

### generation.models.read

类型：**读取**。契约位置：`operations[154]`。

Web owner only. List text model connections and the default model. No secrets are returned.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `defaultId` | 是 | string / null | — |
| `items` | 是 | array&lt;object { modelId, baseUrl, model, hasKey }&gt; | 元素约束：不接受额外属性 |

<a id="generation-models-change"></a>

### generation.models.change

类型：**写入**。契约位置：`operations[155]`。

Web owner only. Add, edit, remove or select the default free text model. For self-hosted models, confirm actual local inference. Omitted credentials are kept only for the same endpoint. An empty key clears credentials.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `change` | 是 | object { action, modelId, baseUrl, model, apiKey, selfHosted } / object { action, modelId } | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `defaultId` | 是 | string / null | — |
| `items` | 是 | array&lt;object { modelId, baseUrl, model, hasKey }&gt; | 元素约束：不接受额外属性 |

## 构图出图与任务

<a id="composition-create"></a>

### composition.create

类型：**写入**。契约位置：`operations[156]`。

Save illustration candidates for an exact scene revision placed in the specified project. Read scene.read at that revision and use its pinned sources and draft when writing candidate prompts. Ask the author to choose a candidate before creating a media job.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `candidates` | 是 | array&lt;object { title, prompt }&gt; | 最少项 1；最多项 8；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 是 | object { sceneId, revision, title, href } | 不接受额外属性 |
| `selectedCandidateId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `selectionRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `candidates` | 是 | array&lt;object { candidateId, title, prompt }&gt; | 最多项 8；元素约束：不接受额外属性 |

<a id="composition-read"></a>

### composition.read

类型：**读取**。契约位置：`operations[157]`。

Read the saved candidates and author selection for a pinned scene revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 是 | object { sceneId, revision, title, href } | 不接受额外属性 |
| `selectedCandidateId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `selectionRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `candidates` | 是 | array&lt;object { candidateId, title, prompt }&gt; | 最多项 8；元素约束：不接受额外属性 |

<a id="composition-list"></a>

### composition.list

类型：**读取**。契约位置：`operations[158]`。

List illustration composition sets by project, optionally filtered by scene and revision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { compositionId, projectId, scene, selectedCandidateId, selectionRevision, createdAt }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="composition-select"></a>

### composition.select

类型：**写入**。契约位置：`operations[159]`。

Record the author's chosen composition candidate. Use selectionRevision from composition.read as expectedSelectionRevision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `candidateId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `expectedSelectionRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 是 | object { sceneId, revision, title, href } | 不接受额外属性 |
| `selectedCandidateId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `selectionRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `candidates` | 是 | array&lt;object { candidateId, title, prompt }&gt; | 最多项 8；元素约束：不接受额外属性 |

<a id="jobs-create"></a>

### jobs.create

类型：**写入**。契约位置：`operations[160]`。

Queue one image per selected composition in the project. For a direct author request use manual mode and provider defaults. For autonomous runs set mode=autonomous and maxImages to the total submission budget including retries.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `mode` | 否 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `items` | 是 | array&lt;object { compositionId, candidateId }&gt; | 最少项 1；最多项 20；元素约束：不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `attemptsStarted` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `progress` | 是 | object { queued, submitting, submitted, unknown, failed, succeeded, canceled } | 不接受额外属性 |
| `items` | 是 | array&lt;object { itemId, position, compositionId, candidateId, title, scene, status, attempt, mediaId, mediaHref, reconciliationQueued }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="jobs-list"></a>

### jobs.list

类型：**读取**。契约位置：`operations[161]`。

List media jobs with per-state counts, newest first. Optionally filter by project.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { jobId, projectId, title, href, mode, maxImages, attemptsStarted, createdAt, progress }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="jobs-read"></a>

### jobs.read

类型：**读取**。契约位置：`operations[162]`。

Read per-item progress, current request IDs and diagnostics, pinned scene versions, and links to stored images.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `attemptsStarted` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `progress` | 是 | object { queued, submitting, submitted, unknown, failed, succeeded, canceled } | 不接受额外属性 |
| `items` | 是 | array&lt;object { itemId, position, compositionId, candidateId, title, scene, status, attempt, mediaId, mediaHref, reconciliationQueued }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="jobs-cancel"></a>

### jobs.cancel

类型：**写入**。契约位置：`operations[163]`。

Cancel all remaining queued items in a batch. In-flight items may still complete, and saved results stay readable.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `attemptsStarted` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `progress` | 是 | object { queued, submitting, submitted, unknown, failed, succeeded, canceled } | 不接受额外属性 |
| `items` | 是 | array&lt;object { itemId, position, compositionId, candidateId, title, scene, status, attempt, mediaId, mediaHref, reconciliationQueued }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="jobs-retry"></a>

### jobs.retry

类型：**写入**。契约位置：`operations[164]`。

Queue a new attempt for confirmed failures. Omit itemIds to retry all confirmed failures in the job.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `itemIds` | 否 | array&lt;string&gt; | 最少项 1；最多项 20；数组元素唯一；元素约束：最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `attemptsStarted` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `progress` | 是 | object { queued, submitting, submitted, unknown, failed, succeeded, canceled } | 不接受额外属性 |
| `items` | 是 | array&lt;object { itemId, position, compositionId, candidateId, title, scene, status, attempt, mediaId, mediaHref, reconciliationQueued }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="jobs-reconcile"></a>

### jobs.reconcile

类型：**写入**。契约位置：`operations[165]`。

Request a read-only provider lookup for items with unknown outcomes. Omit itemIds to look up all unknown items. Read jobs.read with a fresh step ID to see the outcome.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `itemIds` | 否 | array&lt;string&gt; | 最少项 1；最多项 20；数组元素唯一；元素约束：最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `mode` | 是 | "manual" / "autonomous" | — |
| `maxImages` | 否 | integer | 最小值 1；最大值 20 |
| `attemptsStarted` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `progress` | 是 | object { queued, submitting, submitted, unknown, failed, succeeded, canceled } | 不接受额外属性 |
| `items` | 是 | array&lt;object { itemId, position, compositionId, candidateId, title, scene, status, attempt, mediaId, mediaHref, reconciliationQueued }&gt; | 最多项 20；元素约束：不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="media-list"></a>

### media.list

类型：**读取**。契约位置：`operations[166]`。

List stored illustration images newest first. Filter by project, scene, exact scene revision, or job. Use media.read to see provider details.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `sceneRevision` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `jobId` | 否 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { mediaId, title, href, contentHref, jobId, itemId, projectId, scene, compositionId, candidateId, contentType, byteLength, sha256, width, height, createdAt }&gt; | 最多项 50；元素约束：不接受额外属性 |

<a id="media-read"></a>

### media.read

类型：**读取**。契约位置：`operations[167]`。

Read the link, scene and composition provenance, and provider metadata for a stored image.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `mediaId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `mediaId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `title` | 是 | string | 最长长度 300；正则 "\\S" |
| `href` | 是 | string | — |
| `contentHref` | 是 | string | — |
| `jobId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `itemId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `projectId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `scene` | 是 | object { sceneId, revision, title, href } | 不接受额外属性 |
| `compositionId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `candidateId` | 是 | string | 最长长度 128；正则 "^[A-Za-z0-9_-]+$" |
| `contentType` | 是 | "image/png" | — |
| `byteLength` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `sha256` | 是 | string | — |
| `width` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `height` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `createdAt` | 是 | string | — |
| `attempt` | 是 | object { number, requestId, provider, providerJobId, message, parameters, startedAt, updatedAt } | 不接受额外属性 |

客户端提示：

```json
{
  "resultLink": {
    "hrefField": "href",
    "labelField": "title"
  }
}
```

<a id="tasks-list"></a>

### tasks.list

类型：**读取**。契约位置：`operations[168]`。

Browse background writing, batches, media and external research together, newest first. Open the returned link for results and available actions. Batch children appear in their parent.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { kind, id, title, createdAt, status, href }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `nextOffset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

## 图库与场景构思

<a id="gallery-list"></a>

### gallery.list

类型：**读取**。契约位置：`operations[174]`。

List imported assets and generated media images in one gallery, newest first. Supports favorites, albums, trash, kind and text filters.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `scope` | 否 | "all" / "favorites" / "album" / "trash" | — |
| `albumId` | 否 | string | 最短长度 1；最长长度 128 |
| `kind` | 否 | "asset" / "media" | — |
| `query` | 否 | string | 最长长度 200 |
| `limit` | 否 | integer | 最小值 1；最大值 100 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 最多项 100；元素约束：不接受额外属性 |
| `total` | 是 | integer | 最小值 0 |

<a id="gallery-read"></a>

### gallery.read

类型：**读取**。契约位置：`operations[175]`。

Read one gallery image with its source, direct derivatives, all versions in the same idea, album memberships and work references.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `key` | 是 | string | 最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `item` | 是 | object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText } | 不接受额外属性 |
| `source` | 否 | object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText } | 不接受额外属性 |
| `derived` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 元素约束：不接受额外属性 |
| `versions` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 元素约束：不接受额外属性 |
| `albums` | 是 | array&lt;object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision }&gt; | 元素约束：不接受额外属性 |
| `usages` | 是 | array&lt;object { projectId, title, kind, href }&gt; | 元素约束：不接受额外属性 |

<a id="gallery-favorite"></a>

### gallery.favorite

类型：**写入**。契约位置：`operations[176]`。

Set the favorite flag for one or more gallery images. Send expectedRevisions to reject stale changes.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `keys` | 是 | array&lt;string&gt; | 最少项 1；最多项 100；元素约束：最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |
| `favorite` | 是 | boolean | — |
| `expectedRevisions` | 否 | object（键值映射） | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 元素约束：不接受额外属性 |

<a id="gallery-trash"></a>

### gallery.trash

类型：**写入**。契约位置：`operations[177]`。

Move selected gallery images to the recycle bin. Album memberships and derived images stay intact; existing work references remain readable.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `keys` | 是 | array&lt;string&gt; | 最少项 1；最多项 100；元素约束：最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |
| `expectedRevisions` | 否 | object（键值映射） | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 元素约束：不接受额外属性 |
| `usages` | 是 | array&lt;object { projectId, title, kind, href }&gt; | 元素约束：不接受额外属性 |

<a id="gallery-restore"></a>

### gallery.restore

类型：**写入**。契约位置：`operations[178]`。

Restore selected gallery images from the recycle bin.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `keys` | 是 | array&lt;string&gt; | 最少项 1；最多项 100；元素约束：最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |
| `expectedRevisions` | 否 | object（键值映射） | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText }&gt; | 元素约束：不接受额外属性 |

<a id="gallery-metadata-set"></a>

### gallery.metadata.set

类型：**写入**。契约位置：`operations[179]`。

Attach optional generation metadata (source parent, prompt, service, method, idea group and parameters) to an imported or generated image. Omitted fields stay unchanged; null clears a field.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `key` | 是 | string | 最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |
| `parentKey` | 否 | string / null | — |
| `prompt` | 否 | string / null | — |
| `service` | 否 | string / null | — |
| `method` | 否 | string / null | — |
| `groupId` | 否 | string / null | — |
| `parameters` | 否 | object（键值映射） / null | — |
| `sourceText` | 否 | string / null | — |
| `createdAt` | 否 | string / null | — |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `item` | 是 | object { key, kind, origin, assetId, mediaId, name, contentType, byteLength, sha256, contentHref, href, createdAt, width, height, favorite, deletedAt, revision, albumIds, usages, parentKey, prompt, service, method, groupId, parameters, sourceText } | 不接受额外属性 |

<a id="gallery-album-list"></a>

### gallery.album.list

类型：**读取**。契约位置：`operations[180]`。

List self-created gallery albums with the number of active images in each.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision }&gt; | 元素约束：不接受额外属性 |

<a id="gallery-album-create"></a>

### gallery.album.create

类型：**写入**。契约位置：`operations[181]`。

Create a gallery album. Album names are unique ignoring letter case.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `name` | 是 | string | 最短长度 1；最长长度 80 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `album` | 是 | object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision } | 不接受额外属性 |

<a id="gallery-album-rename"></a>

### gallery.album.rename

类型：**写入**。契约位置：`operations[182]`。

Rename an existing gallery album. Send expectedRevision to reject a stale album.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `albumId` | 是 | string | 最短长度 1；最长长度 128 |
| `name` | 是 | string | 最短长度 1；最长长度 80 |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `album` | 是 | object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision } | 不接受额外属性 |

<a id="gallery-album-delete"></a>

### gallery.album.delete

类型：**写入**。契约位置：`operations[183]`。

Delete an album and remove its memberships. The images themselves are not deleted.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `albumId` | 是 | string | 最短长度 1；最长长度 128 |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `albumId` | 是 | string | — |

<a id="gallery-album-add"></a>

### gallery.album.add

类型：**写入**。契约位置：`operations[184]`。

Add one or more gallery images to an album. Existing memberships are left unchanged.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `albumId` | 是 | string | 最短长度 1；最长长度 128 |
| `keys` | 是 | array&lt;string&gt; | 最少项 1；最多项 100；元素约束：最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `album` | 是 | object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision } | 不接受额外属性 |

<a id="gallery-album-remove"></a>

### gallery.album.remove

类型：**写入**。契约位置：`operations[185]`。

Remove one or more gallery images from an album without deleting the images.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `albumId` | 是 | string | 最短长度 1；最长长度 128 |
| `keys` | 是 | array&lt;string&gt; | 最少项 1；最多项 100；元素约束：最长长度 140；正则 "^(asset&#124;media):[^:\\s]{1,128}$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `album` | 是 | object { albumId, name, itemCount, coverHref, createdAt, updatedAt, revision } | 不接受额外属性 |

<a id="art-settings-read"></a>

### art.settings.read

类型：**读取**。契约位置：`operations[186]`。

Read image creation preferences and whether ComfyUI and GPT Image are configured with generate, edit and multi-candidate capabilities.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `promptPreview` | 是 | boolean | — |
| `textModelReady` | 是 | boolean | — |
| `defaultService` | 是 | "auto" / "comfyui" / "gpt-image" | — |
| `services` | 是 | array&lt;object { id, label, available, capabilities, message }&gt; | 元素约束：不接受额外属性 |
| `router` | 是 | object { baseUrl, model, protocol, size, quality, hasKey, activeSource } | 不接受额外属性 |

<a id="art-settings-change"></a>

### art.settings.change

类型：**写入**。契约位置：`operations[187]`。

Change prompt preview, default image service, and optional OpenAI-compatible image router configuration using optimistic revision checks.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `promptPreview` | 否 | boolean | — |
| `defaultService` | 否 | "auto" / "comfyui" / "gpt-image" | — |
| `router` | 否 | object { baseUrl, model, protocol, size, quality, apiKey } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `promptPreview` | 是 | boolean | — |
| `textModelReady` | 是 | boolean | — |
| `defaultService` | 是 | "auto" / "comfyui" / "gpt-image" | — |
| `services` | 是 | array&lt;object { id, label, available, capabilities, message }&gt; | 元素约束：不接受额外属性 |
| `router` | 是 | object { baseUrl, model, protocol, size, quality, hasKey, activeSource } | 不接受额外属性 |

<a id="art-branch-open"></a>

### art.branch.open

类型：**写入**。契约位置：`operations[188]`。

Open or create a concept branch for an image, a text source or a new independent idea. Returns conversation, draft and generation history for the branch.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `conceptId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `imageKey` | 否 | string | 最短长度 1；最长长度 160；正则 "^(asset&#124;media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$" |
| `initialText` | 否 | string | 最长长度 12000 |
| `title` | 否 | string | 最长长度 120 |
| `source` | 否 | object { kind, id, revision, text } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `concept` | 是 | object { conceptId, title, sourceKind, sourceId, sourceRevision, sourceText, createdAt, updatedAt } | 不接受额外属性 |
| `branch` | 是 | object { branchId, conceptId, imageKey, parentKey, href, createdAt } | 不接受额外属性 |
| `draft` | 是 | object { branchId, revision, text, updatedAt } | 不接受额外属性 |
| `messages` | 是 | array&lt;object { messageId, role, kind, content, status, imageKeys, createdAt, updatedAt, jobId }&gt; | 元素约束：不接受额外属性 |
| `groups` | 是 | array&lt;object { groupId, conceptId, branchId, referenceKey, prompt, service, method, count, status, parameters, createdAt, completedAt, items }&gt; | 元素约束：不接受额外属性 |

<a id="art-idea-list"></a>

### art.idea.list

类型：**读取**。契约位置：`operations[189]`。

List independent image concepts with their most recent branch image.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { conceptId, title, sourceKind, sourceId, sourceRevision, sourceText, createdAt, updatedAt, branchId, lastImageKey }&gt; | 元素约束：不接受额外属性 |

<a id="art-branch-read"></a>

### art.branch.read

类型：**读取**。契约位置：`operations[190]`。

Read a branch conversation, saved draft and grouped generation results.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `concept` | 是 | object { conceptId, title, sourceKind, sourceId, sourceRevision, sourceText, createdAt, updatedAt } | 不接受额外属性 |
| `branch` | 是 | object { branchId, conceptId, imageKey, parentKey, href, createdAt } | 不接受额外属性 |
| `draft` | 是 | object { branchId, revision, text, updatedAt } | 不接受额外属性 |
| `messages` | 是 | array&lt;object { messageId, role, kind, content, status, imageKeys, createdAt, updatedAt, jobId }&gt; | 元素约束：不接受额外属性 |
| `groups` | 是 | array&lt;object { groupId, conceptId, branchId, referenceKey, prompt, service, method, count, status, parameters, createdAt, completedAt, items }&gt; | 元素约束：不接受额外属性 |

<a id="art-draft-save"></a>

### art.draft.save

类型：**写入**。契约位置：`operations[191]`。

Save the branch draft with optimistic revision checking. Conflicts preserve the caller draft.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `text` | 是 | string | 最长长度 12000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `text` | 是 | string | — |
| `updatedAt` | 是 | integer | 最小值 0；最大值 9007199254740991 |

<a id="art-chat-send"></a>

### art.chat.send

类型：**写入**。契约位置：`operations[192]`。

Queue a real text-model conversation or prompt-refinement turn using the configured default text model.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `text` | 是 | string | 最短长度 1；最长长度 12000 |
| `generate` | 否 | object { mode, referenceKey, service, count, parameters } | 不接受额外属性 |
| `purpose` | 否 | "chat" / "prompt" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `groupId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `userMessage` | 是 | object { messageId, role, kind, content, status, imageKeys, createdAt, updatedAt, jobId } | 不接受额外属性 |
| `assistantMessage` | 是 | object { messageId, role, kind, content, status, imageKeys, createdAt, updatedAt, jobId } | 不接受额外属性 |

<a id="art-generate"></a>

### art.generate

类型：**写入**。契约位置：`operations[193]`。

Queue one, two or four real image generations. Edit uses the reference image; redraw reuses the text prompt without sending the image.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `prompt` | 是 | string | 最短长度 1；最长长度 12000 |
| `thought` | 否 | string | 最长长度 12000 |
| `promptJob` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `mode` | 是 | "generate" / "edit" / "redraw" | — |
| `referenceKey` | 否 | string | 最短长度 1；最长长度 160；正则 "^(asset&#124;media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$" |
| `service` | 否 | "auto" / "comfyui" / "gpt-image" | — |
| `count` | 否 | 1 / 2 / 4 | — |
| `parameters` | 否 | object { width, height, steps, cfg, seed, negativePrompt, size, quality } | 不接受额外属性 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `groupId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `conceptId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `referenceKey` | 否 | string | 最短长度 1；最长长度 160；正则 "^(asset&#124;media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$" |
| `prompt` | 是 | string | — |
| `service` | 是 | "comfyui" / "gpt-image" | — |
| `method` | 是 | "generate" / "edit" / "redraw" | — |
| `count` | 是 | 1 / 2 / 4 | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "partial" / "failed" / "unknown" / "canceled" | — |
| `parameters` | 是 | object（键值映射） | — |
| `createdAt` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `completedAt` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `items` | 是 | array&lt;object { itemId, position, status, error, imageKey, href, createdAt, updatedAt }&gt; | 元素约束：不接受额外属性 |

<a id="art-group-get"></a>

### art.group.get

类型：**读取**。契约位置：`operations[194]`。

Read one generation group and the status of every candidate.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `groupId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `groupId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `conceptId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `referenceKey` | 否 | string | 最短长度 1；最长长度 160；正则 "^(asset&#124;media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$" |
| `prompt` | 是 | string | — |
| `service` | 是 | "comfyui" / "gpt-image" | — |
| `method` | 是 | "generate" / "edit" / "redraw" | — |
| `count` | 是 | 1 / 2 / 4 | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "partial" / "failed" / "unknown" / "canceled" | — |
| `parameters` | 是 | object（键值映射） | — |
| `createdAt` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `completedAt` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `items` | 是 | array&lt;object { itemId, position, status, error, imageKey, href, createdAt, updatedAt }&gt; | 元素约束：不接受额外属性 |

<a id="art-group-retry"></a>

### art.group.retry

类型：**写入**。契约位置：`operations[195]`。

Manually requeue failed or unconfirmed candidates. Automatic workers never redispatch a running request.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `groupId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `itemIds` | 否 | array&lt;string&gt; | 最多项 4；元素约束：最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `groupId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `conceptId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `branchId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\s\\x00-\\x1f\\x7f]+$" |
| `referenceKey` | 否 | string | 最短长度 1；最长长度 160；正则 "^(asset&#124;media):[A-Za-z0-9_-]{1,128}(~[a-f0-9-]{36})?$" |
| `prompt` | 是 | string | — |
| `service` | 是 | "comfyui" / "gpt-image" | — |
| `method` | 是 | "generate" / "edit" / "redraw" | — |
| `count` | 是 | 1 / 2 / 4 | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "partial" / "failed" / "unknown" / "canceled" | — |
| `parameters` | 是 | object（键值映射） | — |
| `createdAt` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `completedAt` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `items` | 是 | array&lt;object { itemId, position, status, error, imageKey, href, createdAt, updatedAt }&gt; | 元素约束：不接受额外属性 |

## AI 实验室

<a id="lab-bootstrap"></a>

### lab.bootstrap

类型：**读取**。契约位置：`operations[196]`。

Web owner only. Read the AI lab workspace: prompts, custom skills, test cases, recent reports, and configured text models without secrets.

**输入 input**

空对象 `{}`，没有业务字段。

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `prompts` | 是 | array&lt;object { promptId, title, revision, activeVersion, previousVersion, updatedAt }&gt; | 元素约束：不接受额外属性 |
| `skills` | 是 | array&lt;object { skillId, title, revision, activeVersion, previousVersion, stepCount, updatedAt }&gt; | 元素约束：不接受额外属性 |
| `cases` | 是 | array&lt;object { caseId, title, input, expected, forbidden, allowedActions, split, status, sourceKind, sourceSnapshot, revision, createdAt, updatedAt }&gt; | 元素约束：不接受额外属性 |
| `jobs` | 是 | array&lt;object { jobId, kind, targetKind, targetId, status, progress, roundsUsed, budgetRounds, callsUsed, budgetCalls, createdAt, finishedAt, error }&gt; | 元素约束：不接受额外属性 |
| `models` | 是 | array&lt;object { modelId, model, isDefault }&gt; | 元素约束：不接受额外属性 |

<a id="lab-prompts-get"></a>

### lab.prompts.get

类型：**读取**。契约位置：`operations[197]`。

Web owner only. Read a prompt, its immutable version history, and the selected version. Omit version for the latest saved version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `version` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `system` | 是 | string | 最长长度 40000 |
| `template` | 是 | string | 最短长度 1；最长长度 40000 |
| `variables` | 是 | array&lt;string&gt; | 最多项 32；元素约束：最短长度 1；最长长度 80 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-prompts-save"></a>

### lab.prompts.save

类型：**写入**。契约位置：`operations[198]`。

Web owner only. Create a prompt or save a new immutable version with system instructions, task template, and variables. A candidate never replaces the active version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 否 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `system` | 是 | string | 最长长度 40000 |
| `template` | 是 | string | 最短长度 1；最长长度 40000 |
| `variables` | 是 | array&lt;string&gt; | 最多项 32；元素约束：最短长度 1；最长长度 80 |
| `note` | 否 | string | 最长长度 2000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `system` | 是 | string | 最长长度 40000 |
| `template` | 是 | string | 最短长度 1；最长长度 40000 |
| `variables` | 是 | array&lt;string&gt; | 最多项 32；元素约束：最短长度 1；最长长度 80 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-prompts-activate"></a>

### lab.prompts.activate

类型：**写入**。契约位置：`operations[199]`。

Web owner only. Manually activate an existing prompt version after an explicit author decision. The previous active version is retained for rollback.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `system` | 是 | string | 最长长度 40000 |
| `template` | 是 | string | 最短长度 1；最长长度 40000 |
| `variables` | 是 | array&lt;string&gt; | 最多项 32；元素约束：最短长度 1；最长长度 80 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-prompts-rollback"></a>

### lab.prompts.rollback

类型：**写入**。契约位置：`operations[200]`。

Web owner only. Manually roll back a prompt to its previous active version and retain the replaced version as the next rollback target.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `promptId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `system` | 是 | string | 最长长度 40000 |
| `template` | 是 | string | 最短长度 1；最长长度 40000 |
| `variables` | 是 | array&lt;string&gt; | 最多项 32；元素约束：最短长度 1；最长长度 80 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-skills-get"></a>

### lab.skills.get

类型：**读取**。契约位置：`operations[201]`。

Web owner only. Read a custom multi-step skill, its ordered model and safe tool steps, and its version history.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `version` | 否 | integer | 最小值 1；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `stepCount` | 是 | integer | 最小值 1；最大值 24 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `description` | 是 | string | 最长长度 4000 |
| `steps` | 是 | array&lt;object { kind, title, template, modelId } / object { kind, title, tool }&gt; | 最少项 1；最多项 24 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-skills-save"></a>

### lab.skills.save

类型：**写入**。契约位置：`operations[202]`。

Web owner only. Create a skill or save a new immutable candidate version with ordered text-model steps and safe deterministic tools. Candidates never auto-activate.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 否 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `description` | 是 | string | 最长长度 4000 |
| `steps` | 是 | array&lt;object { kind, title, template, modelId } / object { kind, title, tool }&gt; | 最少项 1；最多项 24 |
| `note` | 否 | string | 最长长度 2000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `stepCount` | 是 | integer | 最小值 1；最大值 24 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `description` | 是 | string | 最长长度 4000 |
| `steps` | 是 | array&lt;object { kind, title, template, modelId } / object { kind, title, tool }&gt; | 最少项 1；最多项 24 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-skills-activate"></a>

### lab.skills.activate

类型：**写入**。契约位置：`operations[203]`。

Web owner only. Manually activate a skill version and retain the previously active version for rollback.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `stepCount` | 是 | integer | 最小值 1；最大值 24 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `description` | 是 | string | 最长长度 4000 |
| `steps` | 是 | array&lt;object { kind, title, template, modelId } / object { kind, title, tool }&gt; | 最少项 1；最多项 24 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-skills-rollback"></a>

### lab.skills.rollback

类型：**写入**。契约位置：`operations[204]`。

Web owner only. Manually roll back a skill to its previous active version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `skillId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `activeVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `previousVersion` | 是 | integer / null | — |
| `stepCount` | 是 | integer | 最小值 1；最大值 24 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |
| `version` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `description` | 是 | string | 最长长度 4000 |
| `steps` | 是 | array&lt;object { kind, title, template, modelId } / object { kind, title, tool }&gt; | 最少项 1；最多项 24 |
| `note` | 是 | string / null | — |
| `origin` | 是 | "manual" / "optimize" | — |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `versions` | 是 | array&lt;object { version, title, note, origin, createdAt, isActive }&gt; | 元素约束：不接受额外属性 |

<a id="lab-cases-save"></a>

### lab.cases.save

类型：**写入**。契约位置：`operations[205]`。

Web owner only. Create or edit a manual test case with fixed input, expected facts, forbidden content, allowed actions, and tuning or review split.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `caseId` | 否 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 否 | integer | 最小值 0；最大值 9007199254740991 |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `input` | 是 | string | 最短长度 1；最长长度 20000 |
| `expected` | 是 | string | 最长长度 4000 |
| `forbidden` | 是 | string | 最长长度 4000 |
| `allowedActions` | 是 | string | 最长长度 4000 |
| `split` | 是 | "tuning" / "review" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `caseId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `input` | 是 | string | 最短长度 1；最长长度 20000 |
| `expected` | 是 | string | 最长长度 4000 |
| `forbidden` | 是 | string | 最长长度 4000 |
| `allowedActions` | 是 | string | 最长长度 4000 |
| `split` | 是 | "tuning" / "review" | — |
| `status` | 是 | "active" / "suggested" / "dismissed" | — |
| `sourceKind` | 是 | "manual" / "failure" / "ai" | — |
| `sourceSnapshot` | 是 | string / null | — |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |

<a id="lab-cases-import_failure"></a>

### lab.cases.import_failure

类型：**写入**。契约位置：`operations[206]`。

Web owner only. Save a clearly marked failure-import case with the original failure snapshot preserved as evidence. It does not modify the source task or gallery.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `input` | 是 | string | 最短长度 1；最长长度 20000 |
| `expected` | 是 | string | 最长长度 4000 |
| `forbidden` | 是 | string | 最长长度 4000 |
| `allowedActions` | 是 | string | 最长长度 4000 |
| `split` | 是 | "tuning" / "review" | — |
| `sourceSnapshot` | 是 | string | 最短长度 1；最长长度 20000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `caseId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `input` | 是 | string | 最短长度 1；最长长度 20000 |
| `expected` | 是 | string | 最长长度 4000 |
| `forbidden` | 是 | string | 最长长度 4000 |
| `allowedActions` | 是 | string | 最长长度 4000 |
| `split` | 是 | "tuning" / "review" | — |
| `status` | 是 | "active" / "suggested" / "dismissed" | — |
| `sourceKind` | 是 | "manual" / "failure" / "ai" | — |
| `sourceSnapshot` | 是 | string / null | — |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |

<a id="lab-cases-review"></a>

### lab.cases.review

类型：**写入**。契约位置：`operations[207]`。

Web owner only. Accept or dismiss an AI-suggested case. Suggested cases are never used in trials until explicitly accepted.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `caseId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `action` | 是 | "accept" / "dismiss" | — |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `caseId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `title` | 是 | string | 最短长度 1；最长长度 200 |
| `input` | 是 | string | 最短长度 1；最长长度 20000 |
| `expected` | 是 | string | 最长长度 4000 |
| `forbidden` | 是 | string | 最长长度 4000 |
| `allowedActions` | 是 | string | 最长长度 4000 |
| `split` | 是 | "tuning" / "review" | — |
| `status` | 是 | "active" / "suggested" / "dismissed" | — |
| `sourceKind` | 是 | "manual" / "failure" / "ai" | — |
| `sourceSnapshot` | 是 | string / null | — |
| `revision` | 是 | integer | 最小值 0；最大值 9007199254740991 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `updatedAt` | 是 | string | 最短长度 1；最长长度 64 |

<a id="lab-cases-expand"></a>

### lab.cases.expand

类型：**写入**。契约位置：`operations[208]`。

Web owner only. Queue one real model call to propose additional test cases. Proposals are saved as suggestions for author review, not accepted automatically.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `topic` | 是 | string | 最短长度 1；最长长度 2000 |
| `count` | 是 | integer | 最小值 1；最大值 8 |
| `split` | 是 | "tuning" / "review" | — |
| `modelId` | 否 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `kind` | 是 | "expand_cases" / "trial" / "optimize" | — |
| `targetKind` | 是 | "prompt" / "skill" / "cases" / null | — |
| `targetId` | 是 | string / null | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "budget_exhausted" / "cancelled" | — |
| `progress` | 是 | integer | 最小值 0；最大值 100 |
| `roundsUsed` | 是 | integer | 最小值 0 |
| `budgetRounds` | 是 | integer | 最小值 0 |
| `callsUsed` | 是 | integer | 最小值 0 |
| `budgetCalls` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `error` | 是 | string / null | — |
| `spec` | 是 | 任意 JSON | — |
| `result` | 是 | 任意 JSON | — |

<a id="lab-jobs-create_trial"></a>

### lab.jobs.create_trial

类型：**写入**。契约位置：`operations[209]`。

Web owner only. Queue an A/B or independent review run using fixed case snapshots and pinned model connections. Normal trials use tuning cases only; review runs use the independent review split only. No active version is changed.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `targetKind` | 是 | "prompt" / "skill" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `baseVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `candidateVersion` | 否 | integer | 最小值 1；最大值 9007199254740991 |
| `caseIds` | 是 | array&lt;string&gt; | 最少项 1；最多项 50；元素约束：最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `repeats` | 否 | integer | 最小值 1；最大值 3 |
| `purpose` | 否 | "trial" / "review" | — |
| `budgetCalls` | 否 | integer | 最小值 1；最大值 200 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `kind` | 是 | "expand_cases" / "trial" / "optimize" | — |
| `targetKind` | 是 | "prompt" / "skill" / "cases" / null | — |
| `targetId` | 是 | string / null | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "budget_exhausted" / "cancelled" | — |
| `progress` | 是 | integer | 最小值 0；最大值 100 |
| `roundsUsed` | 是 | integer | 最小值 0 |
| `budgetRounds` | 是 | integer | 最小值 0 |
| `callsUsed` | 是 | integer | 最小值 0 |
| `budgetCalls` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `error` | 是 | string / null | — |
| `spec` | 是 | 任意 JSON | — |
| `result` | 是 | 任意 JSON | — |

<a id="lab-jobs-optimize"></a>

### lab.jobs.optimize

类型：**写入**。契约位置：`operations[210]`。

Web owner only. Queue a real multi-round optimization within explicit round and model-call budgets. Only tuning cases are used; each round saves a candidate version and never activates it. The review split remains untouched.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `targetKind` | 是 | "prompt" / "skill" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `baseVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `caseIds` | 是 | array&lt;string&gt; | 最少项 1；最多项 50；元素约束：最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `rounds` | 是 | integer | 最小值 1；最大值 12 |
| `maxCalls` | 是 | integer | 最小值 1；最大值 200 |
| `modelId` | 否 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `kind` | 是 | "expand_cases" / "trial" / "optimize" | — |
| `targetKind` | 是 | "prompt" / "skill" / "cases" / null | — |
| `targetId` | 是 | string / null | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "budget_exhausted" / "cancelled" | — |
| `progress` | 是 | integer | 最小值 0；最大值 100 |
| `roundsUsed` | 是 | integer | 最小值 0 |
| `budgetRounds` | 是 | integer | 最小值 0 |
| `callsUsed` | 是 | integer | 最小值 0 |
| `budgetCalls` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `error` | 是 | string / null | — |
| `spec` | 是 | 任意 JSON | — |
| `result` | 是 | 任意 JSON | — |

<a id="lab-jobs-get"></a>

### lab.jobs.get

类型：**读取**。契约位置：`operations[211]`。

Web owner only. Read one lab job with budget use, round count, attempt outputs, rule checks, model-reported identities, and report. Use a fresh step while polling.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `kind` | 是 | "expand_cases" / "trial" / "optimize" | — |
| `targetKind` | 是 | "prompt" / "skill" / "cases" / null | — |
| `targetId` | 是 | string / null | — |
| `status` | 是 | "queued" / "running" / "succeeded" / "failed" / "budget_exhausted" / "cancelled" | — |
| `progress` | 是 | integer | 最小值 0；最大值 100 |
| `roundsUsed` | 是 | integer | 最小值 0 |
| `budgetRounds` | 是 | integer | 最小值 0 |
| `callsUsed` | 是 | integer | 最小值 0 |
| `budgetCalls` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `error` | 是 | string / null | — |
| `spec` | 是 | 任意 JSON | — |
| `result` | 是 | 任意 JSON | — |

<a id="lab-jobs-list"></a>

### lab.jobs.list

类型：**读取**。契约位置：`operations[212]`。

Web owner only. List recent lab reports and queued or running jobs, optionally filtered by job kind.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `kind` | 否 | "expand_cases" / "trial" / "optimize" | — |
| `limit` | 否 | integer | 最小值 1；最大值 100 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { jobId, kind, targetKind, targetId, status, progress, roundsUsed, budgetRounds, callsUsed, budgetCalls, createdAt, finishedAt, error }&gt; | 元素约束：不接受额外属性 |

<a id="lab-reviews-create"></a>

### lab.reviews.create

类型：**写入**。契约位置：`operations[213]`。

Web owner only. Create or reopen an isolated blind review for a completed two-version trial. Each case and repeat is paired by case id, with the left and right version order randomized and hidden until the author decides. This never activates a version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `targetKind` | 是 | "prompt" / "skill" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `purpose` | 是 | "trial" / "review" | — |
| `baseVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `candidateVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `total` | 是 | integer | 最小值 0 |
| `decided` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `items` | 是 | array&lt;object { itemIndex, caseId, caseTitle, caseInput, repeat, revision, left, right, decision, revealed, reveal }&gt; | 元素约束：不接受额外属性 |

<a id="lab-reviews-get"></a>

### lab.reviews.get

类型：**读取**。契约位置：`operations[214]`。

Web owner only. Read a saved blind review for replay. Version identities and attempt details remain hidden for undecided items and are revealed only after a decision.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `targetKind` | 是 | "prompt" / "skill" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `purpose` | 是 | "trial" / "review" | — |
| `baseVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `candidateVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `total` | 是 | integer | 最小值 0 |
| `decided` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `items` | 是 | array&lt;object { itemIndex, caseId, caseTitle, caseInput, repeat, revision, left, right, decision, revealed, reveal }&gt; | 元素约束：不接受额外属性 |

<a id="lab-reviews-list"></a>

### lab.reviews.list

类型：**读取**。契约位置：`operations[215]`。

Web owner only. List saved blind reviews in the isolated lab evaluation area for replay.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { reviewId, jobId, targetKind, targetId, purpose, baseVersion, candidateVersion, total, decided, createdAt, finishedAt }&gt; | 元素约束：不接受额外属性 |

<a id="lab-reviews-decide"></a>

### lab.reviews.decide

类型：**写入**。契约位置：`operations[216]`。

Web owner only. Save the author's blind choice (left, right, tie, or neither acceptable) for one matched result and reveal the version mapping and attempt details. It never changes the active prompt or skill version.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `itemIndex` | 是 | integer | 最小值 0；最大值 10000 |
| `decision` | 是 | "left" / "right" / "tie" / "unqualified" | — |
| `expectedRevision` | 是 | integer | 最小值 0；最大值 9007199254740991 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `jobId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `targetKind` | 是 | "prompt" / "skill" | — |
| `targetId` | 是 | string | 最短长度 1；最长长度 100；正则 "^[A-Za-z0-9][A-Za-z0-9_-]*$" |
| `purpose` | 是 | "trial" / "review" | — |
| `baseVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `candidateVersion` | 是 | integer | 最小值 1；最大值 9007199254740991 |
| `total` | 是 | integer | 最小值 0 |
| `decided` | 是 | integer | 最小值 0 |
| `createdAt` | 是 | string | 最短长度 1；最长长度 64 |
| `finishedAt` | 是 | string / null | — |
| `items` | 是 | array&lt;object { itemIndex, caseId, caseTitle, caseInput, repeat, revision, left, right, decision, revealed, reveal }&gt; | 元素约束：不接受额外属性 |

## 最近写作与资产审阅

<a id="manuscript-recent"></a>

### manuscript.recent

类型：**读取**。契约位置：`operations[169]`。

List diaries, drafts and scenes by their latest persisted edit across web, assistants and generation. Read-only browsing does not change this order. Older records without edit timestamps use updatedAt 0. Page with limit and offset.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `limit` | 否 | integer | 最小值 1；最大值 50；声明默认值 20 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { kind, id, title, revision, href, sceneId, updatedAt }&gt; | 最多项 50；元素约束：不接受额外属性 |
| `nextOffset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

<a id="provenance-activity-list"></a>

### provenance.activity.list

类型：**读取**。契约位置：`operations[170]`。

Read asset authorship, review notes and newest-first activity. human/harness filter by contribution flags; co_authored requires both. Counts cover the whole project (or workspace) before other filters. Unattached assets appear in project inboxes. limit and offset page states and events independently.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\u0000\\uD800-\\uDFFF]+$" |
| `resourceKind` | 否 | "project" / "character" / "entity" / "chapter" / "scene" / "draft" / "decision" / "question" / "fact" / "asset" / "source" / "diary" | — |
| `resourceId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\u0000\\uD800-\\uDFFF]+$" |
| `reviewStatus` | 否 | "unseen_ai" / "human_draft" / "discuss" / "reviewed" | — |
| `actorKind` | 否 | "human" / "harness" / "co_authored" | — |
| `limit` | 否 | integer | 最小值 1；最大值 100；声明默认值 50 |
| `offset` | 否 | integer | 最小值 0；最大值 9007199254740991；声明默认值 0 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `states` | 是 | array&lt;object { resourceKind, resourceId, projectId, title, createdByKind, createdByLabel, createdAt, lastEditedByKind, lastEditedByLabel, lastEditedAt, lastRevision, hasHumanEdit, hasHarnessEdit, coAuthored, reviewStatus, reviewNote, reviewUpdatedAt, reviewUpdatedByLabel }&gt; | 元素约束：不接受额外属性 |
| `events` | 是 | array&lt;object { eventId, resourceKind, resourceId, projectId, revision, operationId, action, actorKind, actorLabel, namespace, summary, createdAt }&gt; | 元素约束：不接受额外属性 |
| `counts` | 是 | object { unseenAi, discuss, humanDraft, reviewed, coAuthored } | 不接受额外属性 |

<a id="provenance-review-set"></a>

### provenance.review.set

类型：**写入**。契约位置：`operations[171]`。

Set an existing resource review status and optional discussion note (up to 2000 characters). Omitted note clears the old note. Legacy content retains unknown authorship. Review records the authenticated caller without counting a review as a content edit. Subsequent Harness edits reset status to unseen_ai.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `resourceKind` | 是 | "project" / "character" / "entity" / "chapter" / "scene" / "draft" / "decision" / "question" / "fact" / "asset" / "source" / "diary" | — |
| `resourceId` | 是 | string | 最短长度 1；最长长度 128；正则 "^[^\\u0000\\uD800-\\uDFFF]+$" |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\u0000\\uD800-\\uDFFF]+$" |
| `status` | 是 | "unseen_ai" / "human_draft" / "discuss" / "reviewed" | — |
| `expectedRevision` | 否 | integer | 最小值 1；Only review the exact current revision. A newer revision returns 409. |
| `note` | 否 | string | 最长长度 2000 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `resourceKind` | 是 | "project" / "character" / "entity" / "chapter" / "scene" / "draft" / "decision" / "question" / "fact" / "asset" / "source" / "diary" | — |
| `resourceId` | 是 | string | — |
| `projectId` | 否 | string | — |
| `title` | 是 | string | — |
| `createdByKind` | 是 | "human" / "harness" / "legacy" | — |
| `createdByLabel` | 是 | string | — |
| `createdAt` | 是 | string | — |
| `lastEditedByKind` | 是 | "human" / "harness" / "legacy" | — |
| `lastEditedByLabel` | 是 | string | — |
| `lastEditedAt` | 是 | string | — |
| `lastRevision` | 否 | integer | 最小值 0 |
| `hasHumanEdit` | 是 | boolean | — |
| `hasHarnessEdit` | 是 | boolean | — |
| `coAuthored` | 是 | boolean | — |
| `reviewStatus` | 是 | "unseen_ai" / "human_draft" / "discuss" / "reviewed" | — |
| `reviewNote` | 否 | string | — |
| `reviewUpdatedAt` | 否 | string | — |
| `reviewUpdatedByLabel` | 否 | string | — |

<a id="workspace-search"></a>

### workspace.search

类型：**读取**。契约位置：`operations[172]`。

Search current assets across projects, characters, entities, chapters, scenes and drafts, decisions, questions, facts, images/audio, sources and diaries. Case-insensitive literal space-separated tokens must all match. Includes current and adopted scene prose, entry text and thumbnails. Filter by authorship and review status; total is before limit.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `projectId` | 否 | string | 最短长度 1；最长长度 128；正则 "^[^\\u0000\\uD800-\\uDFFF]+$" |
| `query` | 否 | string | 最长长度 2000 |
| `kinds` | 否 | array&lt;"project" / "character" / "entity" / "chapter" / "scene" / "draft" / "decision" / "question" / "fact" / "asset" / "source" / "diary"&gt; | 最多项 12；数组元素唯一 |
| `actorKind` | 否 | "human" / "harness" / "co_authored" | — |
| `reviewStatus` | 否 | "unseen_ai" / "human_draft" / "discuss" / "reviewed" | — |
| `limit` | 否 | integer | 最小值 1；最大值 100；声明默认值 50 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `items` | 是 | array&lt;object { resourceKind, resourceId, projectId, title, summary, excerpt, href, revision, thumbnailAssetId, provenance, updatedAt, meta }&gt; | 元素约束：不接受额外属性 |
| `total` | 是 | integer | 最小值 0 |

<a id="workspace-today"></a>

### workspace.today

类型：**读取**。契约位置：`operations[173]`。

Read Today overview in one query: newest unseen AI/discuss review items, unused records, and projects with profile summaries and aggregated scene/canon progress counts.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewLimit` | 否 | integer | 最小值 1；最大值 50；声明默认值 12 |
| `recordLimit` | 否 | integer | 最小值 1；最大值 50；声明默认值 10 |
| `projectLimit` | 否 | integer | 最小值 1；最大值 50；声明默认值 12 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `reviewItems` | 是 | array&lt;object { resourceKind, resourceId, projectId, title, createdByKind, createdByLabel, createdAt, lastEditedByKind, lastEditedByLabel, lastEditedAt, lastRevision, hasHumanEdit, hasHarnessEdit, coAuthored, reviewStatus, reviewNote, reviewUpdatedAt, reviewUpdatedByLabel }&gt; | 元素约束：不接受额外属性 |
| `unusedRecords` | 是 | array&lt;object { noteId, title, untitled, body, diaryDate, revision, href, projectId }&gt; | 元素约束：不接受额外属性 |
| `projects` | 是 | array&lt;object { projectId, title, summary, counts }&gt; | 元素约束：不接受额外属性 |
| `totalProjects` | 是 | integer | 最小值 0；最大值 9007199254740991 |

<a id="navigation-resolve"></a>

### navigation.resolve

类型：**读取**。契约位置：`operations[217]`。

Resolve a legacy or resource URL into its canonical project workbench URL and focus scene in a single hop. Historical ?revision= URLs intentionally remain unresolved so clients can render read-only archives.

**输入 input**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `path` | 是 | string | 最短长度 1；最长长度 2048 |

**输出 result**

| 字段 | 必填 | 类型或枚举 | 约束 |
| --- | --- | --- | --- |
| `resolved` | 是 | boolean | — |
| `targetUrl` | 否 | string | — |
| `projectId` | 否 | string | — |
| `step` | 否 | "world" / "cast" / "story" / "canon" / "gallery" / "export" | — |
| `focusKind` | 否 | string | — |
| `focusId` | 否 | string | — |
| `sceneId` | 否 | string | — |
