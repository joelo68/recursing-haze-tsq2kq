// Activity Plan uses the single Activity Sales role-operation matrix. The
// duplicate director-level operation matrix was intentionally retired.
const PLAN_ACTIONS = new Set(["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision"]);
const DIRECTOR_LEVELS = new Set(["super_admin", "operation_admin", "finance_admin", "viewer"]);

export function resolveActivityPlanEffectiveActions(permissions = {}, roleId = "", verifiedSession = {}) {
  const role = String(roleId || "").trim().toLowerCase();
  if (String(verifiedSession?.roleId || "") !== role) return [];
  if (["trainer", "manager", "store", "therapist"].includes(role)) {
    if (!Array.isArray(permissions?.[role]) || !permissions[role].includes("activity-plans")) return [];
    const grants = permissions?.activitySalesActionsByRole?.[role];
    return Array.isArray(grants) && grants.includes("view") ? [...new Set(grants.filter((id) => PLAN_ACTIONS.has(id)))] : [];
  }
  if (role !== "director") return [];
  const level = verifiedSession?.isMasterCredential === true
    ? "super_admin" : String(verifiedSession?.directorLevel || "").trim();
  if (!DIRECTOR_LEVELS.has(level)) return [];
  const roleGrants = permissions?.activitySalesActionsByRole?.director;
  const pageAllowed = level === "super_admin" || (Array.isArray(permissions?.directorLevels?.[level]) && permissions.directorLevels[level].includes("activity-plans"));
  if (!pageAllowed) return [];
  if (level !== "super_admin" && (!Array.isArray(roleGrants) || !roleGrants.includes("view"))) return [];
  return [...new Set([...(level === "super_admin" ? ["view"] : []), ...(Array.isArray(roleGrants) ? roleGrants.filter((id) => PLAN_ACTIONS.has(id)) : [])])];
}
