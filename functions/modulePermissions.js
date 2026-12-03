const { onRequest } = require('firebase-functions/v2/https');
const {
  getBrandCollection,
  getBrandSettingDoc,
  requireFirebaseRequestAuth,
  verifySuperAdminActor,
} = require('./deviceApproval');
const { assertAdminApplicationClaims } = require('./accountAuthority');

const MODULE_PERMISSIONS_SCHEMA_VERSION = 'module-permissions-v2';
const MODULE_PERMISSIONS_UPDATE_ACTION = 'update';
const MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION = 'read_authority_snapshot';
const MODULE_PERMISSION_ROLES = Object.freeze(['director', 'trainer', 'manager', 'store', 'therapist']);
const DIRECTOR_PERMISSION_LEVELS = Object.freeze(['operation_admin', 'finance_admin', 'viewer']);
const ACTIVITY_SALES_ACTION_IDS = Object.freeze([
  'view', 'create', 'edit', 'submit', 'approve', 'publish', 'changeTarget',
  'changeStores', 'extend', 'terminate', 'close', 'approveCloseRevision',
]);
const ACTIVITY_SALES_ACTION_ID_SET = new Set(ACTIVITY_SALES_ACTION_IDS);
const DIRECTOR_PERMISSION_REQUIRED_VIEW_IDS = Object.freeze(['dashboard']);
const DIRECTOR_PERMISSION_SUPER_ADMIN_ONLY_VIEW_IDS = new Set(['settings']);
const DEFAULT_DIRECTOR_LEVEL_PERMISSIONS = Object.freeze({
  operation_admin: Object.freeze([
    'dashboard', 'daily', 'regional', 'ranking', 'store-analysis', 'audit',
    'annual', 'smart-forecast', 'logs', 'notification',
  ]),
  finance_admin: Object.freeze([
    'dashboard', 'daily', 'regional', 'ranking', 'store-analysis', 'annual', 'smart-forecast',
  ]),
  viewer: Object.freeze([
    'dashboard', 'daily', 'regional', 'ranking', 'store-analysis', 'annual',
  ]),
});


function resolveModulePermissionsBrandId(value = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (['default', 'default-app-id', 'drcyj', 'cyj'].includes(raw)) return 'cyj';
  if (['anniu', 'anew', '安妞'].includes(raw)) return 'anniu';
  if (['yibo', '伊啵'].includes(raw)) return 'yibo';
  return '';
}

function normalizeModulePermissionId(value = '') {
  const id = String(value || '').trim();
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(id) ? id : '';
}

function normalizeDirectorLevelPermissions(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const normalized = {};

  DIRECTOR_PERMISSION_LEVELS.forEach((levelId) => {
    const configured = Array.isArray(source[levelId])
      ? source[levelId]
      : DEFAULT_DIRECTOR_LEVEL_PERMISSIONS[levelId];

    const ids = [...new Set(
      configured
        .map(normalizeModulePermissionId)
        .filter(Boolean)
        .filter((viewId) => !DIRECTOR_PERMISSION_SUPER_ADMIN_ONLY_VIEW_IDS.has(viewId))
    )];

    DIRECTOR_PERMISSION_REQUIRED_VIEW_IDS.forEach((viewId) => {
      if (!ids.includes(viewId)) ids.unshift(viewId);
    });

    normalized[levelId] = ids.sort();
  });

  return normalized;
}

function normalizeBaseModulePermissions(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const normalized = {};
  MODULE_PERMISSION_ROLES.forEach((role) => {
    normalized[role] = [...new Set(
      (Array.isArray(source[role]) ? source[role] : [])
        .map(normalizeModulePermissionId)
        .filter(Boolean)
    )].sort();
  });
  return normalized;
}

function emptyActivitySalesActionsByRole() {
  return {
    ...Object.fromEntries(MODULE_PERMISSION_ROLES.map((role) => [role, []])),
    directorLevels: Object.fromEntries(DIRECTOR_PERMISSION_LEVELS.map((levelId) => [levelId, []])),
  };
}

function normalizeActivitySalesActionList(raw) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw
    .filter((actionId) => typeof actionId === 'string')
    .map((actionId) => actionId.trim())
    .filter((actionId) => ACTIVITY_SALES_ACTION_ID_SET.has(actionId)))].sort();
}

function normalizeActivitySalesActionsByRole(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const sourceDirectorLevels = source.directorLevels && typeof source.directorLevels === 'object' && !Array.isArray(source.directorLevels)
    ? source.directorLevels
    : {};
  const normalized = emptyActivitySalesActionsByRole();
  MODULE_PERMISSION_ROLES.forEach((role) => {
    normalized[role] = normalizeActivitySalesActionList(source[role]);
  });
  DIRECTOR_PERMISSION_LEVELS.forEach((levelId) => {
    normalized.directorLevels[levelId] = normalizeActivitySalesActionList(sourceDirectorLevels[levelId]);
  });
  return normalized;
}

function parseRequestedActivitySalesActionsByRole(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    const error = new Error('活動權限格式無效');
    error.code = 'ACTIVITY_SALES_ACTIONS_INVALID';
    throw error;
  }
  const allowedKeys = new Set([...MODULE_PERMISSION_ROLES, 'directorLevels']);
  if (Object.keys(raw).some((key) => !allowedKeys.has(key))) {
    const error = new Error('活動權限包含不支援的職務');
    error.code = 'ACTIVITY_SALES_ACTIONS_INVALID';
    throw error;
  }
  const sourceDirectorLevels = raw.directorLevels === undefined ? {} : raw.directorLevels;
  if (!sourceDirectorLevels || typeof sourceDirectorLevels !== 'object' || Array.isArray(sourceDirectorLevels)) {
    const error = new Error('主管層級活動權限格式無效');
    error.code = 'ACTIVITY_SALES_ACTIONS_INVALID';
    throw error;
  }
  if (Object.keys(sourceDirectorLevels).some((key) => !DIRECTOR_PERMISSION_LEVELS.includes(key))) {
    const error = new Error('活動權限包含不支援的主管層級');
    error.code = 'ACTIVITY_SALES_ACTIONS_INVALID';
    throw error;
  }
  const validateActionArray = (value) => Array.isArray(value) && value.every((actionId) => (
    typeof actionId === 'string' && ACTIVITY_SALES_ACTION_ID_SET.has(actionId.trim())
  ));
  if (MODULE_PERMISSION_ROLES.some((role) => raw[role] !== undefined && !validateActionArray(raw[role]))
    || DIRECTOR_PERMISSION_LEVELS.some((levelId) => sourceDirectorLevels[levelId] !== undefined && !validateActionArray(sourceDirectorLevels[levelId]))) {
    const error = new Error('活動權限包含不支援的操作或格式');
    error.code = 'ACTIVITY_SALES_ACTIONS_INVALID';
    throw error;
  }
  return normalizeActivitySalesActionsByRole(raw);
}

function normalizeModulePermissions(raw = {}) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    ...normalizeBaseModulePermissions(source),
    directorLevels: normalizeDirectorLevelPermissions(source.directorLevels || {}),
    activitySalesActionsByRole: normalizeActivitySalesActionsByRole(source.activitySalesActionsByRole),
  };
}

function parseExpectedPermissionRevision(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    const error = new Error('權限版本無效，請重新載入後再操作');
    error.code = 'MODULE_PERMISSIONS_REVISION_INVALID';
    throw error;
  }
  return parsed;
}

function parseModulePermissionsAction(value) {
  const action = value === undefined
    ? MODULE_PERMISSIONS_UPDATE_ACTION
    : String(value || '').trim();
  if ([MODULE_PERMISSIONS_UPDATE_ACTION, MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION].includes(action)) return action;
  const error = new Error('不支援的模組權限操作');
  error.code = 'MODULE_PERMISSIONS_ACTION_INVALID';
  throw error;
}

function rawDirectorActivityActionIds(rawPermissions = {}) {
  const actionsByRole = rawPermissions?.activitySalesActionsByRole;
  const directActions = actionsByRole && typeof actionsByRole === 'object' && !Array.isArray(actionsByRole)
    ? actionsByRole.director
    : [];
  return Array.isArray(directActions)
    ? directActions.filter((actionId) => typeof actionId === 'string')
    : [];
}

function createModulePermissionsFunctions({
  admin,
  db,
  onRequest: onRequestImpl = onRequest,
  requireFirebaseRequestAuth: requireFirebaseRequestAuthImpl = requireFirebaseRequestAuth,
  verifySuperAdminActor: verifySuperAdminActorImpl = verifySuperAdminActor,
  assertAdminApplicationClaims: assertAdminApplicationClaimsImpl = assertAdminApplicationClaims,
  getBrandSettingDoc: getBrandSettingDocImpl = getBrandSettingDoc,
  getBrandCollection: getBrandCollectionImpl = getBrandCollection,
}) {
  const manageModulePermissions = onRequestImpl({ cors: true, timeoutSeconds: 20, memory: '256MiB' }, async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, message: 'method_not_allowed' });

    const requestAuth = await requireFirebaseRequestAuthImpl(req, admin);
    if (!requestAuth.ok) return res.status(401).json({ ok: false, message: '登入狀態已失效，請重新登入' });

    const body = req.body || {};
    const brandId = resolveModulePermissionsBrandId(body.brandId);
    if (!brandId) return res.status(400).json({ ok: false, message: '不支援的品牌識別' });

    try {
      try {
        assertAdminApplicationClaimsImpl(requestAuth, brandId, body.actor || {});
      } catch (_error) {
        return res.status(403).json({ ok: false, code: 'admin_application_identity_mismatch', message: '應用程式身份驗證失敗' });
      }
      const actorCheck = await verifySuperAdminActorImpl({ db, brandId, actor: body.actor || {} });
      if (!actorCheck.ok) {
        return res.status(403).json({ ok: false, message: '此操作僅限已信任裝置上的最高管理者使用' });
      }
      try {
        assertAdminApplicationClaimsImpl(requestAuth, brandId, body.actor || {}, actorCheck);
      } catch (_error) {
        return res.status(403).json({ ok: false, code: 'admin_application_identity_mismatch', message: '應用程式身份驗證失敗' });
      }

      const action = parseModulePermissionsAction(body.action);
      const permissionsRef = getBrandSettingDocImpl === getBrandSettingDoc
        ? getBrandSettingDoc(db, brandId, 'permissions')
        : getBrandSettingDocImpl(db, brandId, 'permissions');

      if (action === MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION) {
        const snap = await permissionsRef.get();
        if (!snap.exists) {
          return res.status(404).json({
            ok: false,
            code: 'MODULE_PERMISSIONS_NOT_FOUND',
            message: '找不到目前品牌的模組權限設定',
          });
        }
        const current = snap.data() || {};
        const normalized = normalizeActivitySalesActionsByRole(current.activitySalesActionsByRole);
        return res.status(200).json({
          ok: true,
          authoritySnapshot: {
            brandId,
            documentId: 'permissions',
            revision: Math.max(0, Number(current.revision || 0)),
            rawDirectorActionIds: rawDirectorActivityActionIds(current),
            normalizedDirectorActionIds: normalized.director,
          },
        });
      }

      const expectedRevision = parseExpectedPermissionRevision(body.expectedRevision);
      const rawRequestedPermissions = body.permissions && typeof body.permissions === 'object' && !Array.isArray(body.permissions)
        ? body.permissions
        : {};
      const requestHasDirectorLevels = Object.prototype.hasOwnProperty.call(rawRequestedPermissions, 'directorLevels');
      const requestHasActivitySalesActions = Object.prototype.hasOwnProperty.call(rawRequestedPermissions, 'activitySalesActionsByRole');
      const requestedBasePermissions = normalizeBaseModulePermissions(rawRequestedPermissions);
      const requestedActivitySalesActions = requestHasActivitySalesActions
        ? parseRequestedActivitySalesActionsByRole(rawRequestedPermissions.activitySalesActionsByRole)
        : null;
      const auditRef = getBrandCollectionImpl === getBrandCollection
        ? getBrandCollection(db, brandId, 'maintenance_logs').doc()
        : getBrandCollectionImpl(db, brandId, 'maintenance_logs').doc();
      let result = null;

      await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(permissionsRef);
        const current = snap.exists ? (snap.data() || {}) : {};
        const currentRevision = Math.max(0, Number(current.revision || 0));

        if (currentRevision !== expectedRevision) {
          const error = new Error('模組權限已由其他最高管理者更新，請重新載入後再儲存');
          error.code = 'MODULE_PERMISSIONS_CONFLICT';
          error.currentPermissions = {
            ...normalizeBaseModulePermissions(current),
            directorLevels: normalizeDirectorLevelPermissions(current.directorLevels || {}),
            activitySalesActionsByRole: normalizeActivitySalesActionsByRole(current.activitySalesActionsByRole),
            schemaVersion: String(current.schemaVersion || MODULE_PERMISSIONS_SCHEMA_VERSION),
            revision: currentRevision,
            updatedAtText: String(current.updatedAtText || ''),
            updatedBy: String(current.updatedBy || ''),
          };
          throw error;
        }

        const nextRevision = currentRevision + 1;
        const nowText = new Date().toISOString();
        const directorLevels = requestHasDirectorLevels
          ? normalizeDirectorLevelPermissions(rawRequestedPermissions.directorLevels || {})
          : normalizeDirectorLevelPermissions(current.directorLevels || {});
        const activitySalesActionsByRole = requestHasActivitySalesActions
          ? requestedActivitySalesActions
          : normalizeActivitySalesActionsByRole(current.activitySalesActionsByRole);
        const requestedPermissions = {
          ...requestedBasePermissions,
          directorLevels,
          activitySalesActionsByRole,
        };
        const payload = {
          schemaVersion: MODULE_PERMISSIONS_SCHEMA_VERSION,
          revision: nextRevision,
          ...requestedPermissions,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAtText: nowText,
          updatedBy: actorCheck.actorName,
          updatedByRole: actorCheck.actorRole,
          updatedByAccountId: actorCheck.actorAccountId,
        };

        transaction.set(permissionsRef, payload, { merge: false });
        transaction.set(auditRef, {
          type: 'module_permissions',
          action: 'update',
          brandId,
          operator: actorCheck.actorName,
          operatorRole: actorCheck.actorRole,
          operatorAccountId: actorCheck.actorAccountId,
          activitySalesActionsBefore: normalizeActivitySalesActionsByRole(current.activitySalesActionsByRole),
          activitySalesActionsAfter: activitySalesActionsByRole,
          revisionBefore: currentRevision,
          revisionAfter: nextRevision,
          revision: nextRevision,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          createdAtText: nowText,
          source: 'manageModulePermissions',
        }, { merge: false });

        result = {
          ...requestedPermissions,
          schemaVersion: MODULE_PERMISSIONS_SCHEMA_VERSION,
          revision: nextRevision,
          updatedAtText: nowText,
          updatedBy: actorCheck.actorName,
          updatedByRole: actorCheck.actorRole,
          updatedByAccountId: actorCheck.actorAccountId,
        };
      });

      return res.status(200).json({ ok: true, permissions: result });
    } catch (error) {
      console.error('manageModulePermissions failed', error);
      if (error?.code === 'MODULE_PERMISSIONS_CONFLICT') {
        return res.status(409).json({
          ok: false,
          code: error.code,
          message: error.message,
          currentPermissions: error.currentPermissions || null,
        });
      }
      if (error?.code === 'MODULE_PERMISSIONS_REVISION_INVALID') {
        return res.status(400).json({ ok: false, code: error.code, message: error.message });
      }
      if (error?.code === 'MODULE_PERMISSIONS_ACTION_INVALID') {
        return res.status(400).json({ ok: false, code: error.code, message: error.message });
      }
      if (error?.code === 'ACTIVITY_SALES_ACTIONS_INVALID') {
        return res.status(400).json({ ok: false, code: error.code, message: error.message });
      }
      return res.status(500).json({ ok: false, message: '模組權限更新失敗，請稍後再試' });
    }
  });

  return { manageModulePermissions };
}

module.exports = {
  createModulePermissionsFunctions,
  MODULE_PERMISSIONS_SCHEMA_VERSION,
  MODULE_PERMISSIONS_UPDATE_ACTION,
  MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION,
  DIRECTOR_PERMISSION_LEVELS,
  ACTIVITY_SALES_ACTION_IDS,
  DEFAULT_DIRECTOR_LEVEL_PERMISSIONS,
  normalizeDirectorLevelPermissions,
  normalizeBaseModulePermissions,
  emptyActivitySalesActionsByRole,
  normalizeActivitySalesActionsByRole,
  parseRequestedActivitySalesActionsByRole,
  parseModulePermissionsAction,
  rawDirectorActivityActionIds,
  normalizeModulePermissions,
  resolveModulePermissionsBrandId,
};
