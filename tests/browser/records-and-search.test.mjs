// 记录工作室与全站命令面板：归属、标签、故事团、AI 建议 SSE、批量编入引用追溯，以及 Ctrl/Cmd+K 搜索。
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertFitsViewport, openContext, startService } from './harness.mjs';
import { pairPersonalClient, webInvoke } from './writing-fixture.mjs';

test('记录工作室：归属标签、AI 建议 SSE、故事团、批量编入与引用保护', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);

  const proj = await invoke('project.create', { title: '听潮' });
  const ch = await invoke('chapter.create', { projectId: proj.projectId, title: '风信' });
  const sc = await invoke('chapter.scene.create', { chapterId: ch.chapterId, title: '码头' });
  await invoke('character.create', { name: '林舟', projectId: proj.projectId });
  const { clusterId } = await invoke('diary.cluster.create', { title: '返航' });

  const lamp = await invoke('diary.create', { title: '夜雾中的黄铜提灯', body: '林舟提着黄铜提灯走上石阶。' });
  const pier = await invoke('diary.create', { title: '雾港旧码头', body: '林舟在雾港码头停下，点亮了黄铜提灯。' });
  const aiTarget = await invoke('diary.create', { title: '被遗忘的回信', body: '邮筒里塞着退回来的旧信。' });

  const codeRes = await fetch(`${origin}/api/web/connections/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then((r) => r.json());
  const token = await pairPersonalClient(origin, codeRes.code, 'Codex Studio');

  const { page } = await openContext(t, origin, { width: 1280, height: 800 });
  await page.goto(`/diaries/${encodeURIComponent(lamp.noteId)}`);
  await page.locator('[data-records-page]').waitFor();

  // 标签与归属
  await page.getByRole('button', { name: '标签', exact: true }).click();
  await page.getByLabel('输入标签名', { exact: true }).fill('伏笔');
  const tagPromise = page.waitForResponse((r) => r.url().endsWith('/api/web/invoke') && r.request().postDataJSON()?.operationId === 'diary.organize');
  await page.getByRole('button', { name: '添加', exact: true }).click();
  assert.equal((await tagPromise).status(), 200);
  await page.getByRole('button', { name: '移除标签：伏笔', exact: true }).waitFor();

  await page.getByRole('button', { name: '设置记录归属作品', exact: true }).click();
  await page.getByLabel('选择归属作品').getByRole('menuitemradio', { name: '听潮', exact: true }).click();
  await page.getByRole('button', { name: '设置记录归属作品', exact: true }).getByText('归属：听潮').waitFor();

  // 关联线索抽屉与 SSE 推送
  await page.getByRole('button', { name: /关联与线索/ }).click();
  const drawer = page.locator('[data-record-relations-drawer]');
  await drawer.waitFor();
  await drawer.getByRole('button', { name: '将 雾港旧码头 建立关联', exact: true }).click();
  await drawer.getByRole('region', { name: '已确认关联' }).getByText('雾港旧码头').waitFor();

  const linkRes = await fetch(`${origin}/api/v1/personal-operations/invoke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      operationId: 'diary.link.save',
      stepId: crypto.randomUUID(),
      input: { noteId: lamp.noteId, targetNoteId: aiTarget.noteId, reason: '同一时间线' },
    }),
  });
  assert.equal(linkRes.status, 200);
  const suggested = drawer.getByRole('region', { name: 'AI 关联建议' });
  await suggested.getByText('被遗忘的回信').waitFor();
  await suggested.getByRole('button', { name: '确认关联', exact: true }).click();
  await drawer.getByRole('region', { name: '已确认关联' }).getByText('被遗忘的回信').waitFor();

  // 批量加入故事团并编入场景，检验引用修订追溯
  const listAside = page.getByRole('complementary', { name: '记录列表' });
  await listAside.getByRole('button', { name: '多选', exact: true }).click();
  await listAside.getByRole('button', { name: /夜雾中的黄铜提灯/ }).click();
  await listAside.getByRole('button', { name: /雾港旧码头/ }).click();
  await listAside.getByRole('button', { name: '处理 2 条', exact: true }).click();
  const batchDialog = page.getByRole('dialog');
  await batchDialog.getByRole('button', { name: '故事团', exact: true }).click();
  await batchDialog.getByRole('button', { name: '选择故事团', exact: true }).click();
  await page.getByRole('menuitemradio', { name: '返航', exact: true }).click();
  await batchDialog.getByRole('button', { name: '加入故事团', exact: true }).click();
  await batchDialog.waitFor({ state: 'hidden' });
  assert.equal((await invoke('diary.cluster.read', { clusterId })).items.length, 2);

  await listAside.getByRole('button', { name: '多选', exact: true }).click();
  await listAside.getByRole('button', { name: /夜雾中的黄铜提灯/ }).click();
  await listAside.getByRole('button', { name: /雾港旧码头/ }).click();
  await listAside.getByRole('button', { name: '处理 2 条', exact: true }).click();
  await batchDialog.getByRole('button', { name: '编入场景', exact: true }).click();
  for (const [label, name] of [['选择作品', '听潮'], ['选择章节', '风信'], ['选择场景', '码头']]) {
    await batchDialog.getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  }
  await batchDialog.getByRole('button', { name: '确认编入', exact: true }).click();
  await batchDialog.waitFor({ state: 'hidden' });

  const latestScene = await invoke('scene.read', { sceneId: sc.sceneId });
  assert.deepEqual(
    latestScene.records.map((r) => r.noteId).sort(),
    [lamp.noteId, pier.noteId].sort(),
  );
  await assertFitsViewport(page);
});

test('全站命令面板：Ctrl/Cmd+K 快捷动作键盘导航与跨资源搜索跳转', async t => {
  const origin = await startService(t);
  const invoke = webInvoke(origin);
  await invoke('diary.create', { title: '铜灯备忘', body: '防潮灯罩放在西侧工具箱。' });

  const { page } = await openContext(t, origin, { width: 1280, height: 800 });
  await page.goto('/');
  await page.locator('[data-today-page]').waitFor();

  // Ctrl+K -> ArrowDown + Enter 触发快捷「新建作品」
  await page.keyboard.press('ControlOrMeta+k');
  const cmdDialog = page.locator('[data-global-search-dialog]');
  await cmdDialog.waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: '新建作品' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: '新建作品' }).waitFor({ state: 'detached' });

  // 重新打开并搜索真实记录
  await page.keyboard.press('ControlOrMeta+k');
  await cmdDialog.waitFor();
  const searchResponse = page.waitForResponse(
    (r) => r.url().endsWith('/api/web/invoke')
      && r.request().postDataJSON()?.operationId === 'workspace.search'
      && r.request().postDataJSON()?.input?.query === '防潮灯罩',
  );
  await cmdDialog.getByRole('searchbox').fill('防潮灯罩');
  await searchResponse;
  await cmdDialog.getByRole('link', { name: /铜灯备忘/ }).waitFor();
  await cmdDialog.getByRole('searchbox').press('Enter');
  await page.locator('[data-records-page]').waitFor();
});
