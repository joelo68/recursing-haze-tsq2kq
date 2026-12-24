import { test, expect } from '@playwright/test';

const fields = ['cashTarget','accrualTarget','challengeCashTarget','challengeAccrualTarget'];
for (const name of fields) {
  test(`${name}: normal and composition input add each digit once`, async ({page}) => {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return ['127.0.0.1','localhost'].includes(url.hostname) || ['data:','blob:'].includes(url.protocol) ? route.continue() : route.abort();
    });
    await page.goto('/e2e/index.html?case=target-number');
    const input = page.getByLabel(name, {exact:true});
    await input.click();
    await page.keyboard.type('144');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', {text:'6', selectionStart:1, selectionEnd:1});
    await cdp.send('Input.insertText', {text:'6'});
    await expect(input).toHaveValue('1,446');
    await input.blur();
    await expect(input).toHaveValue('1,446');
    expect(JSON.parse(await page.getByTestId('values').textContent())[name]).toBe('1446');
  });
}

test('editing, paste, full-width digits, empty value and zero remain correct', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.fill('１２３４');
  await expect(input).toHaveValue('1,234');
  await input.blur();
  await expect(input).toHaveValue('1,234');
  await input.focus();
  await input.evaluate(el => el.setSelectionRange(3,3));
  await page.keyboard.type('9');
  await expect(input).toHaveValue('12,934');
  await input.blur();
  await expect(input).toHaveValue('12,934');
  await input.focus();
  await input.selectText();
  await page.keyboard.insertText('1,234,567');
  await expect(input).toHaveValue('1,234,567');
  await input.fill('0');
  await input.blur();
  await expect(input).toHaveValue('0');
  await input.fill('');
  await input.blur();
  await expect(input).toHaveValue('');
});

test('full-width composition commits once and unsupported text does not overwrite the previous value', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.click();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', {text:'１２', selectionStart:2, selectionEnd:2});
  await cdp.send('Input.imeSetComposition', {text:'１２３４', selectionStart:4, selectionEnd:4});
  await cdp.send('Input.insertText', {text:'１２３４'});
  await expect(input).toHaveValue('1,234');
  await cdp.send('Input.imeSetComposition', {text:'測試', selectionStart:2, selectionEnd:2});
  await cdp.send('Input.insertText', {text:'測試'});
  await expect(input).toHaveValue('1,234');
  await input.blur();
  await expect(input).toHaveValue('1,234');
});


test('caret stays at the edited digit and deleting beside a separator removes a digit', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.fill('1234567');
  await expect(input).toHaveValue('1,234,567');
  await input.evaluate(el => el.setSelectionRange(4,4));
  await page.keyboard.type('9');
  await expect(input).toHaveValue('12,394,567');
  expect(await input.evaluate(el => el.selectionStart)).toBe(5);
  await input.fill('1234567');
  await input.evaluate(el => el.setSelectionRange(2,2));
  await page.keyboard.press('Backspace');
  await expect(input).toHaveValue('234,567');
  await input.fill('1234567');
  await input.evaluate(el => el.setSelectionRange(1,1));
  await page.keyboard.press('Delete');
  await expect(input).toHaveValue('134,567');
});

test('ordinary typing shows grouping immediately and selection replacement preserves caret', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.click();
  await page.keyboard.type('1446');
  await expect(input).toHaveValue('1,446');
  await input.evaluate(el => el.setSelectionRange(2,4));
  await page.keyboard.insertText('98');
  await expect(input).toHaveValue('1,986');
  expect(await input.evaluate(el => el.selectionStart)).toBe(4);
  expect(JSON.parse(await page.getByTestId('values').textContent()).cashTarget).toBe('1986');
});

test('composition followed immediately by blur retains the committed value', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.click();
  await page.keyboard.type('144');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', {text:'6', selectionStart:1, selectionEnd:1});
  await cdp.send('Input.insertText', {text:'6'});
  await input.blur();
  await expect(input).toHaveValue('1,446');
  expect(JSON.parse(await page.getByTestId('values').textContent()).cashTarget).toBe('1446');
});

test('composition inserted in the middle returns the caret to the committed digit', async ({page}) => {
  await page.goto('/e2e/index.html?case=target-number');
  const input = page.getByLabel('cashTarget', {exact:true});
  await input.fill('12345');
  await expect(input).toHaveValue('12,345');
  await input.evaluate(el => el.setSelectionRange(4,4));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', {text:'6', selectionStart:1, selectionEnd:1});
  await cdp.send('Input.insertText', {text:'6'});
  await expect(input).toHaveValue('123,645');
  expect(await input.evaluate(el => el.selectionStart)).toBe(5);
});
