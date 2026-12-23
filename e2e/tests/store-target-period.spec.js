import { test, expect } from '@playwright/test';

test('target editor offers the new store only for years on or after opening', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-15T04:00:00Z'));
  await page.goto('/e2e/index.html?case=store-target-period');
  const selects = page.locator('select');
  await selects.nth(1).selectOption({ label: '北區區' });
  await expect(selects.nth(2)).toContainText('CYJ舊店');
  await expect(selects.nth(2)).not.toContainText('CYJ新門市店');
  await selects.nth(0).selectOption('2027');
  await expect(selects.nth(2)).toContainText('CYJ新門市店');
});
