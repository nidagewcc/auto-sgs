import { expect, test } from '@playwright/test';
import { pathToFileURL, fileURLToPath } from 'node:url';

test('offline single-file build opens directly from disk', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const file = fileURLToPath(new URL('../dist-offline/index.html', import.meta.url));
  await page.goto(pathToFileURL(file).href);
  await expect(page.locator('.scene-select')).toContainText('我的第一个场景');
  await page.getByRole('button', { name: '打开节点画布' }).click();
  await expect(page.locator('.flow-fullscreen')).toBeVisible();
  await page.locator('.flow-single-actions .ant-collapse-header').click();
  await page.locator('.flow-action-card').filter({ hasText: '固定等待' }).click();
  await expect(page.locator('.flow-node-card.action')).toHaveCount(1);
  expect(errors).toEqual([]);
});
