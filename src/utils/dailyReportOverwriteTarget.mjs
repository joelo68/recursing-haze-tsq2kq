const REPORT_FIELDS = [
  "cash", "accrual", "operationalAccrual", "skincareSales", "skincareRefund",
  "traffic", "newCustomers", "newCustomerClosings", "newCustomerSales", "refund",
];

const dateKey = (value) => String(value ?? "").trim().slice(0, 10).replace(/\//g, "-");

export const dailyReportFingerprint = (data = {}) => JSON.stringify([
  dateKey(data.date), String(data.storeName || data.store || ""),
  String(data.brandId || "").toLowerCase(),
  ...REPORT_FIELDS.map((field) => data[field] ?? null),
  data.timestamp?.seconds ?? null,
  data.timestamp?.nanoseconds ?? null,
]);

// The caller reads only the selected operational day and one canonical document.
// Never guess which historical document to replace when the match is ambiguous.
export function resolveDailyReportOverwriteTarget({
  date, storeName, brandId, canonicalId, rows = [], canonicalRecord = null,
  normalizeStoreName,
} = {}) {
  const expectedBrand = String(brandId || "").trim().toLowerCase();
  const expectedDate = dateKey(date);
  const expectedStore = normalizeStoreName?.(storeName);
  if (!expectedBrand || !/^\d{4}-\d{2}-\d{2}$/.test(expectedDate) || !expectedStore || !canonicalId || typeof normalizeStoreName !== "function") {
    throw new Error("report_target_invalid");
  }

  const matched = new Map();
  const inspect = (record, isCanonical = false) => {
    if (!record) return;
    const raw = record.data || {};
    const rowDate = dateKey(raw.date);
    const rowStore = normalizeStoreName(raw.storeName || raw.store || "");
    if (isCanonical && (rowDate !== expectedDate || rowStore !== expectedStore)) {
      throw new Error("report_canonical_collision");
    }
    if (rowDate !== expectedDate || rowStore !== expectedStore) return;
    if (raw.brandId && String(raw.brandId).trim().toLowerCase() !== expectedBrand) {
      throw new Error("report_brand_mismatch");
    }
    const id = String(record.id || "");
    if (!id || id.includes("/")) throw new Error("report_document_id_invalid");
    matched.set(id, record);
  };

  rows.forEach((row) => inspect(row));
  inspect(canonicalRecord, true);
  if (matched.size > 1) throw new Error("report_duplicate_detected");
  const existing = [...matched.values()][0] || null;
  return {
    targetDocId: existing?.id || canonicalId,
    existingReportId: existing?.id || null,
    fingerprint: existing ? dailyReportFingerprint(existing.data) : null,
  };
}
