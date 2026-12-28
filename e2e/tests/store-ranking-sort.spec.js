import { test, expect } from "@playwright/test";
for (const period of ["current", "historical"]) {
  for (const role of ["director", "manager", "store"]) {
    test(`${period} ${role}: switch ranking without changing scope`, async ({page}) => {
      await page.goto(`/e2e/index.html?case=store-ranking&period=${period}&role=${role}`);
      const controls = page.getByRole("group",{name:"排行排序方式"});
      await expect(controls.getByRole("button",{name:"達成率"})).toHaveAttribute("aria-pressed","true");
      await controls.getByRole("button",{name:"目前業績"}).click();
      await expect(controls.getByRole("button",{name:"目前業績"})).toHaveAttribute("aria-pressed","true");
      const rows = page.locator("tbody tr");
      if (role === "director") { await expect(rows.first()).toContainText("測試7"); await expect(rows.first()).toContainText("1"); }
      else { const item = period === "historical" ? page.locator("div.rounded-3xl").filter({has:page.getByRole("heading",{name:"測試1"})}).last() : rows.filter({hasText:"測試1"}); await expect(item).toContainText("7"); await expect(page.getByText("測試6",{exact:true})).toHaveCount(0); }
      await controls.getByRole("button",{name:"達成率"}).click();
      if (period === "historical" && role !== "director") await expect(page.locator("div.rounded-3xl").filter({has:page.getByRole("heading",{name:"測試1"})}).last()).toContainText("No.1");
      else await expect(rows.filter({hasText:"測試1"})).toContainText("1");
    });
  }
}
for (const role of ['trainer', 'therapist']) {
  test(`${role} does not gain store ranking access`, async ({page}) => {
    await page.goto(`/e2e/index.html?case=store-ranking&role=${role}`);
    await expect(page.getByRole('group',{name:'排行排序方式'})).toHaveCount(0);
  });
}
