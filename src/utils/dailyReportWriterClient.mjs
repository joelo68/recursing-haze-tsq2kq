// Financial daily-report client transport. The Backend owns final identity,
// canonical report IDs, authorization, concurrency and audit decisions.
export const STORE_DAILY_REPORT_FIELDS = Object.freeze([
  "cash", "accrual", "operationalAccrual", "skincareSales", "skincareRefund",
  "traffic", "newCustomers", "newCustomerClosings", "newCustomerSales", "refund",
]);

export function parseStoreDailyReportPreflight(result) {
  const value = result?.preflight;
  const reportId = String(value?.reportId ?? "");
  const revision = value?.expectedRevision;
  const fingerprint = value?.expectedFingerprint;
  if (result?.ok !== true || !value || typeof value.exists !== "boolean" ||
      !reportId || reportId.length > 240 || /[\/#?\[\]]/.test(reportId) ||
      !Number.isInteger(revision) || revision < 0 ||
      typeof fingerprint !== "string" || !/^(?:[0-9a-f]{64})?$/.test(fingerprint) ||
      (!value.exists && (revision !== 0 || fingerprint !== "")) ||
      (value.exists && fingerprint.length !== 64)) {
    throw new Error("report_preflight_invalid");
  }
  return { reportId, exists: value.exists, expectedRevision: revision, expectedFingerprint: fingerprint };
}

export function createStoreDailyReportRequestId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `report_${uuid.replace(/-/g, "")}`;
  // A unique retry key, not an authentication secret.
  return `report_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export function buildStoreDailyReportSubmit({ preflight, brandId, storeName, operationalDate, formData, parseNumber, pending } = {}) {
  if (!preflight || typeof parseNumber !== "function" || !formData) throw new Error("report_preflight_required");
  const fields = Object.fromEntries(STORE_DAILY_REPORT_FIELDS.map((field) => {
    const parsed = Number(parseNumber(formData[field]));
    if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("report_field_invalid");
    return [field, parsed];
  }));
  if (fields.accrual !== fields.operationalAccrual + fields.skincareSales) throw new Error("accrual_mismatch");
  const signature = JSON.stringify([String(brandId || ""), String(storeName || ""), String(operationalDate || ""), fields]);
  const reportRequestId = pending?.signature === signature && typeof pending.requestId === "string"
    ? pending.requestId : createStoreDailyReportRequestId();
  return {
    signature, requestId: reportRequestId,
    request: {
      action: "submit", storeId: storeName, storeName, operationalDate,
      ...preflight,
      fields, reportRequestId,
    },
    fields,
  };
}

export function validateStoreDailyReportReadback({ result, verified, expectedFields, brandId, storeName, operationalDate, normalizeStore } = {}) {
  if (!verified || typeof normalizeStore !== "function" || result?.ok !== true || !Number.isInteger(result?.revision)) return false;
  if (String(verified.brandId || "").toLowerCase() !== String(brandId || "").toLowerCase() ||
      String(verified.date || "").replace(/\//g, "-") !== String(operationalDate || "") ||
      normalizeStore(verified.storeName) !== normalizeStore(storeName) ||
      verified.revision !== result.revision || verified.lastReportRequestId !== undefined &&
        verified.lastReportRequestId !== result.reportRequestId) return false;
  return STORE_DAILY_REPORT_FIELDS.every((field) => Number(verified[field]) === Number(expectedFields?.[field]));
}
