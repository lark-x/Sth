import { randomUUID } from 'node:crypto';
import { Type, type Static } from '@sinclair/typebox';
import { isValidApiKey, parseHttpBaseUrl, sealModelSecret } from '../ai/index.ts';
import { defaultModel } from '../annotations/models.ts';
import { defineOperation, OperationError } from '../core/index.ts';
import {
  artDDL,
  branchStateSchema,
  draftSchema,
  generateOptions,
  groupSchema,
  id,
  ideaSchema,
  imageKey,
  messageSchema,
  protocolSchema,
  revision,
  serviceId,
  settingsSchema,
  sourceInputSchema,
  strict,
  type ArtImageMetadata,
  type ConceptRow,
} from './contracts.ts';
import type { ArtRouterProtocol } from './providers.ts';
import {
  addInitialThought,
  artImageHref,
  artMetadata,
  assertText,
  branchState,
  chatSnapshot,
  cleanTitle,
  conceptDto,
  createBranch,
  createConcept,
  imageExists,
  invalid,
  now,
  prepareGeneration,
  queueGeneration,
  readArtImageBinary,
  readArtRouterRuntime,
  readDraft,
  readGroup,
  readRouterRow,
  readSettings,
  readSettingsRow,
  requireAuthor,
  requireBranch,
  requireConcept,
  titleFromText,
  updateTitle,
  type GenerationPlan,
} from './storage.ts';

export {
  artDDL,
  artImageHref,
  artMetadata,
  branchState as readArtBranchState,
  queueGeneration,
  readArtImageBinary,
  readArtRouterRuntime,
  readGroup as readArtGroup,
  readSettings as readArtSettings,
  type ArtImageMetadata,
  type GenerationPlan,
};

export const artOperations = [
  defineOperation({
    id: 'art.settings.read', effect: 'read',
    description: 'Read image creation preferences and whether ComfyUI and GPT Image are configured with generate, edit and multi-candidate capabilities.',
    inputSchema: Type.Object({}, strict), outputSchema: settingsSchema,
    run(_, { db }) { return readSettings(db); },
  }),
  defineOperation({
    id: 'art.settings.change', effect: 'write',
    description: 'Change prompt preview, default image service, and optional OpenAI-compatible image router configuration using optimistic revision checks.',
    inputSchema: Type.Object({
      expectedRevision: revision,
      promptPreview: Type.Optional(Type.Boolean()),
      defaultService: Type.Optional(serviceId),
      router: Type.Optional(Type.Object({
        baseUrl: Type.String({ maxLength: 512 }),
        model: Type.String({ maxLength: 200 }),
        protocol: Type.Optional(protocolSchema),
        size: Type.Optional(Type.String({ maxLength: 32 })),
        quality: Type.Optional(Type.String({ maxLength: 32 })),
        apiKey: Type.Optional(Type.String({ maxLength: 4096 })),
      }, strict)),
    }, strict),
    outputSchema: settingsSchema,
    run(input, { db, namespace }) {
      requireAuthor(namespace);
      const current = readSettingsRow(db);
      if (Number(current.revision) !== input.expectedRevision) {
        throw new OperationError(409, 'art_settings_conflict', '绘图设置已在别处更新，请重新读取。');
      }
      if (input.router) {
        const rawUrl = input.router.baseUrl.trim();
        const model = input.router.model.trim();
        if (!rawUrl && !model) {
          db.prepare(`INSERT INTO art_router_config(singleton, base_url, model, protocol, size, quality, secret)
            VALUES (1, '', '', 'auto', '1024x1024', 'auto', NULL)
            ON CONFLICT(singleton) DO UPDATE SET base_url='', model='', protocol='auto', size='1024x1024', quality='auto', secret=NULL`).run();
        } else {
          const url = parseHttpBaseUrl(rawUrl);
          if (!url) {
            throw new OperationError(400, 'art_router_invalid', '请填写有效的模型路由地址（如 http://192.168.1.2:3425/v1）。');
          }
          if (!model || !/^[^\s\p{Cc}\p{Surrogate}]{1,200}$/u.test(model)) {
            throw new OperationError(400, 'art_router_invalid', '请选择或填写有效的绘图模型名。');
          }
          const size = input.router.size?.trim() || '1024x1024';
          if (!/^\d{2,5}x\d{2,5}$/.test(size)) {
            throw new OperationError(400, 'art_router_invalid', '画幅尺寸格式应为 宽x高（如 1024x1024）。');
          }
          const quality = input.router.quality?.trim() || 'auto';
          if (!/^[A-Za-z0-9_-]{1,32}$/.test(quality)) {
            throw new OperationError(400, 'art_router_invalid', '画质参数格式无效。');
          }
          const protocol: ArtRouterProtocol = input.router.protocol === 'images' || input.router.protocol === 'chat'
            ? input.router.protocol : 'auto';
          const normalized = url.href.replace(/\/+$/, '');
          const rawKey = input.router.apiKey?.trim();
          if (rawKey && !isValidApiKey(rawKey)) {
            throw new OperationError(400, 'art_router_invalid', '请检查密钥格式。');
          }
          const existing = readRouterRow(db);
          let secret: string | null = null;
          if (rawKey) {
            secret = sealModelSecret(db, 'art-router:' + normalized, rawKey);
          } else if (input.router.apiKey === undefined && existing.secret && String(existing.base_url) === normalized) {
            secret = String(existing.secret);
          }
          db.prepare(`INSERT INTO art_router_config(singleton, base_url, model, protocol, size, quality, secret)
            VALUES (1, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(singleton) DO UPDATE SET base_url=excluded.base_url, model=excluded.model,
              protocol=excluded.protocol, size=excluded.size, quality=excluded.quality, secret=excluded.secret`)
            .run(normalized, model, protocol, size, quality, secret);
        }
      }
      db.prepare(`UPDATE art_settings SET revision = revision + 1, prompt_preview = ?, default_service = ? WHERE singleton = 1`)
        .run(input.promptPreview === undefined ? current.prompt_preview : Number(input.promptPreview),
          input.defaultService === undefined ? current.default_service : input.defaultService);
      return readSettings(db);
    },
  }),
  defineOperation({
    id: 'art.branch.open', effect: 'write',
    description: 'Open or create a concept branch for an image, a text source or a new independent idea. Returns conversation, draft and generation history for the branch.',
    inputSchema: Type.Object({
      conceptId: Type.Optional(id),
      imageKey: Type.Optional(imageKey),
      initialText: Type.Optional(Type.String({ maxLength: 12_000 })),
      title: Type.Optional(Type.String({ maxLength: 120 })),
      source: Type.Optional(sourceInputSchema()),
    }, strict),
    outputSchema: branchStateSchema,
    run(input, { db }) {
      assertText(input.initialText, '感想');
      assertText(input.title, '标题');
      if (input.source) assertText(input.source.text, '来源文字');
      let conceptId = input.conceptId;
      if (conceptId) requireConcept(db, conceptId);
      if (input.imageKey) {
        imageExists(db, input.imageKey);
        const existing = db.prepare(`SELECT b.branch_id, b.concept_id FROM art_branches b
          JOIN art_concepts c ON c.concept_id = b.concept_id WHERE b.image_key = ? ORDER BY b.created_at LIMIT 1`).get(input.imageKey) as
          { branch_id: string; concept_id: string } | undefined;
        if (existing) {
          if (conceptId && conceptId !== existing.concept_id) {
            // A picture has one owning concept; opening it from another concept still returns its original branch.
            conceptId = existing.concept_id;
          }
          return branchState(db, existing.branch_id);
        }
        const metadata = db.prepare('SELECT concept_id, parent_key FROM art_image_metadata WHERE image_key = ?').get(input.imageKey) as
          { concept_id: string | null; parent_key: string | null } | undefined;
        if (metadata?.concept_id) conceptId = metadata.concept_id;
        if (conceptId) requireConcept(db, conceptId);
        else {
          conceptId = createConcept(db, {
            title: cleanTitle(input.title, titleFromText(input.initialText)),
            ...(input.source ? { sourceKind: input.source.kind, sourceId: input.source.id, sourceRevision: input.source.revision, sourceText: input.source.text } : {}),
          });
        }
        const parentKey = metadata?.parent_key ?? undefined;
        const branchId = createBranch(db, conceptId, input.imageKey, parentKey);
        if (!metadata) {
          db.prepare(`INSERT INTO art_image_metadata(image_key, concept_id, parent_key, method, created_at) VALUES (?, ?, ?, 'import', ?)`)
            .run(input.imageKey, conceptId, parentKey ?? null, now());
        }
        addInitialThought(db, branchId, input.initialText);
        db.prepare('UPDATE art_concepts SET updated_at = ? WHERE concept_id = ?').run(now(), conceptId);
        return branchState(db, branchId);
      }
      if (conceptId) {
        const root = db.prepare('SELECT branch_id FROM art_branches WHERE concept_id = ? AND image_key IS NULL').get(conceptId) as
          { branch_id: string } | undefined;
        const branchId = root?.branch_id ?? createBranch(db, conceptId);
        addInitialThought(db, branchId, input.initialText);
        db.prepare('UPDATE art_concepts SET updated_at = ? WHERE concept_id = ?').run(now(), conceptId);
        return branchState(db, branchId);
      }
      conceptId = createConcept(db, {
        title: cleanTitle(input.title, titleFromText(input.initialText)),
        ...(input.source ? { sourceKind: input.source.kind, sourceId: input.source.id, sourceRevision: input.source.revision, sourceText: input.source.text } : {}),
      });
      const branchId = createBranch(db, conceptId);
      addInitialThought(db, branchId, input.initialText);
      return branchState(db, branchId);
    },
  }),
  defineOperation({
    id: 'art.idea.list', effect: 'read',
    description: 'List independent image concepts with their most recent branch image.',
    inputSchema: Type.Object({}, strict),
    outputSchema: Type.Object({ items: Type.Array(ideaSchema) }, strict),
    run(_, { db }) {
      const items = db.prepare(`SELECT c.*, b.branch_id, b.image_key AS last_image_key
        FROM art_concepts c JOIN art_branches b ON b.branch_id=(
          SELECT a.branch_id FROM art_branches a JOIN art_drafts d ON d.branch_id=a.branch_id
          WHERE a.concept_id=c.concept_id AND (trim(d.text)<>'' OR EXISTS (
            SELECT 1 FROM art_messages m WHERE m.branch_id=a.branch_id))
          ORDER BY max(d.updated_at, COALESCE((SELECT max(updated_at) FROM art_messages m WHERE m.branch_id=a.branch_id),0)) DESC LIMIT 1)
        ORDER BY c.updated_at DESC, c.rowid DESC`).all().map(row => ({
        branchId: String(row.branch_id),
        ...conceptDto(row as ConceptRow),
        ...(row.last_image_key ? { lastImageKey: String(row.last_image_key) } : {}),
      }));
      return { items };
    },
  }),
  defineOperation({
    id: 'art.branch.read', effect: 'read',
    description: 'Read a branch conversation, saved draft and grouped generation results.',
    inputSchema: Type.Object({ branchId: id }, strict), outputSchema: branchStateSchema,
    run({ branchId }, { db }) { return branchState(db, branchId); },
  }),
  defineOperation({
    id: 'art.draft.save', effect: 'write',
    description: 'Save the branch draft with optimistic revision checking. Conflicts preserve the caller draft.',
    inputSchema: Type.Object({ branchId: id, expectedRevision: revision, text: Type.String({ maxLength: 12_000 }) }, strict),
    outputSchema: draftSchema,
    run({ branchId, expectedRevision, text }, { db }) {
      assertText(text, '草稿');
      requireBranch(db, branchId);
      const draft = readDraft(db, branchId);
      if (draft.revision !== expectedRevision) {
        throw new OperationError(409, 'art_draft_conflict', '草稿已在别处更新，本地内容已保留。');
      }
      const at = now();
      db.prepare('UPDATE art_drafts SET revision = revision + 1, text = ?, updated_at = ? WHERE branch_id = ?').run(text, at, branchId);
      updateTitle(db, branchId, text, at);
      return { branchId, revision: expectedRevision + 1, text, updatedAt: at };
    },
  }),
  defineOperation({
    id: 'art.chat.send', effect: 'write',
    description: 'Queue a real text-model conversation or prompt-refinement turn using the configured default text model.',
    inputSchema: Type.Object({
      branchId: id,
      text: Type.String({ minLength: 1, maxLength: 12_000 }),
      generate: Type.Optional(generateOptions),
      purpose: Type.Optional(Type.Union([Type.Literal('chat'), Type.Literal('prompt')])),
    }, strict),
    outputSchema: Type.Object({
      jobId: id, groupId: Type.Optional(id), branchId: id, userMessage: messageSchema, assistantMessage: messageSchema,
    }, strict),
    run({ branchId, text, purpose = 'chat', generate }, { db, namespace }) {
      requireAuthor(namespace);
      assertText(text, '消息', true);
      requireBranch(db, branchId);
      const model = defaultModel(db);
      if (generate && purpose !== 'prompt') invalid('只有整理提示词时可以接着出图。');
      const jobId = randomUUID();
      const plan = generate ? prepareGeneration(db, branchId, generate, text.trim(), jobId) : undefined;
      const snapshot = chatSnapshot(db, branchId, purpose, text.trim());
      const at = now();
      const kind: 'chat' | 'prompt' = purpose === 'prompt' ? 'prompt' : 'chat';
      const userMessageId = randomUUID();
      const assistantMessageId = randomUUID();
      const assistantContent = purpose === 'prompt' ? '正在整理提示词…' : '正在思考画面…';
      db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, image_keys_json, created_at, updated_at)
        VALUES (?, ?, 'user', ?, ?, 'complete', '[]', ?, ?)`).run(userMessageId, branchId, kind, text.trim(), at, at);
      db.prepare(`INSERT INTO art_messages(message_id, branch_id, role, kind, content, status, job_id, image_keys_json, created_at, updated_at)
        VALUES (?, ?, 'assistant', ?, ?, 'pending', ?, '[]', ?, ?)`)
        .run(assistantMessageId, branchId, kind, assistantContent, jobId, at, at);
      db.prepare(`INSERT INTO art_jobs(job_id, kind, branch_id, message_id, status, payload_json, created_at, updated_at)
        VALUES (?, 'chat', ?, ?, 'queued', ?, ?, ?)`).run(jobId, branchId, assistantMessageId,
        JSON.stringify({ branchId, messageId: assistantMessageId, modelId: model.id, modelVersion: model.version, purpose, text: text.trim(), plan, ...snapshot }), at, at);
      updateTitle(db, branchId, text, at);
      const userMessage: Static<typeof messageSchema> = {
        messageId: userMessageId, role: 'user', kind, content: text.trim(), status: 'complete',
        imageKeys: [], createdAt: at, updatedAt: at,
      };
      const assistantMessage: Static<typeof messageSchema> = {
        messageId: assistantMessageId, role: 'assistant', kind, content: assistantContent,
        status: 'pending', imageKeys: [], createdAt: at, updatedAt: at, jobId,
      };
      return {
        jobId, branchId, userMessage, assistantMessage, ...(plan ? { groupId: plan.groupId } : {}),
      };
    },
  }),
  defineOperation({
    id: 'art.generate', effect: 'write',
    description: 'Queue one, two or four real image generations. Edit uses the reference image; redraw reuses the text prompt without sending the image.',
    inputSchema: Type.Object({
      branchId: id,
      prompt: Type.String({ minLength: 1, maxLength: 12_000 }),
      thought: Type.Optional(Type.String({ maxLength: 12_000 })),
      promptJob: Type.Optional(id),
      ...generateOptions.properties,
    }, strict),
    outputSchema: groupSchema,
    run(input, { db, namespace }) {
      requireAuthor(namespace);
      assertText(input.prompt, '提示词', true);
      if (input.promptJob && !db.prepare(`SELECT 1 FROM art_jobs WHERE job_id=? AND branch_id=? AND status='succeeded'`)
        .get(input.promptJob, input.branchId)) invalid('找不到这次提示词整理的记录。');
      const plan = prepareGeneration(db, input.branchId, input, input.thought ?? input.prompt, input.promptJob);
      queueGeneration(db, plan, input.prompt);
      return readGroup(db, plan.groupId);
    },
  }),
  defineOperation({
    id: 'art.group.get', effect: 'read',
    description: 'Read one generation group and the status of every candidate.',
    inputSchema: Type.Object({ groupId: id }, strict), outputSchema: groupSchema,
    run({ groupId }, { db }) { return readGroup(db, groupId); },
  }),
  defineOperation({
    id: 'art.group.retry', effect: 'write',
    description: 'Manually requeue failed or unconfirmed candidates. Automatic workers never redispatch a running request.',
    inputSchema: Type.Object({ groupId: id, itemIds: Type.Optional(Type.Array(id, { maxItems: 4 })) }, strict),
    outputSchema: groupSchema,
    run({ groupId, itemIds }, { db, namespace }) {
      requireAuthor(namespace);
      const group = readGroup(db, groupId);
      const wanted = new Set(itemIds ?? []);
      const eligible = group.items.filter(item => (wanted.size === 0 || wanted.has(item.itemId))
        && (item.status === 'failed' || item.status === 'unknown'));
      if (!eligible.length) throw new OperationError(400, 'art_no_failed_items', '这组任务没有可重试的失败项。');
      const at = now();
      for (const item of eligible) {
        db.prepare(`UPDATE art_generation_items SET status = 'queued', error = NULL, lease_token = NULL, lease_until = NULL,
          provider_job_id = NULL, updated_at = ? WHERE item_id = ?`).run(at, item.itemId);
      }
      db.prepare(`UPDATE art_groups SET status = 'queued', completed_at = NULL WHERE group_id = ?`).run(groupId);
      db.prepare(`UPDATE art_messages SET status = 'pending', content = ?, updated_at = ?
        WHERE job_id = ? AND kind = 'result'`).run('正在重新生成图片…', at, groupId);
      return readGroup(db, groupId);
    },
  }),
];
