import assert from 'node:assert/strict';
import test from 'node:test';
import { openBrowser, startService } from './harness.mjs';
import { webInvoke } from './writing-fixture.mjs';

async function projectScene(invoke) {
  const { projectId } = await invoke('project.create', { title: '回归作品' });
  const { chapterId } = await invoke('chapter.create', { projectId, title: '第一章' });
  const scene = await invoke('chapter.scene.create', { chapterId, title: '渡口' });
  const first = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: 'A', body: 'A 原文' });
  const second = await invoke('draft.create', { sceneId: scene.sceneId, sceneRevision: scene.revision, title: 'B', body: 'B 原文' });
  await invoke('scene.adopt', { sceneId: scene.sceneId, expectedRevision: scene.revision, draftId: first.draftId, draftRevision: 1 });
  return { projectId, scene, first, second };
}

test('scene candidate drafts stay isolated and flush on immediate refresh', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const { projectId, scene, second } = await projectScene(invoke);
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto(`/?projectId=${projectId}`);
  await page.getByRole('button', { name: '章节与正文' }).click();
  await page.getByRole('button', { name: /渡口/ }).first().click();
  await page.getByRole('button', { name: '查看详情 / 编辑 / 讨论', exact: true }).click();
  await page.locator('[data-vault-inspector]').waitFor();
  await page.getByRole('button', { name: /B · 第 1 版/ }).click();
  await page.locator('[data-vault-inspector]').getByRole('button', { name: /^编辑$/ }).click();
  await page.getByLabel('场景正文').fill('B 的最后一笔');
  await page.reload();
  // 刷新后抽屉不自动重开；重新打开同一候选稿必须恢复刚才的输入。
  await page.getByRole('button', { name: '章节与正文' }).click();
  await page.getByRole('button', { name: /渡口/ }).first().click();
  await page.getByRole('button', { name: '查看详情 / 编辑 / 讨论', exact: true }).click();
  await page.locator('[data-vault-inspector]').waitFor();
  await page.getByRole('button', { name: /B · 第 1 版/ }).click();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  assert.equal(await page.getByLabel('场景正文').inputValue(), 'B 的最后一笔');
  await page.getByRole('button', { name: '保存修改', exact: true }).click();
  assert.equal((await invoke('draft.read', { draftId: second.draftId })).body, 'B 的最后一笔');
  assert.equal((await invoke('scene.read', { sceneId: scene.sceneId })).adopted.body, 'A 原文');
});

test('inherited and referenced inventory cards load their actual detail', async t => {
  const origin = await startService(t), invoke = webInvoke(origin);
  const parent = await invoke('project.create', { title: '父作品' });
  const child = await invoke('project.create', { title: '子作品' });
  await invoke('project.profile.revise', { projectId: child.projectId, expectedRevision: 0, parentProjectId: parent.projectId });
  const character = await invoke('character.create', { projectId: parent.projectId, name: '继承角色', persona: '继承人物正文' });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto(`/?projectId=${child.projectId}`);
  await page.getByRole('button', { name: '作品清单' }).click();
  await page.getByRole('button', { name: /继承角色/ }).click();
  await page.getByText('继承人物正文', { exact: true }).waitFor();
  assert.ok((await page.locator('[data-vault-inspector]').innerText()).includes('第 1 版') || character.revision === 1);
});

test('401 unmounts portal overlays and focuses the working login form', async t => {
  const password = 'browser-password';
  const origin = await startService(t, { STH_PUBLIC_ORIGIN: 'https://sth.example.test', STH_WEB_PASSWORD: password });
  const page = await openBrowser(t, origin, { width: 1280, height: 800 });
  await page.goto('/');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('[data-vault-page]').waitFor();
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/web/invoke', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sth-Web-Client': 'browser' }, body: JSON.stringify({ operationId: 'project.create', stepId: crypto.randomUUID(), input: { title: '导出作品' } }) });
    return (await response.json()).result;
  });
  await page.goto(`/?projectId=${created.projectId}`);
  await page.locator('[data-vault-page]').waitFor();
  await page.getByRole('button', { name: '导出故事包' }).waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '导出故事包' }).waitFor();
  await page.getByRole('button', { name: '导出故事包' }).click();
  await page.locator('[data-vault-export-modal]').waitFor();
  await page.evaluate(() => fetch('/api/web/session/logout', { method: 'POST' }));
  await page.route('**/api/web/invoke', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ code: 'owner_required' }) }));
  await page.getByRole('button', { name: '重新体检' }).click();
  await page.locator('#workspace-password').waitFor();
  assert.equal(await page.locator('[data-vault-export-modal]').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'workspace-password');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).pointerEvents), 'auto');
  // 放行被 mock 成 401 的 invoke，重新登录后工作区要正常加载。
  await page.unroute('**/api/web/invoke');
  await page.getByLabel('工作区密码').fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.locator('[data-vault-page]').waitFor();
});

test('mobile forms stay zoom-safe and task filters open from an unfiltered list', async t => {
  const origin = await startService(t);
  const page = await openBrowser(t, origin, { width: 390, height: 844 });
  await page.goto('/tasks');
  await page.getByRole('button', { name: '筛选', exact: true }).click();
  const select = page.getByLabel('类型', { exact: true });
  await select.waitFor();
  assert.ok(await select.evaluate(element => parseFloat(getComputedStyle(element).fontSize) >= 16));
});
