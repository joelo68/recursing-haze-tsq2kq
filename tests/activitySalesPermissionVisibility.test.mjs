import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync('src/components/SettingsView.jsx', 'utf8');
const start = src.indexOf('const ACTIVITY_SALES_ACTIONS = [');
const end = src.indexOf('\nconst SettingsView =', start);
assert.ok(start >= 0 && end > start);
const block = src.slice(start, end);
const { display, normalize, save } = vm.runInNewContext(block + `
({ display: ACTIVITY_SALES_ACTIONS,
  normalize: normalizeActivitySalesActionsByRole,
  save: canonicalActivitySalesActionsByRole })`, {
  getRoleLabel: id => id,
  PERMISSION_ROLE_COLUMNS: ['trainer', 'manager', 'store', 'therapist'].map(id => ({ id, label: id })),
  DIRECTOR_PERMISSION_LEVEL_OPTIONS: ['super_admin', 'operation_admin', 'finance_admin', 'viewer'].map(id => ({ id })),
});

test('direct publish visible; obsolete workflow hidden', () => {
  const visible = display.map(x => x.id);
  for (const id of ['create', 'publish', 'approveCloseRevision']) assert.ok(visible.includes(id));
  for (const id of ['submit', 'approve']) assert.ok(!visible.includes(id));
});
test('existing legacy grants survive unrelated saves', () => {
  const value = save({ director: ['submit', 'approve', 'create', 'publish'], manager: ['submit'] });
  assert.deepEqual([...value.director], ['approve', 'create', 'publish', 'submit']);
  assert.deepEqual([...value.manager], ['submit']);
});
test('legacy grants are not added to unset roles', () => {
  assert.equal(normalize({}).director.length, 0);
  assert.equal(normalize({}).manager.length, 0);
});
test('saving Activity Sales grants keeps director-level scopes rather than clearing them', () => {
  const value = save({
    director: ['view','create'],
    directorLevels: { operation_admin: ['view','create'], finance_admin: ['view'], viewer: ['view','create'] },
  });
  assert.deepEqual([...value.directorLevels.operation_admin], ['create','view']);
  assert.deepEqual([...value.directorLevels.finance_admin], ['view']);
  assert.deepEqual([...value.directorLevels.viewer], ['view']);
});
