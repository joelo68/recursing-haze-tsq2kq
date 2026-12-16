import { test, expect } from '@playwright/test';
for (const width of [320, 768, 1120, 1280]) {
  test(`therapist filters stay usable at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:900});
    await page.goto('/e2e/index.html?case=annual-page');
    await page.getByRole('button',{name:'管理師分析'}).click();
    const filters=page.getByTestId('therapist-annual-filters');
    await expect(filters).toBeVisible();
    expect(await filters.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(width>=1120){const tops=await filters.locator(':scope > div').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().top)));expect(Math.max(...tops)-Math.min(...tops)).toBeLessThan(5);}
    await filters.getByRole('combobox',{name:'選擇區域'}).selectOption('北區');
    await expect(filters.getByRole('combobox',{name:'選擇門市'})).not.toContainText('體驗');
    await filters.getByRole('button',{name:'Q2',exact:true}).click();
    await expect(filters.getByRole('button',{name:/2026年 04月/})).toBeVisible();
    await expect(filters.getByRole('button',{name:/2026年 06月/})).toBeVisible();
  });
}
