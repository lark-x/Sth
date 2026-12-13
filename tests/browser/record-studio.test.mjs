// 阶段 A 碎片工作室 E2E 回归：作品归属切换与标签、多维度筛选、自动关联发现、AI 建议 SSE 推送与确认、故事团增改删（桌面与手机）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, launchChromium, screenshot, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function attachDiagnostics(page) {
  const errors = [];
  const violations = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.exposeFunction('__studioCsp', detail => violations.push(detail));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', event => {
      void window.__studioCsp({ directive: event.violatedDirective, blockedURI: event.blockedURI });
    });
  });
  return { errors, violations };
}

test('记录工作室：归属、标签、自动关联、AI 建议 SSE 与故事团（桌面 1280x800）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);

  const proj = await invoke('project.create', { title: '雾港来信' });
  await invoke('character.create', { name: '林舟', projectId: proj.projectId });
  const lampNote = await invoke('diary.create', {
    title: '夜雾中的黄铜提灯',
    body: '林舟提着黄铜提灯走上石阶。',
  });
  await invoke('diary.create', {
    title: '雾港旧码头',
    body: '林舟在雾港码头停下，点亮了黄铜提灯。',
  });
  const aiTarget = await invoke('diary.create', {
    title: '被遗忘的回信',
    body: '邮筒里塞着一封退回来的旧信。',
  });

  const codeRes = await fetch(`${origin}/api/web/connections/code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).then(r => r.json());
  const claimRes = await fetch(`${origin}/api/v1/personal-operations/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: codeRes.code, clientName: 'Codex Studio Harness' }),
  }).then(r => r.json());

  const browser = await launchChromium(t);
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 800 } });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const diag = await attachDiagnostics(page);

  await page.goto(`/diaries/${encodeURIComponent(lampNote.noteId)}`);
  await page.locator('[data-records-page]').waitFor();

  // 1. 添加标签并切换归属到「雾港来信」
  await page.getByRole('button', { name: '标签', exact: true }).click();
  await page.getByLabel('输入标签名', { exact: true }).fill('伏笔');
  const tagResp = page.waitForResponse(
    r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'diary.organize',
  );
  await page.getByRole('button', { name: '添加', exact: true }).click();
  assert.equal((await tagResp).status(), 200);
  await page.getByRole('button', { name: '移除标签：伏笔', exact: true }).waitFor();

  await page.getByRole('button', { name: '设置记录归属作品', exact: true }).click();
  const moveResp = page.waitForResponse(
    r => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'diary.organize',
  );
  await page.getByLabel('选择归属作品').getByRole('menuitemradio', { name: '雾港来信', exact: true }).click();
  assert.equal((await moveResp).status(), 200);
  await page.getByRole('button', { name: '设置记录归属作品', exact: true }).getByText('归属：雾港来信').waitFor();

  // 左侧范围筛选 & 标签筛选
  await page.getByRole('button', { name: '按归属范围筛选', exact: true }).click();
  const scopedQuery = page.waitForResponse(r => r.url().endsWith('/api/web/invoke') &&
    r.request().postDataJSON()?.operationId === 'diary.list' &&
    r.request().postDataJSON().input.projectId === proj.projectId);
  await page.getByLabel('记录归属筛选').getByRole('menuitemradio', { name: '雾港来信', exact: true }).click();
  assert.equal((await scopedQuery).status(), 200);
  await page.locator('aside[aria-label="记录列表"][aria-busy="false"]').waitFor();
  const listAside = page.getByRole('complementary', { name: '记录列表' });
  await listAside.getByRole('link', { name: /夜雾中的黄铜提灯/ }).waitFor();
  assert.equal(await listAside.getByRole('link', { name: /被遗忘的回信/ }).count(), 0);
  await page.getByRole('button', { name: '按归属范围筛选', exact: true }).click();
  await page.getByLabel('记录归属筛选').getByRole('menuitemradio', { name: '全部范围', exact: true }).click();
  await listAside.getByRole('link', { name: /被遗忘的回信/ }).waitFor();

  // 2. 打开「关联与线索」并一键确认自动发现的相关碎片
  await page.getByRole('button', { name: /关联与线索/ }).click();
  const drawer = page.locator('[data-record-relations-drawer]');
  await drawer.waitFor();
  const autoSection = drawer.getByRole('region', { name: '可能相关的碎片' });
  await autoSection.getByText('雾港旧码头').waitFor();
  await autoSection.getByText(/共同提到：林舟/).waitFor();
  await drawer.getByRole('button', { name: '将 雾港旧码头 建立关联', exact: true }).click();

  const confirmedSection = drawer.getByRole('region', { name: '已确认关联' });
  await confirmedSection.getByText('雾港旧码头').waitFor();

  // 3. 配对助手推送一条 AI 关联建议 -> SSE 自动出现在抽屉并被作者确认
  const aiLinkRes = await fetch(`${origin}/api/v1/personal-operations/invoke`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${claimRes.token}`,
    },
    body: JSON.stringify({
      operationId: 'diary.link.save',
      stepId: crypto.randomUUID(),
      input: {
        noteId: lampNote.noteId,
        targetNoteId: aiTarget.noteId,
        reason: '退回的旧信与提灯夜访为同一晚时间线',
      },
    }),
  });
  assert.equal(aiLinkRes.status, 200);

  const suggestedSection = drawer.getByRole('region', { name: 'AI 关联建议' });
  await suggestedSection.getByText('被遗忘的回信').waitFor();
  await suggestedSection.getByText('Codex Studio Harness').waitFor();
  await screenshot(page, 'desktop', 'record-studio');
  await suggestedSection.getByRole('button', { name: '确认关联', exact: true }).click();
  await confirmedSection.getByText('被遗忘的回信').waitFor();

  // 4. 创建故事团 -> 编辑说明 -> 解散故事团（保留碎片本体）
  await listAside.getByRole('button', { name: '新建故事团', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('故事团名称').fill('雾夜主线');
  await dialog.getByLabel('线索说明（可选）').fill('灯塔、旧码头与退信伏笔');
  await dialog.getByRole('button', { name: '创建故事团', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });

  await listAside.getByRole('button', { name: /雾夜主线/ }).waitFor();
  await listAside.getByText('灯塔、旧码头与退信伏笔').waitFor();
  await listAside.getByRole('button', { name: '编辑故事团', exact: true }).click();
  await dialog.getByLabel('线索说明（可选）').fill('已确认包含灯塔与回信两处线索');
  await dialog.getByRole('button', { name: '保存故事团', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await listAside.getByText('已确认包含灯塔与回信两处线索').waitFor();

  await listAside.getByRole('button', { name: '编辑故事团', exact: true }).click();
  await dialog.getByRole('button', { name: '解散故事团', exact: true }).click();
  await dialog.getByRole('button', { name: '确认解散', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await listAside.getByRole('button', { name: /雾夜主线/ }).count(), 0);
  await listAside.getByRole('link', { name: /被遗忘的回信/ }).waitFor();

  await assertFitsViewport(page);
  assert.deepEqual(diag, { errors: [], violations: [] });
});

test('记录工作室：移动端 Bottom Sheet 关联线索与无溢出（390x844）', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  await invoke('character.create', { name: '林舟' });
  const a = await invoke('diary.create', { title: '守灯人的早晨', body: '林舟打开灯罩，擦干净玻璃上的盐霜。', tags: ['灯塔'] });
  await invoke('diary.create', { title: '盐霜和铁钥匙', body: '林舟从抽屉深处摸出擦过玻璃的抹布。', tags: ['灯塔'] });

  const browser = await launchChromium(t);
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, hasTouch: true });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const diag = await attachDiagnostics(page);

  await page.goto(`/diaries/${encodeURIComponent(a.noteId)}`);
  await page.locator('[data-records-page]').waitFor();
  await assertFitsViewport(page);

  await page.getByRole('button', { name: /关联与线索/ }).tap();
  const drawer = page.locator('[data-record-relations-drawer]');
  await drawer.waitFor();
  await drawer.getByText('盐霜和铁钥匙').waitFor();
  await assertFitsViewport(page);
  await screenshot(page, 'mobile', 'record-studio');

  await drawer.getByRole('button', { name: '将 盐霜和铁钥匙 建立关联', exact: true }).tap();
  await drawer.getByRole('region', { name: '已确认关联' }).getByText('盐霜和铁钥匙').waitFor();
  await drawer.getByRole('button', { name: '关闭关联与线索面板', exact: true }).tap();
  await page.getByRole('button', { name: '全部记录', exact: true }).tap();
  await page.getByRole('complementary', { name: '记录列表' }).getByRole('button', { name: '新建故事团', exact: true }).waitFor();
  await assertFitsViewport(page);
  assert.deepEqual(diag, { errors: [], violations: [] });
});
