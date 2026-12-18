const text = (value = "") => String(value ?? "").trim();

export const makeActivityQuantityContextKey = ({ brandId, storeId, operationalDate } = {}) => (
  [text(brandId).toLowerCase(), text(storeId), text(operationalDate)].join("|")
);

export const normalizeActivityQuantityInput = (value = "") => {
  const input = String(value ?? "").trim();
  return /^\d*$/.test(input) ? input : null;
};

export const activityQuantityAmount = (draft, fixedPrice) => {
  if (draft === "") return null;
  const quantity = Number(draft);
  const price = Number(fixedPrice);
  return Number.isSafeInteger(quantity) && quantity >= 0 && Number.isFinite(price) ? quantity * price : null;
};

export const applyActivityQuantitySave = (current, saved, submittedDraft) => {
  const changed = current.draft !== submittedDraft;
  return {
    ...current,
    draft: changed ? current.draft : String(saved.quantity),
    revision: saved.revision,
    recordExists: true,
    quantity: saved.quantity,
    requestId: "",
    dirty: changed,
    saveState: changed ? "idle" : "saved",
    saveError: "",
  };
};

let requestSequence = 0;
export const createActivityQuantityRequestId = () => {
  requestSequence += 1;
  const entropy = globalThis.crypto?.randomUUID?.().replace(/-/g, "") || `${Date.now().toString(36)}${requestSequence.toString(36)}`;
  return `aq_${entropy}`.slice(0, 120);
};

export const mergeActivityQuantityContext = (activities = [], previousRows = {}, { replaceDrafts = false } = {}) => (
  Object.fromEntries((Array.isArray(activities) ? activities : []).map((activity) => {
    const planId = text(activity?.activityPlanId);
    const previous = previousRows?.[planId];
    const preserveDraft = !replaceDrafts && previous?.dirty === true;
    const persistedQuantity = activity?.recordExists === true ? Number(activity.quantity) : null;
    const revision = activity?.recordExists === true ? Number(activity.revision) : 0;
    return [planId, {
      ...activity,
      draft: preserveDraft ? previous.draft : (persistedQuantity === null ? "" : String(persistedQuantity)),
      revision: preserveDraft ? previous.revision : revision,
      requestId: preserveDraft ? previous.requestId : "",
      dirty: preserveDraft,
      saveState: preserveDraft ? previous.saveState : "idle",
      saveError: preserveDraft ? previous.saveError : "",
    }];
  }).filter(([planId]) => Boolean(planId)))
);

export const buildActivityQuantitySaveRequest = ({ row, context, personal = false } = {}) => {
  const draft = normalizeActivityQuantityInput(row?.draft);
  if (draft === null || draft === "") return null;
  const quantity = Number(draft);
  const expectedRevision = Number(row?.revision);
  const requestId = text(row?.requestId) || createActivityQuantityRequestId();
  if (!Number.isSafeInteger(quantity) || quantity < 0 || !Number.isInteger(expectedRevision) || expectedRevision < 0) return null;
  return {
    request: {
      action: personal ? "record_personal_quantity" : "record_quantity",
      planId: text(row?.activityPlanId),
      storeId: text(context?.storeId),
      operationalDate: text(context?.operationalDate),
      quantity,
      expectedRevision,
      reportRequestId: requestId,
    },
    requestId,
  };
};

// Unreported activities display zero but remain unreported until explicitly submitted.
export const activityQuantitySubmissionRows = rows => {
  const available = Object.values(rows || {}).filter(row => row.saveState !== 'saving');
  const changed = available.filter(row => row.dirty || row.recordExists !== true);
  return (changed.length ? changed : available).map(row => ({ ...row, draft: row.draft === '' ? '0' : row.draft }));
};
