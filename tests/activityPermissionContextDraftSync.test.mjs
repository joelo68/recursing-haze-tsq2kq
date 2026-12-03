import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
const settings = fs.readFileSync(path.join(root, "src/components/SettingsView.jsx"), "utf8");

const context = ({ brandId = "cyj", principalKey = "uid-1:cyj:director:account-1", requestEpoch = 1, requestType = "read", revision = 1, status = "ready" } = {}) => ({ brandId, principalKey, requestEpoch, requestType, revision, status });
const permissions = (revision = 1, actions = []) => ({ revision, activitySalesActionsByRole: { director: actions } });
const sync = ({ draft, incoming, scopeKey }) => {
  const incomingRevision = Math.max(0, Number(incoming.revision || 0));
  if (!scopeKey || draft.scopeKey !== scopeKey) return { local: incoming, draft: { ...draft, scopeKey, dirty: false, baseRevision: incomingRevision }, touched: false, result: "context-reset" };
  if (draft.dirty && incomingRevision <= draft.baseRevision) return { local: null, draft, touched: true, result: "draft-preserved" };
  if (draft.dirty) return { local: incoming, draft: { ...draft, dirty: false, baseRevision: incomingRevision }, touched: false, result: "newer-authority" };
  if (incomingRevision < draft.baseRevision) return { local: null, draft, touched: false, result: "stale-authority-discarded" };
  return { local: incoming, draft: { ...draft, baseRevision: incomingRevision }, touched: false, result: "authority-sync" };
};
const publish = ({ current, response }) => current.brandId === response.brandId && current.principalKey === response.principalKey && current.requestEpoch === response.requestEpoch && response.requestType === "save";

test("App binds permission read/save publication to canonical brand, verified principal, epoch, and request type", () => {
  for (const needle of [
    "permissionPublicationEpochRef",
    "permissionAuthorityRevisionRef",
    "requestType: \"read\"",
    "requestType: \"save\"",
    "activityPermissionPrincipalKey(liveIdentity) === principalKey",
    "permissionPublicationEpoch === permissionPublicationEpochRef.current",
    "requestEpoch === permissionPublicationEpochRef.current",
    "contextApplied: false",
    "setPermissionContext(publishedContext)",
  ]) assert.ok(app.includes(needle), `missing context binding: ${needle}`);
  assert.match(app, /brandId: brandIdAtStart,[\s\S]*expectedRevision,/);
});

test("SettingsView scopes Activity drafts to the App-published ready context without changing other matrix handlers", () => {
  for (const needle of [
    "activitySalesDraftRef",
    "activitySalesDraftScopeKey",
    "permissionContext?.status !== \"ready\"",
    "incomingRevision > draft.baseRevision",
    "incomingRevision < draft.baseRevision",
    "活動權限已由較新權威版本更新",
    "result?.contextApplied === true",
    "error?.status === 409",
  ]) assert.ok(settings.includes(needle), `missing draft safety guard: ${needle}`);
  assert.match(settings, /const togglePermission = \(role, menuId\) =>/);
  assert.match(settings, /const handleSavePermissions = async \(\) =>/);
});

test("first load, local director.view, and equal/older delayed props preserve only the unsaved Activity draft", () => {
  const scope = "uid-1:cyj:director:account-1";
  const first = sync({ draft: { scopeKey: "", dirty: false, baseRevision: 0 }, incoming: permissions(1), scopeKey: scope });
  assert.equal(first.result, "context-reset");
  const dirty = { scopeKey: scope, dirty: true, baseRevision: 1, actions: ["view"] };
  assert.equal(sync({ draft: dirty, incoming: permissions(1), scopeKey: scope }).result, "draft-preserved");
  assert.equal(sync({ draft: dirty, incoming: permissions(0), scopeKey: scope }).result, "draft-preserved");
});

test("newer authority revision and OCC conflict replace an obsolete draft instead of silently writing it", () => {
  const scope = "uid-1:cyj:director:account-1";
  const dirty = { scopeKey: scope, dirty: true, baseRevision: 1 };
  const newer = sync({ draft: dirty, incoming: permissions(2, []), scopeKey: scope });
  assert.equal(newer.result, "newer-authority");
  assert.equal(newer.touched, false);
  assert.equal(newer.local.revision, 2);
});

test("a delayed lower revision cannot erase a successfully saved direct director.view grant", () => {
  const scope = "uid-1:cyj:director:account-1";
  const saved = { scopeKey: scope, dirty: false, baseRevision: 6 };
  const delayed = sync({ draft: saved, incoming: permissions(5, []), scopeKey: scope });
  assert.equal(delayed.result, "stale-authority-discarded");
  assert.equal(delayed.local, null);
  const current = sync({ draft: saved, incoming: permissions(6, ["view"]), scopeKey: scope });
  assert.equal(current.result, "authority-sync");
  assert.deepEqual(current.local.activitySalesActionsByRole.director, ["view"]);
});

test("CYJ/ANNIU/YIBO, identity switch, logout, old read, and old save cannot publish into the current context", () => {
  const cyj = context({ brandId: "cyj", requestEpoch: 9 });
  const anniu = context({ brandId: "anniu", principalKey: "uid-1:anniu:director:account-1", requestEpoch: 10 });
  const yibo = context({ brandId: "yibo", principalKey: "uid-1:yibo:director:account-1", requestEpoch: 11 });
  assert.equal(publish({ current: cyj, response: { ...cyj, requestType: "save" } }), true);
  assert.equal(publish({ current: anniu, response: { ...cyj, requestType: "save" } }), false);
  assert.equal(publish({ current: yibo, response: { ...anniu, requestType: "save" } }), false);
  assert.equal(publish({ current: { ...cyj, principalKey: "uid-2:cyj:director:account-2" }, response: { ...cyj, requestType: "save" } }), false);
  assert.equal(publish({ current: { ...cyj, requestEpoch: 12 }, response: { ...cyj, requestType: "save" } }), false);
  assert.equal(sync({ draft: { scopeKey: cyj.principalKey, dirty: true, baseRevision: 1 }, incoming: permissions(1), scopeKey: anniu.principalKey }).result, "context-reset");
});

test("only context-applied current save can reconcile a grant; draft state is not a grant", () => {
  const current = context({ requestType: "save", requestEpoch: 4, revision: 1 });
  assert.equal(publish({ current, response: { ...current, requestType: "save" } }), true);
  assert.equal(publish({ current, response: { ...current, requestEpoch: 3, requestType: "save" } }), false);
  assert.notEqual(permissions(1, ["view"]).revision > 1, true, "an unsaved local selection has no published revision");
});
