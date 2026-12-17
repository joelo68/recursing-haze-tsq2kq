import { test, expect } from '@playwright/test';

test('最高主管驗證金鑰後才能調整一至三個門檻',async({page})=>{
  await page.goto('/e2e/index.html?case=annual-reward&admin=yes');
  await page.getByRole('button',{name:'設定年度獎勵門檻'}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByText('門檻 A（元）')).toHaveCount(0);
  await dialog.getByLabel('最高管理金鑰').fill('wrong');
  await dialog.getByRole('button',{name:'驗證金鑰'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('最高管理金鑰').fill('fixture-key');
  await dialog.getByRole('button',{name:'驗證金鑰'}).click();
  await expect(dialog.getByLabel('門檻 A（元）')).toBeVisible();
  await expect(dialog.getByLabel('門檻 A（元）')).toHaveValue('13,000,000');
  await expect(dialog.getByText('$', {exact:true}).first()).toBeVisible();
  await dialog.getByRole('button',{name:'移除最後門檻'}).click();
  await dialog.getByRole('button',{name:'移除最後門檻'}).click();
  await dialog.getByLabel('門檻 A（元）').fill('10000000');
  await expect(dialog.getByLabel('門檻 A（元）')).toHaveValue('10,000,000');
  await dialog.getByRole('button',{name:'儲存設定'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('1,000 萬')).toBeVisible();
  await expect(page.getByText('獎金入袋')).toBeVisible();
});

test('非最高主管不顯示設定入口',async({page})=>{
  await page.goto('/e2e/index.html?case=annual-reward');
  await expect(page.getByRole('button',{name:'設定年度獎勵門檻'})).toHaveCount(0);
});
