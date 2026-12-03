import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const settings = fs.readFileSync(new URL('../src/components/SettingsView.jsx', import.meta.url), 'utf8');
const start = settings.indexOf('const ACTIVITY_SALES_ACTIONS = [');
const end = settings.indexOf('\nconst SettingsView =', start);
assert.ok(start >= 0 && end > start);
const { actions, save } = vm.runInNewContext(settings.slice(start, end) + '\n({ actions: ACTIVITY_SALES_ACTIONS, save: canonicalActivitySalesActionsByRole })', {
  getRoleLabel: id => id,
  PERMISSION_ROLE_COLUMNS: ['trainer', 'manager', 'store', 'therapist'].map(id => ({id,label:id})),
  DIRECTOR_PERMISSION_LEVEL_OPTIONS: ['super_admin', 'operation_admin', 'finance_admin', 'viewer'].map(id => ({id})),
});
const section = settings.slice(settings.indexOf('<Card title="活動銷售權限設定">'), settings.indexOf('<Card title="資安與閒置登入控管">'));

test('five-role activity matrix displays current direct-publish actions and wires each checkbox', () => {
  assert.deepEqual([...actions.map(x => x.id)], ['view','create','edit','publish','changeTarget','changeStores','extend','terminate','close','approveCloseRevision']);
  assert.match(section, /ACTIVITY_SALES_ROLE_COLUMNS\.map\(\(role\) =>/);
  assert.match(section, /toggleActivitySalesAction\(role\.id, action\.id\)/);
  assert.doesNotMatch(section, /高階主管活動操作細分權限/);
});
test('save preserves configured legacy actions while new roles default to no action', () => {
  const value = save({ director:['submit','approve','view'], directorLevels:{operation_admin:['edit'],viewer:['edit','view']} });
  assert.deepEqual([...value.director], ['approve','submit','view']);
  assert.deepEqual([...value.directorLevels.operation_admin], ['edit']);
  assert.deepEqual([...value.directorLevels.viewer], ['view']);
  assert.deepEqual([...value.manager], []);
  assert.match(settings, /updateModulePermissions\(nextPermissions\)/);
});
test('permission page explains separate module access and recovers concurrent changes', () => {
  assert.match(section, /模組權限/);
  assert.match(section, /活動功能權限/);
  assert.match(section, /儲存權限設定/);
  assert.match(settings, /error\?\.status === 409 && error\?\.result\?\.currentPermissions/);
  assert.match(settings, /setLocalPermissions\(error\.result\.currentPermissions\)/);
});
