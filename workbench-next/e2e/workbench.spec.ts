import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('import screenshot, create template, generate pair, save and export', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.locator('.scene-select')).toContainText('我的第一个场景');
  await page.screenshot({ path: 'test-results/workbench-main.png', fullPage: true });

  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#183247';
    context.fillRect(0, 0, 960, 540);
    context.fillStyle = '#d6b35d';
    context.fillRect(120, 160, 150, 100);
    context.fillStyle = '#dfeef2';
    context.font = '32px sans-serif';
    context.fillText('MAIL ENTRY', 340, 240);
    return canvas.toDataURL('image/png');
  });
  const buffer = Buffer.from(dataUrl.split(',')[1], 'base64');
  await page.locator('input[type="file"]').setInputFiles({ name: 'home.png', mimeType: 'image/png', buffer });
  await expect(page.locator('.frame-row')).toContainText('home');

  const svg = page.locator('.annotation-svg');
  await expect(svg).toBeVisible();
  const box = await svg.boundingBox();
  if (!box) throw new Error('annotation svg has no box');
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.34, box.y + box.height * 0.48, { steps: 8 });
  await page.mouse.up();

  const dialog = page.locator('.ant-modal').filter({ hasText: '新建参考图' });
  await expect(dialog).toBeVisible();
  await dialog.locator('input').fill('邮件入口');
  await dialog.getByRole('button', { name: '创建识别物' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.element-row.active')).toContainText('邮件入口');

  await page.locator('.right-panel .ant-tabs-tab').filter({ hasText: '流程' }).click();
  await page.getByRole('button', { name: '打开节点画布' }).click();
  await expect(page.locator('.flow-fullscreen')).toBeVisible();
  await page.screenshot({ path: 'test-results/flow-empty.png', fullPage: true });

  await page.locator('.flow-palette .ant-select').click();
  await page.locator('.ant-select-item-option').filter({ hasText: '邮件入口' }).click();
  await page.locator('.flow-palette').getByRole('button', { name: '＋ 等待并点击' }).click();
  await expect(page.locator('.flow-node-card.action')).toHaveCount(1);
  await expect(page.locator('.flow-node-card.action').first()).toContainText('邮件入口');
  await expect(page.locator('.flow-node-dot')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/flow-pair.png', fullPage: true });

  await page.locator('.flow-edge-insert button').first().click();
  await expect(page.locator('.flow-edge-inspector')).toBeVisible();
  await page.getByRole('button', { name: '插入固定等待' }).click();
  await expect(page.locator('.step-inspector .flow-kicker')).toContainText('第 1 个');
  await expect(page.locator('.flow-node-card.action')).toHaveCount(2);

  await page.getByRole('button', { name: '× 关闭' }).click();
  await expect(page.locator('.flow-fullscreen')).toHaveCount(0);

  const actionRows = page.locator('.flow-step-row');
  await expect(actionRows).toHaveCount(2);
  await actionRows.nth(1).locator('.flow-step-main').click();
  await expect(actionRows.nth(1).locator('.flow-step-properties')).toBeVisible();
  await page.screenshot({ path: 'test-results/flow-list-editing.png', fullPage: true });
  await actionRows.nth(1).getByRole('button', { name: '↑ 上移' }).click();
  await expect(page.locator('.flow-step-row').first()).toContainText('等待并点击');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出工程包' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.sgs-pkg\.json$/);
  await download.saveAs('test-results/test-package.sgs-pkg.json');
  const path = await download.path();
  if (!path) throw new Error('download has no local path');
  const pkg = JSON.parse(await readFile(path, 'utf8'));
  expect(pkg.format).toBe('sgs-workbench/engineer-package');
  expect(pkg.recipe.scenes[0].steps).toHaveLength(3);
  expect(pkg.recipe.scenes[0].steps.map((step: { type: string }) => step.type)).toEqual(['waitImage', 'tap', 'waitMs']);
  expect(Object.keys(pkg.assets)).toHaveLength(1);
  const elementId = pkg.recipe.scenes[0].elements[0].id;
  expect(pkg.recipe.scenes[0].elements[0].bindings['emu-ld-960x540'].template.asset).toContain(elementId);

  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.frame-row')).toContainText('home');
  await expect(page.locator('.context-meta')).toContainText('3 个步骤');
  await page.locator('.right-panel .ant-tabs-tab').filter({ hasText: '流程' }).click();
  await expect(page.locator('.flow-step-row').first()).toContainText('等待并点击');
  await page.getByRole('button', { name: '打开节点画布' }).click();
  await expect(page.locator('.flow-node-card.action')).toHaveCount(2);
  await page.locator('.flow-view-toggle .ant-switch').click();
  await expect(page.locator('.flow-node-card.action')).toHaveCount(3);

  expect(pageErrors).toEqual([]);
});
