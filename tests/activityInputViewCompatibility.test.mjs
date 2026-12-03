import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const input = fs.readFileSync(path.join(root, "src/components/InputView.jsx"), "utf8");
const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
const storeSubmit = input.slice(input.indexOf("const StoreInputView = () => {"), input.indexOf("// ★★★ 子元件 B"));
const therapistSubmit = input.slice(input.indexOf("const TherapistInputView = () => {"));

test("Store daily report uses Backend prepare/submit and no Browser setDoc", () => {
  assert.match(storeSubmit, /manageStoreDailyReportAction\(\{[\s\S]*?action: "prepare"/);
  assert.match(storeSubmit, /manageStoreDailyReportAction\(prepared\.request\)/);
  assert.doesNotMatch(storeSubmit, /setDoc\(/);
  assert.doesNotMatch(storeSubmit, /getDocsFromServer|rawData\.find/);
  assert.match(storeSubmit, /getDocFromServer\(docRef\)/);
  const financeSubmit = storeSubmit.slice(storeSubmit.indexOf("const handleFinalSubmit = async () => {"), storeSubmit.indexOf("const renderField = (key) => {"));
  assert.doesNotMatch(financeSubmit, /manageActivityQuantityAction/);
});

test("Personal therapist report keeps its original independent Browser path", () => {
  assert.match(therapistSubmit, /setDoc\(docRef, payload\)/);
  assert.match(therapistSubmit, /getDocFromServer\(docRef\)/);
  assert.doesNotMatch(therapistSubmit, /manageStoreDailyReportAction/);
});

test("Activity context fail-closed UI retains drafts; finance remains independent", () => {
  assert.match(input, /result\?\.ok !== true \|\| !Array\.isArray\(result\.activities\)/);
  assert.match(input, /previous\.contextKey === contextKey \? previous : \{ contextKey, rows: \{\} \}/);
  assert.match(input, /活動回報錯誤不會單獨阻擋日報/);
});

test("App transport uses secure existing actor and exposes action in AppContext", () => {
  assert.match(app, /const STORE_DAILY_REPORT_ENDPOINT = resolveFunctionsEndpoint\("manageStoreDailyReport"\)/);
  assert.match(app, /callDeviceSecurityEndpoint\(STORE_DAILY_REPORT_ENDPOINT, \{/);
  assert.match(app, /actor: buildDeviceSecurityActor\(\)/);
  assert.match(app, /manageStoreDailyReportAction, updateProjectionContext/);
});
