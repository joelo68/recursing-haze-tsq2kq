import { test, expect } from '@playwright/test';

test('年度資料狀態依月份及篩選區間顯示，舊後端不假裝已核對', async ({page}) => {
  await page.goto('/e2e/index.html?case=annual-panel&role=therapist&status=yes');
  const status=page.getByRole('region',{name:'資料狀態'});
  await expect(status).toContainText('部分月份正在整理');
  await expect(status).toContainText('先顯示已回報的業績');
  await expect(status.getByText('已整理並核對：')).toBeHidden();
  await status.getByText('查看各月份').click();
  await expect(status).toContainText('已整理並核對：1月');
  await expect(status).toContainText('整理中，先顯示日報業績：2月');
  await expect(status).toContainText('依日報計算：3月');
  await expect(status).toContainText('本月日報：12月');
  await page.getByRole('button',{name:'Q1'}).click();
  await expect(status).not.toContainText('12月');
  await page.goto('/e2e/index.html?case=annual-panel&role=therapist');
  await expect(page.getByRole('region',{name:'資料狀態'})).toContainText('暫時無法確認資料狀態');
});

test('年度資料讀取時顯示清楚的載入動畫與提示', async ({page}) => {
  await page.goto('/e2e/index.html?case=annual-panel&loading=yes');
  const status = page.getByRole('status');
  await expect(status).toContainText('年度資料讀取中');
  await expect(status).toContainText('正在為您整理業績，請稍候');
  await expect(status.locator('svg.animate-spin')).toBeVisible();
});

for (const [label,viewport] of [['desktop',{width:1280,height:800}],['mobile',{width:390,height:844}]]) {
  test(`${label}: 管理師只看到本人年度畫面`,async({page})=>{
    await page.setViewportSize(viewport);
    await page.goto('/e2e/index.html?case=annual-panel&role=therapist');
    await expect(page.getByRole('heading',{name:'管理師績效分析'})).toBeVisible();
    await expect(page.getByText('我的年度業績')).toBeVisible();
    await expect(page.getByLabel('選擇管理師')).toHaveCount(0);
    await expect(page.getByRole('row', {name: /區間總計/})).toContainText('$300');
    await expect(page.getByRole('row', {name: /^2026\/1\s/})).toContainText('75.0%');
    await expect(page.getByRole('row', {name: /區間總計/})).toContainText('目標未完整設定');
    await page.getByLabel('結束月份').getByRole('button').click();
    await page.getByRole('button',{name:'1月',exact:true}).click();
    await expect(page.getByRole('row', {name: /區間總計/})).toContainText('75.0%');
    await expect(page.getByText('尚無回報').first()).toBeVisible();
  });
  test(`${label}: 主管能選擇授權人員`,async({page})=>{
    await page.setViewportSize(viewport);
    await page.goto('/e2e/index.html?case=annual-panel&role=manager');
    await expect(page.getByRole('heading',{name:'管理師績效分析'})).toBeVisible();
    await expect(page.getByLabel('選擇管理師')).toHaveValue('');
    await expect(page.getByText('請先選擇管理師，查看年度業績。')).toBeVisible();
    await page.getByLabel('選擇管理師').selectOption('a');
    await expect(page.getByRole('row', {name: /區間總計/})).toContainText('$300');
  });
}

test('年度獎勵門檻按全年累計，達標及差額在切換季度後不變',async({page})=>{
  await page.goto('/e2e/index.html?case=annual-panel&role=therapist&milestone=yes');
  const card=page.locator('div').filter({has:page.getByText('年度獎勵門檻',{exact:true})}).filter({has:page.getByText('還差 $3,000,000',{exact:true})}).last();
  await expect(card.getByText('獎金入袋')).toHaveCount(2);
  await page.getByRole('button',{name:'Q2'}).click();
  await expect(card.getByText('獎金入袋')).toHaveCount(2);
  await expect(card.getByText('還差 $3,000,000')).toBeVisible();
});

for (const [label,viewport] of [['desktop',{width:1280,height:800}],['mobile',{width:390,height:844}]]) test(`${label}: 年度頁可切換門市與管理師，並能依季度篩選`,async({page})=>{
  await page.setViewportSize(viewport);
  await page.goto('/e2e/index.html?case=annual-page');
  await expect(page.getByRole('button',{name:'門市分析'})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByText('年度營運分析')).toBeVisible();
  await page.getByRole('button',{name:'管理師分析'}).click();
  await expect(page.getByRole('heading',{name:'管理師績效分析'})).toBeVisible();
  await page.getByLabel('選擇區域').selectOption('北區');
  await expect(page.getByLabel('選擇門市').locator('option')).toHaveCount(3);
  await page.getByLabel('選擇門市').selectOption('示範');
  await expect(page.getByLabel('選擇管理師')).toHaveValue('');
  await page.getByLabel('選擇管理師').selectOption('b');
  await expect(page.getByText('$600').first()).toBeVisible();
  await expect(page.getByLabel('選擇管理師').locator('option')).toHaveCount(3);
  await page.getByLabel('選擇管理師').selectOption('d');
  await expect(page.getByRole('row',{name:/^2026\/1\s/})).toContainText('$400');
  await expect(page.getByRole('row',{name:/^2026\/1\s/})).toContainText('尚無回報');
  await page.getByLabel('選擇管理師').selectOption('b');
  await expect(page.getByRole('heading',{name:'區間業績趨勢分析'})).toBeVisible();
  await page.getByRole('button',{name:'Q2'}).click();
  await expect(page.getByRole('row',{name:/區間總計/})).toContainText('尚無回報');
  await expect(page.getByText('2026/4').first()).toBeVisible();
  await expect(page.getByText('2026/1')).toHaveCount(0);
  await page.getByRole('button',{name:'門市分析'}).click();
  await expect(page.getByText('年度營運分析')).toBeVisible();
});
