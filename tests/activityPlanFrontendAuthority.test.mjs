import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { resolveActivityPlanEffectiveActions } from '../src/utils/activitySalesEffectiveActions.mjs';

const base = { directorLevels: { operation_admin: ['activity-plans'], finance_admin: ['activity-plans'], viewer: ['activity-plans'] }, activitySalesActionsByRole: { director: ['view', 'create', 'edit', 'publish', 'changeTarget', 'changeStores', 'extend', 'terminate'] } };
const session = (level, overrides = {}) => ({ roleId: 'director', directorLevel: level, ...overrides });

test('regional manager page access grants viewing while changes still require role actions', () => {
  const manager = { roleId: 'manager' };
  const permissions = { manager: ['activity-plans'], activitySalesActionsByRole: { manager: ['view', 'changeTarget', 'changeStores', 'publish'] } };
  assert.deepEqual(resolveActivityPlanEffectiveActions(permissions, 'manager', manager), ['view', 'changeTarget', 'changeStores', 'publish']);
  assert.deepEqual(resolveActivityPlanEffectiveActions({ ...permissions, manager: [] }, 'manager', manager), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions({ ...permissions, activitySalesActionsByRole: { manager: ['changeTarget'] } }, 'manager', manager), []);
});

test('front-end Activity Plan actions follow the single director role matrix', () => {
  for (const level of ['super_admin', 'operation_admin', 'finance_admin', 'viewer']) {
    assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'director', session(level)), base.activitySalesActionsByRole.director);
  }
  assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'director', session('finance_admin', {isMasterCredential: true})), base.activitySalesActionsByRole.director);
});

test('unknown/absent director levels, unverified role, and missing settings fail closed', () => {
  assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'director', session('')), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'director', session('other')), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions({activitySalesActionsByRole: { director: [] }}, 'director', session('operation_admin')), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'director', {directorLevel: 'super_admin'}), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions(base, 'manager', {roleId: 'manager'}), []);
  assert.deepEqual(resolveActivityPlanEffectiveActions({}, 'director', session('super_admin')), ['view']);
});

test('retired director-level activity settings cannot add to the role matrix', () => {
  const legacy = {directorLevels: {operation_admin: ['activity-plans']}, activitySalesActionsByRole: {director: ['view'], directorLevels: {operation_admin: ['create','edit','publish']}}};
  assert.deepEqual(resolveActivityPlanEffectiveActions(legacy, 'director', session('operation_admin')), ['view']);
});

test('Settings renders the role matrix but not a second director-level matrix', () => {
  const src = fs.readFileSync('src/components/SettingsView.jsx','utf8');
  assert.match(src, /<Card title="活動銷售權限設定">/);
  assert.match(src, /活動功能權限/);
  assert.doesNotMatch(src, /高階主管活動操作細分權限/);
});

test('App and ActivityPlanView only pass the ready, verified effective action set', () => {
  const app = fs.readFileSync('src/App.jsx','utf8');
  const plan = fs.readFileSync('src/components/ActivityPlanView.jsx','utf8');
  assert.match(app, /resolveActivityPlanEffectiveActions\(permissions, roleId, identity\)\.includes\(action\)/);
  assert.match(app, /activityPlanActionGrants = useMemo/);
  assert.match(app, /activityPlanActionGrants,/);
  assert.match(plan, /Array\.isArray\(activityPlanActionGrants\)/);
  assert.doesNotMatch(plan, /permissions\?\.activitySalesActionsByRole/);
});
