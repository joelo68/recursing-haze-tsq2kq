import { test, expect } from '@playwright/test';

test('multi-store manager can select only their own stores', async ({ page }) => {
  await page.goto('/e2e/index.html?case=annual-page&role=store');
  const select = page.locator('select').filter({ has: page.getByRole('option', { name: '全部管理門市' }) });
  await expect(select).toBeVisible();
  await expect(select.locator('option')).toHaveCount(3);
  await expect(select).toContainText('CYJ測試店');
  await expect(select).toContainText('CYJ示範店');
  await expect(select).not.toContainText('CYJ體驗店');
  await select.selectOption({label:'CYJ示範店'});
  await expect(page.getByText('檢視範圍: 示範店 (1 店)')).toBeVisible();
  await select.selectOption('');
  await expect(page.getByText('檢視範圍: 管理門市 (2 店)')).toBeVisible();
});

for (const width of [320, 768, 1280]) {
  test(`annual store filters fit and quarter buttons work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({width, height:900});
    await page.goto('/e2e/index.html?case=annual-page');
    const filters = page.getByTestId('annual-store-filters');
    await expect(filters).toBeVisible();
    expect(await filters.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await filters.getByRole('button',{name:'Q2',exact:true}).click();
    await expect(filters.getByRole('button',{name:/2026年 04月/})).toBeVisible();
    await expect(filters.getByRole('button',{name:/2026年 06月/})).toBeVisible();
    await filters.getByRole('button',{name:'整年度'}).click();
    await expect(filters.getByRole('button',{name:/2026年 12月/})).toBeVisible();
  });
}

test('desktop filters remain on one row', async ({ page }) => {
  await page.setViewportSize({width:1120,height:900});
  await page.goto('/e2e/index.html?case=annual-page');
  const filters=page.getByTestId('annual-store-filters');
  const tops=await filters.locator(':scope > div').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
  expect(Math.max(...tops)-Math.min(...tops)).toBeLessThan(5);
  expect(await filters.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});


test('annual store selection excludes a store opening after the selected year', async ({ page }) => {
  await page.goto('/e2e/index.html?case=annual-page&role=store&period=yes');
  const select = page.locator('select').filter({ has: page.getByRole('option', { name: '全部管理門市' }) });
  await expect(select).toContainText('CYJ測試店');
  await expect(select).not.toContainText('CYJ示範店');
});


test('annual store selection includes the new store in its opening year', async ({ page }) => {
  await page.goto('/e2e/index.html?case=annual-page&role=store&period=yes&year=2027');
  const select = page.locator('select').filter({ has: page.getByRole('option', { name: '全部管理門市' }) });
  await expect(select).toContainText('CYJ測試店');
  await expect(select).toContainText('CYJ示範店');
});


for (const [year, expected] of [[2026, false], [2027, true]]) {
  test(`manager only sees authorized delegated stores once eligible in ${year}`, async ({ page }) => {
    await page.goto(`/e2e/index.html?case=annual-page&role=manager&period=yes&delegate=yes&year=${year}`);
    const select = page.locator('select').filter({ has: page.getByRole('option', { name: '全區店家' }) });
    await expect(select).toContainText('CYJ測試店');
    if (expected) await expect(select).toContainText('CYJ示範店');
    else await expect(select).not.toContainText('CYJ示範店');
    await expect(select).not.toContainText('CYJ體驗店');
  });
}
