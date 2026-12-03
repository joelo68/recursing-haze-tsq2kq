import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

test("restored-session reverify returns to the brand selector before logout", () => {
  const reverifyStart = app.indexOf('label: "需要重新驗證裝置信任"');
  const reverifyEnd = app.indexOf('await handleLogout("已還原工作階段需重新驗證裝置信任")', reverifyStart);
  assert.ok(reverifyStart >= 0, "reverify branch must remain present");
  assert.ok(reverifyEnd > reverifyStart, "reverify branch must retain its existing logout");
  assert.ok(
    app.indexOf("setHasSelectedBrand(false);", reverifyStart) > reverifyStart
      && app.indexOf("setHasSelectedBrand(false);", reverifyStart) < reverifyEnd,
    "only the reverify exit must return to the brand selector before logout"
  );
});

test("verified restore and manual brand selection retain their existing contracts", () => {
  assert.match(app, /setCurrentBrandId\(brandId\);\s*setHasSelectedBrand\(true\);\s*setApplicationSessionIdentity\(restoredIdentity\)/s);
  assert.match(app, /setCurrentBrandId\(nextBrandId \|\| "cyj"\);\s*setHasSelectedBrand\(true\);/s);
  assert.match(app, /status: "reverify_required"/);
});
