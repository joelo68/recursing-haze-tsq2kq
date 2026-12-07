import {
  PROJECTION_MODEL_SCHEMA_VERSION,
  PROJECTION_SEMANTIC_VERSION,
  PROJECTION_MIN_PHASE_SOURCE_MONTHS,
  PROJECTION_PHASE_MIN_DAYS_PASSED,
  PROJECTION_PHASE_SCHEMA_VERSION,
  PROJECTION_STRATEGY_V2,
  PROJECTION_V2_BRANDS,
  getExpectedProjectionSourceMonths,
} from "./projectionModelConsumer.js";
import {
  PROJECTION_ACCURACY_HISTORICAL_EVIDENCE,
} from "../data/projectionAccuracyHistoricalEvidence.js";
import {
  PROJECTION_ACCURACY_HISTORICAL_CURRENT_AUTHORITY_EVIDENCE,
} from "../data/projectionAccuracyHistoricalCurrentAuthorityEvidence.js";

export const PROJECTION_ACCURACY_SCHEMA_VERSION = "projection-accuracy-v1";
export const PROJECTION_ACCURACY_CHECKPOINT_SEMANTIC_VERSION = "projection-accuracy-checkpoint-v1";
export const PROJECTION_ACCURACY_SCORE_SEMANTIC_VERSION = "projection-accuracy-score-v1";
export const PROJECTION_ACCURACY_FINAL_ACTUAL_SOURCE = "verified_dashboard_summary";
export const PROJECTION_ACCURACY_CHECKPOINT_KEYS = Object.freeze([
  "day05",
  "day07",
  "day10",
  "day15",
  "day20",
  "day25",
]);

export const PROJECTION_ACCURACY_METHOD_LABELS = Object.freeze({
  effective: "目前使用的推估方式",
  shadowV1: "原本推估方式",
  currentPace: "依目前進度推估",
});

export const PROJECTION_HISTORICAL_METHOD_LABELS = Object.freeze({
  effective: "智慧校正推估",
  shadowV1: "原本推估方式",
  currentPace: "依目前進度推估",
});

export const SMART_FORECAST_CONTROL_CENTER_SCHEMA_VERSION = "smart-forecast-control-center-v1";

export const SMART_FORECAST_ACCRUAL_CANDIDATE = Object.freeze({
  candidateId: "projection-accrual-residual-shadow-v1",
  activationDate: "2026-10-07",
  eligibleBrands: Object.freeze(["cyj", "anniu"]),
  metric: "accrual",
  trainingMonths: Object.freeze(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]),
  independentMonthCountPerBrand: 5,
  formalSwitchAllowed: false,
  automaticModeAllowed: false,
});

const SMART_FORECAST_CHECKPOINT_DAYS = Object.freeze([5, 7, 10, 15, 20, 25]);

const normalizeBrandId = (value = "") => {
  const text = String(value || "").trim().toLowerCase();
  if (["cyj", "drcyj", "default", "default-app-id"].includes(text)) return "cyj";
  if (["anniu", "anew", "安妞"].includes(text)) return "anniu";
  if (["yibo", "伊啵"].includes(text)) return "yibo";
  return "";
};

const normalizeYearMonth = (value = "") => {
  const text = String(value || "").trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(text) ? text : "";
};

const sameArray = (left = [], right = []) =>
  JSON.stringify(Array.isArray(left) ? left : [])
  === JSON.stringify(Array.isArray(right) ? right : []);

export const getTaipeiProjectionYearMonth = (now = new Date()) => {
  const date = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  return normalizeYearMonth(`${year}-${month}`);
};

export const getTaipeiProjectionDateKey = (now = new Date()) => {
  const date = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  const day = parts.find((part) => part.type === "day")?.value || "";
  const value = `${year}-${month}-${day}`;
  return /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[0-1])$/.test(value) ? value : "";
};

const buildPhaseMetricStatus = (metric = null) => {
  const sourceMonthCount = Math.max(0, Number(metric?.sourceMonthCount || 0));
  const completeSourceMonths = Array.isArray(metric?.completeSourceMonths)
    ? metric.completeSourceMonths.map(normalizeYearMonth).filter(Boolean)
    : [];
  const reliable = metric?.reliable === true
    && sourceMonthCount >= PROJECTION_MIN_PHASE_SOURCE_MONTHS;

  return { reliable, sourceMonthCount, completeSourceMonths };
};

export const buildProjectionObservabilitySnapshot = ({
  model = null,
  brandId = "",
  currentYearMonth = "",
} = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const selectedYearMonth = normalizeYearMonth(currentYearMonth);
  const expectedSourceMonths = getExpectedProjectionSourceMonths(selectedYearMonth);
  const v2Expected = PROJECTION_V2_BRANDS.includes(normalizedBrandId);

  const base = {
    brandId: normalizedBrandId,
    currentYearMonth: selectedYearMonth,
    expectedSourceMonths,
    exists: Boolean(model && typeof model === "object"),
    status: "missing",
    statusLabel: "模型尚未讀取",
    statusDetail: "",
    strategyLabel: v2Expected ? "預計使用智慧校正" : "標準推估",
    v2Expected,
    v2Active: false,
    modelMonth: "",
    modelMonthCurrent: false,
    sourceMonths: [],
    sourceMonthsCurrent: false,
    schemaVersion: "",
    semanticVersion: "",
    strategyVersion: "",
    phaseSchemaVersion: "",
    phaseMinDay: PROJECTION_PHASE_MIN_DAYS_PASSED,
    phaseSourceMonthMinimum: PROJECTION_MIN_PHASE_SOURCE_MONTHS,
    cashPhase: buildPhaseMetricStatus(null),
    accrualPhase: buildPhaseMetricStatus(null),
    generatedAtText: "",
    trigger: "",
    storeCount: 0,
    excludedStoreCount: 0,
  };

  if (!base.exists) {
    return {
      ...base,
      status: "missing",
      statusLabel: "尚無可用的推估模型",
      statusDetail: "目前品牌尚未建立可供推估使用的模型資料。",
    };
  }

  const modelBrandId = normalizeBrandId(model?.brandId);
  const modelMonth = normalizeYearMonth(model?.modelMonth);
  const sourceMonths = Array.isArray(model?.sourceMonths)
    ? model.sourceMonths.map(normalizeYearMonth).filter(Boolean)
    : [];
  const phase = model?.brand?.phaseCalibration || null;
  const phaseSchemaVersion = String(phase?.schemaVersion || "");
  const strategyVersion = String(model?.strategyVersion || "");
  const v2Active = (
    v2Expected
    && strategyVersion === PROJECTION_STRATEGY_V2
    && phase?.enabled === true
    && phaseSchemaVersion === PROJECTION_PHASE_SCHEMA_VERSION
    && normalizeBrandId(phase?.brandId) === normalizedBrandId
    && String(phase?.strategyVersion || "") === PROJECTION_STRATEGY_V2
    && sameArray(phase?.sourceMonths || [], sourceMonths)
  );
  const cashPhase = buildPhaseMetricStatus(phase?.cash);
  const accrualPhase = buildPhaseMetricStatus(phase?.accrual);

  const snapshot = {
    ...base,
    exists: true,
    modelMonth,
    modelMonthCurrent: Boolean(selectedYearMonth && modelMonth === selectedYearMonth),
    sourceMonths,
    sourceMonthsCurrent: Boolean(expectedSourceMonths.length && sameArray(sourceMonths, expectedSourceMonths)),
    schemaVersion: String(model?.schemaVersion || ""),
    semanticVersion: String(model?.semanticVersion || ""),
    strategyVersion,
    phaseSchemaVersion,
    v2Active,
    strategyLabel: v2Active ? "智慧校正" : (v2Expected ? "暫時使用標準推估" : "標準推估"),
    cashPhase,
    accrualPhase,
    generatedAtText: String(model?.generatedAtText || ""),
    trigger: String(model?.trigger || ""),
    storeCount: Object.keys(model?.stores || {}).length,
    excludedStoreCount: Array.isArray(model?.excludedStoreKeys) ? model.excludedStoreKeys.length : 0,
  };

  if (modelBrandId !== normalizedBrandId) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "品牌資料不一致",
      statusDetail: `文件 brandId=${modelBrandId || "unknown"}，目前品牌=${normalizedBrandId || "unknown"}。`,
    };
  }

  if (
    snapshot.schemaVersion !== PROJECTION_MODEL_SCHEMA_VERSION
    || snapshot.semanticVersion !== PROJECTION_SEMANTIC_VERSION
  ) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "推估模型需要更新",
      statusDetail: `${snapshot.schemaVersion || "no-schema"} / ${snapshot.semanticVersion || "no-semantic"}`,
    };
  }

  if (!snapshot.modelMonthCurrent || !snapshot.sourceMonthsCurrent) {
    return {
      ...snapshot,
      status: "warning",
      statusLabel: "模型月份或來源月份待更新",
      statusDetail: `modelMonth=${snapshot.modelMonth || "-"}；sourceMonths=${snapshot.sourceMonths.join(", ") || "-"}`,
    };
  }

  if (v2Expected) {
    if (!snapshot.v2Active) {
      return {
        ...snapshot,
        status: "warning",
        statusLabel: "智慧校正推估尚未就緒",
        statusDetail: "目前品牌預計使用智慧校正推估，但必要資料尚未完整符合正式條件。",
      };
    }

    if (!snapshot.cashPhase.reliable || !snapshot.accrualPhase.reliable) {
      return {
        ...snapshot,
        status: "warning",
        statusLabel: "部分推估指標暫不穩定",
        statusDetail: `現金=${snapshot.cashPhase.reliable ? "可使用" : "暫用標準方式"}；權責=${snapshot.accrualPhase.reliable ? "可使用" : "暫用標準方式"}`,
      };
    }

    return {
      ...snapshot,
      status: "healthy",
      statusLabel: "智慧校正推估狀態正常",
      statusDetail: "現金與權責推估資料皆符合目前正式使用條件。",
    };
  }

  if (strategyVersion === PROJECTION_STRATEGY_V2 || phase?.enabled === true) {
    return {
      ...snapshot,
      status: "warning",
      statusLabel: "推估方式資料需要確認",
      statusDetail: "目前品牌尚未正式切換智慧校正推估，請先完成推估資料確認。",
    };
  }

  return {
    ...snapshot,
    status: "healthy",
    statusLabel: "標準推估狀態正常",
    statusDetail: "目前品牌維持標準推估，尚未啟用智慧校正。",
  };
};


const normalizePersistedScoreSummary = (summary = null) => {
  if (!summary || typeof summary !== "object") {
    return {
      count: 0,
      actualSum: null,
      absErrorSum: null,
      errorSum: null,
      wapePct: null,
      biasPct: null,
      meanApePct: null,
    };
  }

  const finiteOrNull = (value) => (
    typeof value === "number" && Number.isFinite(value) ? value : null
  );

  const rawCount = Number(summary.count);
  return {
    count: Number.isFinite(rawCount) ? Math.max(0, rawCount) : 0,
    actualSum: finiteOrNull(summary.actualSum),
    absErrorSum: finiteOrNull(summary.absErrorSum),
    errorSum: finiteOrNull(summary.errorSum),
    wapePct: finiteOrNull(summary.wapePct),
    biasPct: finiteOrNull(summary.biasPct),
    meanApePct: finiteOrNull(summary.meanApePct),
  };
};

const buildPersistedMethodComparison = (metricOverall = {}, { includeShadowV1 = true } = {}) => {
  const methods = {
    effective: normalizePersistedScoreSummary(metricOverall?.effective),
    shadowV1: normalizePersistedScoreSummary(metricOverall?.shadowV1),
    currentPace: normalizePersistedScoreSummary(metricOverall?.currentPace),
    effectiveV2AppliedOnly: normalizePersistedScoreSummary(metricOverall?.effectiveV2AppliedOnly),
  };

  const comparableKeys = ["effective", ...(includeShadowV1 ? ["shadowV1"] : []), "currentPace"]
    .filter((key) => methods[key].count > 0 && methods[key].wapePct !== null);

  const bestWape = comparableKeys.length
    ? Math.min(...comparableKeys.map((key) => methods[key].wapePct))
    : null;
  const bestMethods = bestWape === null
    ? []
    : comparableKeys.filter((key) => Math.abs(methods[key].wapePct - bestWape) <= 1e-9);

  return { methods, bestMethods };
};

const normalizeCheckpointScore = (state = null) => {
  const score = state?.score && typeof state.score === "object" ? state.score : null;
  const finiteOrNull = (value) => (
    typeof value === "number" && Number.isFinite(value) ? value : null
  );
  return {
    eligible: state?.eligible === true,
    reason: String(state?.reason || ""),
    checkpointReasons: Array.isArray(state?.checkpointReasons)
      ? state.checkpointReasons.map(String)
      : [],
    forecast: finiteOrNull(score?.forecast),
    actual: finiteOrNull(score?.actual),
    error: finiteOrNull(score?.error),
    absError: finiteOrNull(score?.absError),
    apePct: finiteOrNull(score?.apePct),
    accuracyPctDisplay: finiteOrNull(score?.accuracyPctDisplay),
    biasPct: finiteOrNull(score?.biasPct),
  };
};

export const buildProjectionAccuracyObservabilitySnapshot = ({
  accuracy = null,
  brandId = "",
  yearMonth = "",
  currentYearMonth = "",
} = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const selectedYearMonth = normalizeYearMonth(yearMonth);
  const normalizedCurrentMonth = normalizeYearMonth(currentYearMonth);
  const v2Expected = PROJECTION_V2_BRANDS.includes(normalizedBrandId);

  const base = {
    brandId: normalizedBrandId,
    yearMonth: selectedYearMonth,
    currentYearMonth: normalizedCurrentMonth,
    exists: Boolean(accuracy && typeof accuracy === "object"),
    status: "missing",
    statusLabel: "尚無推估驗證資料",
    statusDetail: "",
    schemaVersion: "",
    semanticVersion: "",
    scoreSemanticVersion: "",
    scoreRevision: 0,
    scoredAtText: "",
    updatedAtText: "",
    checkpointKeys: [],
    checkpointCount: 0,
    expectedCheckpointCount: PROJECTION_ACCURACY_CHECKPOINT_KEYS.length,
    scoringAvailable: false,
    finalActual: {
      source: "",
      cash: null,
      accrual: null,
    },
    v2Expected,
    v2AppliedCheckpointCount: {
      cash: 0,
      accrual: 0,
    },
    metrics: {
      cash: buildPersistedMethodComparison({}, { includeShadowV1: true }),
      accrual: buildPersistedMethodComparison({}, { includeShadowV1: true }),
    },
    checkpointRows: [],
  };

  if (!normalizedBrandId || !selectedYearMonth) {
    return {
      ...base,
      status: "error",
      statusLabel: "推估驗證查詢範圍無效",
      statusDetail: "品牌或月份格式無法辨識。",
    };
  }

  if (!base.exists) {
    const isCurrent = normalizedCurrentMonth && selectedYearMonth === normalizedCurrentMonth;
    return {
      ...base,
      status: "warning",
      statusLabel: isCurrent ? "本月尚未累積驗證時間點" : "此月份沒有當時保存的單月追蹤紀錄",
      statusDetail: isCurrent
        ? "系統會在每月 5 / 7 / 10 / 15 / 20 / 25 日保存驗證時間點；尚未到保存日或當日紀錄尚未建立。"
        : "這不代表歷史業績遺失；若該月份具備完整歷史驗證，可於下方「歷史推估驗證」查看比較結果。",
    };
  }

  const documentBrandId = normalizeBrandId(accuracy?.brandId);
  const documentYearMonth = normalizeYearMonth(accuracy?.yearMonth);
  const schemaVersion = String(accuracy?.schemaVersion || "");
  const semanticVersion = String(accuracy?.semanticVersion || "");
  const checkpoints = accuracy?.checkpoints && typeof accuracy.checkpoints === "object"
    ? accuracy.checkpoints
    : {};
  const checkpointKeys = PROJECTION_ACCURACY_CHECKPOINT_KEYS.filter((key) => Boolean(checkpoints[key]));
  const checkpointCount = checkpointKeys.length;

  const phaseAppliedCount = (metric) => checkpointKeys.reduce(
    (count, key) => count + (checkpoints[key]?.model?.runtimePhase?.[metric]?.phaseApplied === true ? 1 : 0),
    0
  );
  const v2AppliedCheckpointCount = {
    cash: phaseAppliedCount("cash"),
    accrual: phaseAppliedCount("accrual"),
  };

  const snapshot = {
    ...base,
    exists: true,
    schemaVersion,
    semanticVersion,
    updatedAtText: String(accuracy?.updatedAtText || ""),
    checkpointKeys,
    checkpointCount,
    v2AppliedCheckpointCount,
  };

  if (documentBrandId !== normalizedBrandId) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "推估驗證品牌資料不一致",
      statusDetail: `文件 brandId=${documentBrandId || "unknown"}，目前品牌=${normalizedBrandId}.`,
    };
  }

  if (documentYearMonth !== selectedYearMonth) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "推估驗證月份資料不一致",
      statusDetail: `文件 yearMonth=${documentYearMonth || "unknown"}，查詢月份=${selectedYearMonth}.`,
    };
  }

  if (
    schemaVersion !== PROJECTION_ACCURACY_SCHEMA_VERSION
    || semanticVersion !== PROJECTION_ACCURACY_CHECKPOINT_SEMANTIC_VERSION
  ) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "推估驗證資料版本不相容",
      statusDetail: `${schemaVersion || "no-schema"} / ${semanticVersion || "no-semantic"}`,
    };
  }

  if (!v2Expected && (v2AppliedCheckpointCount.cash > 0 || v2AppliedCheckpointCount.accrual > 0)) {
    return {
      ...snapshot,
      status: "error",
      statusLabel: "推估方式資料不一致",
      statusDetail: "此品牌目前使用標準推估，不應出現智慧校正的驗證紀錄；畫面已停止顯示該份結果。",
    };
  }

  const scoreMeta = accuracy?.scoreMeta && typeof accuracy.scoreMeta === "object"
    ? accuracy.scoreMeta
    : null;
  const scorecard = accuracy?.scorecard && typeof accuracy.scorecard === "object"
    ? accuracy.scorecard
    : null;
  const finalActual = accuracy?.finalActual && typeof accuracy.finalActual === "object"
    ? accuracy.finalActual
    : null;

  if (!scoreMeta || !scorecard || !finalActual) {
    const isCurrent = normalizedCurrentMonth && selectedYearMonth === normalizedCurrentMonth;
    return {
      ...snapshot,
      status: "warning",
      statusLabel: isCurrent ? "驗證時間點累積中" : "等待月底驗證結果",
      statusDetail: checkpointCount
        ? `已保存 ${checkpointCount}/${PROJECTION_ACCURACY_CHECKPOINT_KEYS.length} 個驗證時間點；目前尚未完成月底正式業績。`
        : "月份驗證紀錄已建立，但目前還沒有可比較的時間點。",
    };
  }

  const scoreSemanticVersion = String(scoreMeta?.semanticVersion || "");
  if (scoreSemanticVersion !== PROJECTION_ACCURACY_SCORE_SEMANTIC_VERSION) {
    return {
      ...snapshot,
      scoreSemanticVersion,
      status: "error",
      statusLabel: "月底驗證資料版本不相容",
      statusDetail: "這份月底驗證紀錄使用不同資料版本，為避免誤判暫不顯示。",
    };
  }

  const finalActualSource = String(finalActual?.source || "");
  const finalAuthorityBrandId = normalizeBrandId(finalActual?.authority?.brandId);
  const finalAuthorityMonth = normalizeYearMonth(finalActual?.authority?.yearMonth);
  if (
    finalActualSource !== PROJECTION_ACCURACY_FINAL_ACTUAL_SOURCE
    || finalAuthorityBrandId !== normalizedBrandId
    || finalAuthorityMonth !== selectedYearMonth
  ) {
    return {
      ...snapshot,
      scoreSemanticVersion,
      status: "error",
      statusLabel: "月底實際業績來源不相容",
      statusDetail: "月底實際業績不是目前品牌與月份已確認的正式月結來源，為避免誤判暫不顯示。",
    };
  }

  const cashActual = (
    typeof finalActual?.cash?.value === "number" && Number.isFinite(finalActual.cash.value)
      ? finalActual.cash.value
      : null
  );
  const accrualActual = (
    typeof finalActual?.accrual?.value === "number" && Number.isFinite(finalActual.accrual.value)
      ? finalActual.accrual.value
      : null
  );
  if (cashActual === null || accrualActual === null) {
    return {
      ...snapshot,
      scoreSemanticVersion,
      status: "error",
      statusLabel: "月底實際業績資料不完整",
      statusDetail: "正式月底現金或權責業績缺少有效數值；畫面不會自行補算。",
    };
  }

  const metrics = {
    cash: buildPersistedMethodComparison(scorecard?.overall?.cash, { includeShadowV1: true }),
    accrual: buildPersistedMethodComparison(scorecard?.overall?.accrual, { includeShadowV1: true }),
  };

  const checkpointRows = checkpointKeys.map((checkpointKey) => {
    const persisted = scorecard?.byCheckpoint?.[checkpointKey] || {};
    const checkpoint = checkpoints[checkpointKey] || {};
    return {
      checkpointKey,
      cutoffDate: String(persisted?.cutoffDate || checkpoint?.cutoffDate || ""),
      cutoffDay: Math.max(0, Number(persisted?.cutoffDay || checkpoint?.cutoffDay || 0)),
      phaseApplied: {
        cash: checkpoint?.model?.runtimePhase?.cash?.phaseApplied === true,
        accrual: checkpoint?.model?.runtimePhase?.accrual?.phaseApplied === true,
      },
      cash: {
        effective: normalizeCheckpointScore(persisted?.cash?.effective),
        shadowV1: normalizeCheckpointScore(persisted?.cash?.shadowV1),
        currentPace: normalizeCheckpointScore(persisted?.cash?.currentPace),
      },
      accrual: {
        effective: normalizeCheckpointScore(persisted?.accrual?.effective),
        shadowV1: normalizeCheckpointScore(persisted?.accrual?.shadowV1),
        currentPace: normalizeCheckpointScore(persisted?.accrual?.currentPace),
      },
    };
  });

  return {
    ...snapshot,
    status: "healthy",
    statusLabel: "月底驗證結果已建立",
    statusDetail: `已使用正式月底業績完成 ${checkpointCount} 個驗證時間點的比較；畫面只呈現已保存結果，不重新推算。`,
    scoreSemanticVersion,
    scoreRevision: Math.max(0, Number(scoreMeta?.scoreRevision || 0)),
    scoredAtText: String(scoreMeta?.scoredAtText || accuracy?.scoreUpdatedAtText || ""),
    scoringAvailable: true,
    finalActual: {
      source: finalActualSource,
      cash: {
        value: cashActual,
        status: String(finalActual?.cash?.status || ""),
      },
      accrual: {
        value: accrualActual,
        status: String(finalActual?.accrual?.status || ""),
      },
    },
    metrics,
    checkpointRows,
  };
};


export const getProjectionAccuracyDisplayPct = (wapePct) => {
  if (typeof wapePct !== "number" || !Number.isFinite(wapePct)) return null;
  return Math.max(0, Math.min(100, 100 - wapePct));
};

export const describeProjectionBias = (biasPct) => {
  if (typeof biasPct !== "number" || !Number.isFinite(biasPct)) return "偏差資料不足";
  const magnitude = Math.abs(biasPct);
  if (magnitude < 0.005) return "平均接近實際";
  return `平均${biasPct < 0 ? "偏低" : "偏高"} ${magnitude.toFixed(2)}%`;
};

export const PROJECTION_ACCURACY_HISTORY_SCHEMA_VERSION = "projection-accuracy-history-v1";
export const PROJECTION_ACCURACY_HISTORY_COMPARISON_MODE = "v2_vs_v1_vs_pace";
export const PROJECTION_ACCURACY_HISTORY_STATISTICS_VERSION = "normalized-wape-components-v1";
export const PROJECTION_ACCURACY_HISTORY_DEFAULT_MONTH_COUNT = 4;

const HISTORY_METHOD_KEYS = Object.freeze(["effective", "shadowV1", "currentPace"]);
const HISTORY_METRIC_KEYS = Object.freeze(["cash", "accrual"]);
const HISTORICAL_STATIC_EVIDENCE_TYPES = Object.freeze([
  "historical_backtest",
  "historical_backtest_current_authority",
]);

const finiteOrNull = (value) => (
  typeof value === "number" && Number.isFinite(value) ? value : null
);

const normalizeHistoricalScoreState = (state = null) => ({
  eligible: state?.eligible === true,
  actualWeight: finiteOrNull(state?.actualWeight),
  errorWeight: finiteOrNull(state?.errorWeight),
  absErrorWeight: finiteOrNull(state?.absErrorWeight),
});

const summarizeHistoricalStates = (states = []) => {
  const rows = states
    .map(normalizeHistoricalScoreState)
    .filter((row) => (
      row.eligible === true
      && row.actualWeight !== null
      && row.errorWeight !== null
      && row.absErrorWeight !== null
      && row.actualWeight > 0
    ));
  const actualWeightSum = rows.reduce((sum, row) => sum + row.actualWeight, 0);
  const absErrorWeightSum = rows.reduce((sum, row) => sum + row.absErrorWeight, 0);
  const errorWeightSum = rows.reduce((sum, row) => sum + row.errorWeight, 0);
  const wapePct = actualWeightSum > 0
    ? Number(((absErrorWeightSum / actualWeightSum) * 100).toFixed(4))
    : null;
  const biasPct = actualWeightSum > 0
    ? Number(((errorWeightSum / actualWeightSum) * 100).toFixed(4))
    : null;
  return {
    count: rows.length,
    actualWeightSum: actualWeightSum > 0 ? actualWeightSum : null,
    absErrorWeightSum: rows.length ? absErrorWeightSum : null,
    errorWeightSum: rows.length ? errorWeightSum : null,
    wapePct,
    biasPct,
  };
};

const buildHistoricalDisplayScore = (score = null) => {
  const count = Math.max(0, Number(score?.count || 0));
  const wapePct = finiteOrNull(score?.wapePct);
  const biasPct = finiteOrNull(score?.biasPct);
  return {
    count,
    accuracyPct: getProjectionAccuracyDisplayPct(wapePct),
    averageErrorPct: wapePct,
    biasPct,
    tendencyLabel: describeProjectionBias(biasPct),
  };
};

const buildHistoricalMethodSetFromStates = (statesByMethod = {}) => {
  const methods = Object.fromEntries(
    HISTORY_METHOD_KEYS.map((key) => [
      key,
      buildHistoricalDisplayScore(summarizeHistoricalStates(statesByMethod?.[key] || [])),
    ])
  );
  const comparable = Object.entries(methods)
    .filter(([, score]) => score.count > 0 && score.accuracyPct !== null);
  const bestAccuracy = comparable.length
    ? Math.max(...comparable.map(([, score]) => score.accuracyPct))
    : null;
  const bestMethods = bestAccuracy === null
    ? []
    : comparable
      .filter(([, score]) => Math.abs(score.accuracyPct - bestAccuracy) <= 1e-9)
      .map(([key]) => key);
  return { methods, bestMethods };
};

const isCompleteComparableHistoryMonth = ({ month = null, brandId = "", checkpointDays = [] } = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const normalizedMonth = normalizeYearMonth(month?.yearMonth || "");
  if (!normalizedBrandId || !normalizedMonth) return false;
  if (!PROJECTION_V2_BRANDS.includes(normalizedBrandId)) return false;
  if (normalizeBrandId(month?.brandId) !== normalizedBrandId) return false;
  if (month?.complete !== true) return false;
  if (String(month?.comparisonMode || "") !== PROJECTION_ACCURACY_HISTORY_COMPARISON_MODE) return false;
  if (String(month?.statisticsVersion || "") !== PROJECTION_ACCURACY_HISTORY_STATISTICS_VERSION) return false;
  const evidenceType = String(month?.evidenceType || "");
  if (
    evidenceType !== "live_checkpoint"
    && !HISTORICAL_STATIC_EVIDENCE_TYPES.includes(evidenceType)
  ) return false;
  if (evidenceType === "live_checkpoint") {
    if (String(month?.scoreSemanticVersion || "") !== PROJECTION_ACCURACY_SCORE_SEMANTIC_VERSION) return false;
    if (!(Number(month?.scoreRevision || 0) >= 1)) return false;
    if (!String(month?.inputSignature || "").trim()) return false;
  }

  const checkpoints = month?.checkpoints && typeof month.checkpoints === "object"
    ? month.checkpoints
    : {};
  for (const day of checkpointDays) {
    const key = `day${String(day).padStart(2, "0")}`;
    const checkpoint = checkpoints[key];
    if (!checkpoint || Number(checkpoint.cutoffDay || 0) !== Number(day)) return false;
    if (String(checkpoint.cutoffDate || "") !== `${normalizedMonth}-${String(day).padStart(2, "0")}`) return false;
    for (const metric of HISTORY_METRIC_KEYS) {
      if (checkpoint?.phaseApplied?.[metric] !== true) return false;
      for (const method of HISTORY_METHOD_KEYS) {
        const state = normalizeHistoricalScoreState(checkpoint?.[metric]?.[method]);
        if (
          state.eligible !== true
          || state.actualWeight === null
          || state.errorWeight === null
          || state.absErrorWeight === null
          || state.actualWeight <= 0
        ) return false;
      }
    }
  }
  return true;
};

const explainHistoricalMonth = ({ month, brandId, checkpointDays }) => {
  if (!month || typeof month !== "object") return "沒有可用的歷史比較紀錄";
  if (normalizeBrandId(month.brandId) !== normalizeBrandId(brandId)) return "品牌資料不一致";
  if (month.complete !== true) return "歷史比較紀錄標示未完成";
  if (month.comparisonMode !== PROJECTION_ACCURACY_HISTORY_COMPARISON_MODE || month.statisticsVersion !== PROJECTION_ACCURACY_HISTORY_STATISTICS_VERSION) return "歷史比較資料格式不相符";
  if (month.evidenceType === "live_checkpoint" && (month.scoreSemanticVersion !== PROJECTION_ACCURACY_SCORE_SEMANTIC_VERSION || !(Number(month.scoreRevision) >= 1) || !String(month.inputSignature || "").trim())) return "月底比較版本或核對資訊不完整";
  if (month.evidenceType !== "live_checkpoint" && !HISTORICAL_STATIC_EVIDENCE_TYPES.includes(month.evidenceType)) return "歷史比較來源不相符";
  for (const day of checkpointDays) {
    const c = month.checkpoints?.[`day${String(day).padStart(2,"0")}`];
    if (!c) return `${day} 日缺少比較紀錄`;
    if (Number(c.cutoffDay) !== day || c.cutoffDate !== `${month.yearMonth}-${String(day).padStart(2,"0")}`) return `${day} 日比較日期不一致`;
    for (const metric of HISTORY_METRIC_KEYS) {
      const label = metric === "cash" ? "現金" : "權責";
      if (c.phaseApplied?.[metric] !== true) return `${day} 日${label}智慧校正未套用`;
      for (const method of HISTORY_METHOD_KEYS) {
        const state = normalizeHistoricalScoreState(c?.[metric]?.[method]);
        if (!state.eligible || state.actualWeight === null || state.errorWeight === null || state.absErrorWeight === null || state.actualWeight <= 0) return `${day} 日${label}比較結果不完整或不符合條件`;
      }
    }
  }
  return "歷史比較資料不符合完整性條件";
};

const normalizeLiveHistoryDocuments = ({ documents = [], brandId = "" } = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const months = {};
  for (const document of Array.isArray(documents) ? documents : []) {
    if (!document || typeof document !== "object") continue;
    if (String(document.schemaVersion || "") !== PROJECTION_ACCURACY_HISTORY_SCHEMA_VERSION) continue;
    if (String(document.comparisonMode || "") !== PROJECTION_ACCURACY_HISTORY_COMPARISON_MODE) continue;
    if (String(document.statisticsVersion || "") !== PROJECTION_ACCURACY_HISTORY_STATISTICS_VERSION) continue;
    if (normalizeBrandId(document.brandId) !== normalizedBrandId) continue;
    const year = String(document.year || "");
    if (!/^\d{4}$/.test(year)) continue;
    const rawMonths = document.months && typeof document.months === "object" ? document.months : {};
    Object.entries(rawMonths).forEach(([yearMonth, month]) => {
      const normalizedMonth = normalizeYearMonth(yearMonth);
      if (!normalizedMonth || !normalizedMonth.startsWith(`${year}-`)) return;
      months[normalizedMonth] = month;
    });
  }
  return months;
};

export const getProjectionHistoryYearsForRange = ({
  startMonth = "",
  endMonth = "",
  currentYearMonth = "",
  maxYears = 5,
} = {}) => {
  const start = normalizeYearMonth(startMonth);
  const end = normalizeYearMonth(endMonth);
  const current = normalizeYearMonth(currentYearMonth);
  if (!start && !end) return current ? [current.slice(0, 4)] : [];
  if (!start || !end || start > end) return [];
  const first = Number(start.slice(0, 4));
  const last = Number(end.slice(0, 4));
  if (!Number.isInteger(first) || !Number.isInteger(last) || last < first) return [];
  if (last - first + 1 > Math.max(1, Number(maxYears || 5))) return [];
  return Array.from({ length: last - first + 1 }, (_, index) => String(first + index));
};

export const buildProjectionHistoricalAccuracyComparison = ({
  brandId = "",
  evidence = PROJECTION_ACCURACY_HISTORICAL_EVIDENCE,
  supplementalEvidence = PROJECTION_ACCURACY_HISTORICAL_CURRENT_AUTHORITY_EVIDENCE,
  liveHistoryDocuments = [],
  startMonth = "",
  endMonth = "",
  latestMonthCount = PROJECTION_ACCURACY_HISTORY_DEFAULT_MONTH_COUNT,
} = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const checkpointDays = Array.isArray(evidence?.checkpointDays)
    ? evidence.checkpointDays.map(Number).filter((day) => PROJECTION_ACCURACY_CHECKPOINT_KEYS.includes(`day${String(day).padStart(2, "0")}`))
    : PROJECTION_ACCURACY_CHECKPOINT_KEYS.map((key) => Number(key.replace("day", "")));
  const seedBrand = evidence?.brands?.[normalizedBrandId] || null;
  const primarySeedMonths = seedBrand?.months && typeof seedBrand.months === "object"
    ? seedBrand.months
    : {};
  const supplementalCheckpointDays = Array.isArray(supplementalEvidence?.checkpointDays)
    ? supplementalEvidence.checkpointDays.map(Number).filter((day) => (
      PROJECTION_ACCURACY_CHECKPOINT_KEYS.includes(`day${String(day).padStart(2, "0")}`)
    ))
    : [];
  const supplementalCompatible = (
    String(supplementalEvidence?.evidenceVersion || "")
      === "projection-accuracy-historical-current-authority-evidence-v1"
    && String(supplementalEvidence?.auditSchemaVersion || "")
      === "projection-accuracy-historical-backtest-current-authority-readonly-v1"
    && String(supplementalEvidence?.statisticsVersion || "")
      === PROJECTION_ACCURACY_HISTORY_STATISTICS_VERSION
    && sameArray(supplementalCheckpointDays, checkpointDays)
  );
  const supplementalBrand = supplementalCompatible
    ? (supplementalEvidence?.brands?.[normalizedBrandId] || null)
    : null;
  const supplementalSeedMonths = supplementalBrand?.months && typeof supplementalBrand.months === "object"
    ? supplementalBrand.months
    : {};
  const seedMonths = { ...primarySeedMonths, ...supplementalSeedMonths };
  const liveMonths = normalizeLiveHistoryDocuments({
    documents: liveHistoryDocuments,
    brandId: normalizedBrandId,
  });

  const mergedMonths = { ...seedMonths, ...liveMonths };
  const completeMonths = Object.entries(mergedMonths)
    .filter(([, month]) => isCompleteComparableHistoryMonth({
      month,
      brandId: normalizedBrandId,
      checkpointDays,
    }))
    .map(([yearMonth]) => normalizeYearMonth(yearMonth))
    .filter(Boolean)
    .sort();

  const requestedStart = normalizeYearMonth(startMonth);
  const requestedEnd = normalizeYearMonth(endMonth);
  const explicitRange = Boolean(startMonth || endMonth);
  const invalidRange = explicitRange && (!requestedStart || !requestedEnd || requestedStart > requestedEnd);
  const safeLatestCount = Math.max(1, Math.min(24, Number(latestMonthCount || PROJECTION_ACCURACY_HISTORY_DEFAULT_MONTH_COUNT)));
  const selectedMonths = invalidRange
    ? []
    : explicitRange
      ? completeMonths.filter((yearMonth) => yearMonth >= requestedStart && yearMonth <= requestedEnd)
      : completeMonths.slice(-safeLatestCount);

  const historyMonthDetails = Object.entries(mergedMonths)
    .filter(([yearMonth]) => normalizeYearMonth(yearMonth) && (!requestedStart || yearMonth >= requestedStart) && (!requestedEnd || yearMonth <= requestedEnd))
    .map(([yearMonth, month]) => ({ yearMonth, included: completeMonths.includes(yearMonth), reason: completeMonths.includes(yearMonth) ? "符合現有方式比較條件" : explainHistoricalMonth({ month, brandId: normalizedBrandId, checkpointDays }) }));
  const selectedRows = selectedMonths.map((yearMonth) => mergedMonths[yearMonth]);
  const historicalBacktestMonthCount = selectedRows.filter((row) => (
    HISTORICAL_STATIC_EVIDENCE_TYPES.includes(String(row?.evidenceType || ""))
  )).length;
  const currentAuthorityBacktestMonthCount = selectedRows.filter(
    (row) => row?.evidenceType === "historical_backtest_current_authority"
  ).length;
  const liveMonthCount = selectedRows.filter((row) => row?.evidenceType === "live_checkpoint").length;
  const monthRangeLabel = selectedMonths.length
    ? `${selectedMonths[0].replace("-", " 年 ")} 月～${selectedMonths[selectedMonths.length - 1].replace("-", " 年 ")} 月`
    : "";

  const base = {
    brandId: normalizedBrandId,
    available: false,
    status: invalidRange ? "error" : "warning",
    statusLabel: invalidRange ? "比較期間無效" : "目前沒有相同口徑的歷史驗證資料",
    statusDetail: invalidRange
      ? "請確認起始月份早於或等於結束月份。"
      : "歷史比較只納入資料完整且智慧校正確實套用的月份，不會用其他品牌或不同口徑資料補值。",
    evidenceVersion: String(evidence?.evidenceVersion || ""),
    generatedAtText: String(evidence?.generatedAtText || ""),
    sourceJsonSha256: String(evidence?.sourceJsonSha256 || ""),
    sourceReportSha256: String(evidence?.sourceReportSha256 || ""),
    supplementalEvidenceVersion: supplementalCompatible
      ? String(supplementalEvidence?.evidenceVersion || "")
      : "",
    supplementalGeneratedAtText: supplementalCompatible
      ? String(supplementalEvidence?.generatedAtText || "")
      : "",
    checkpointDays,
    availableMonths: completeMonths,
    targetMonths: selectedMonths,
    historyMonthDetails,
    rangeStartMonth: selectedMonths[0] || requestedStart || "",
    rangeEndMonth: selectedMonths[selectedMonths.length - 1] || requestedEnd || "",
    monthRangeLabel,
    trustedMonthCount: selectedMonths.length,
    historicalBacktestMonthCount,
    currentAuthorityBacktestMonthCount,
    liveMonthCount,
    rawRowCount: Math.max(0, Number(seedBrand?.rawRowCount || 0)),
    displayReadCount: 0,
    originalAuditReads: Math.max(0, Number(evidence?.auditCost?.estimatedBilledReads || 0)),
    originalAuditWrites: Math.max(0, Number(evidence?.auditCost?.writes || 0)),
    metrics: {
      cash: { overall: buildHistoricalMethodSetFromStates({}), checkpoints: [] },
      accrual: { overall: buildHistoricalMethodSetFromStates({}), checkpoints: [] },
    },
  };

  if (!normalizedBrandId || !PROJECTION_V2_BRANDS.includes(normalizedBrandId)) return base;
  if (invalidRange) return base;
  if (!selectedRows.length) {
    return {
      ...base,
      statusLabel: completeMonths.length ? "選擇期間沒有完整驗證月份" : base.statusLabel,
      statusDetail: completeMonths.length
        ? "請重新選擇包含可完整比較月份的期間。"
        : base.statusDetail,
    };
  }

  const buildMetric = (metricKey) => {
    const checkpointRows = checkpointDays.map((day) => {
      const checkpointKey = `day${String(day).padStart(2, "0")}`;
      const statesByMethod = Object.fromEntries(HISTORY_METHOD_KEYS.map((method) => [
        method,
        selectedRows.map((month) => month?.checkpoints?.[checkpointKey]?.[metricKey]?.[method]),
      ]));
      return {
        checkpointKey,
        day,
        label: `${day} 日`,
        ...buildHistoricalMethodSetFromStates(statesByMethod),
      };
    });

    const overallStates = Object.fromEntries(HISTORY_METHOD_KEYS.map((method) => [
      method,
      selectedRows.flatMap((month) => checkpointDays.map((day) => (
        month?.checkpoints?.[`day${String(day).padStart(2, "0")}`]?.[metricKey]?.[method]
      ))),
    ]));

    return {
      overall: buildHistoricalMethodSetFromStates(overallStates),
      checkpoints: checkpointRows,
    };
  };

  return {
    ...base,
    available: true,
    status: "healthy",
    statusLabel: "歷史驗證資料可用",
    statusDetail: `目前比較 ${selectedMonths.length} 個可完整比較月份；可自行調整月份區間。`,
    metrics: {
      cash: buildMetric("cash"),
      accrual: buildMetric("accrual"),
    },
  };
};


const normalizeProjectionDateKey = (value = "") => {
  const text = String(value || "").trim();
  return /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[0-1])$/.test(text) ? text : "";
};

const describeCandidateCheckpointIssue = (reason = "") => {
  const normalized = String(reason || "");
  if (normalized === "FORMAL_STANDARD_NOT_VALID") return "當次正式權責推估尚未完整，背景驗證沒有成立。";
  if (normalized === "CHECKPOINT_NOT_ELIGIBLE") return "這個日期不屬於目前的驗證時間點。";
  if (normalized === "BEFORE_CANDIDATE_ACTIVATION") return "當時新的權責模式尚未開始背景觀察。";
  if (normalized === "BRAND_NOT_ELIGIBLE") return "目前品牌尚未加入這一階段的背景觀察。";
  return "當次背景驗證沒有完成，建議確認當日推估資料是否完整。";
};

const describeScoreIssue = (entry) => {
  const reason = String(entry?.reason || "");
  if (reason === "CHECKPOINT_NOT_SCORE_ELIGIBLE") {
    const reasons = Array.isArray(entry?.checkpointReasons) ? entry.checkpointReasons : [];
    const labels = { CUTOFF_DAY_INCOMPLETE: "當時門市回報完整性未通過", ACTUAL_NOT_VALID: "當日實際業績無效", EFFECTIVE_PROJECTION_NOT_VALID: "目前推估資料無效", SHADOW_V1_NOT_VALID: "原推估資料未就緒", NAIVE_CURRENT_PACE_NOT_VALID: "依進度推估資料無效" };
    return reasons.length ? reasons.map((r) => labels[r] || `其他條件（${r}）`).join("、") : "當日資料不符合評分條件";
  }
  const labels = { SHADOW_V1_NOT_READY: "原推估資料未就緒", ACTUAL_NOT_POSITIVE_FOR_PERCENTAGE_SCORE: "月底實際業績不大於零", INVALID_FORECAST_OR_ACTUAL: "推估值或月底實際值無效", ACCRUAL_RESIDUAL_SHADOW_NOT_ELIGIBLE: "新模式未符合觀察條件" };
  return labels[reason] || (reason ? `比較條件（${reason}）` : "缺少完整比較資料");
};

const explainHistoricalScorecard = (accuracy) => {
  const byDay = accuracy?.scorecard?.byCheckpoint;
  if (!byDay) return "尚無逐日月底比較結果";
  for (const key of PROJECTION_ACCURACY_CHECKPOINT_KEYS) {
    const day = Number(key.slice(3));
    const row = byDay[key];
    if (!row) return `${day} 日缺少月底比較`;
    for (const metric of ["cash", "accrual"]) {
      const label = metric === "cash" ? "現金" : "權責";
      if (row.model?.runtimePhase?.[metric]?.phaseApplied !== true) return `${day} 日${label}智慧校正未套用`;
      for (const [method, name] of [["effective","目前模式"],["shadowV1","原本模式"],["currentPace","依進度模式"]]) {
        const state = row?.[metric]?.[method];
        if (!state || state.eligible !== true || !Number.isFinite(state.score?.actual) || !Number.isFinite(state.score?.error) || !Number.isFinite(state.score?.absError) || state.score.actual <= 0) return `${day} 日${label}${name}比較未通過：${describeScoreIssue(state)}`;
      }
    }
  }
  return "逐日比較條件已符合；年度歷史比較紀錄是否保存需另行確認";
};

// Re-evaluate immutable, same-time snapshots without changing saved records or model gates.
export const evaluateSavedForecastPerformance = ({ brandId = "", currentYearMonth = "", months = [] } = {}) => {
  const brand = normalizeBrandId(brandId);
  const current = normalizeYearMonth(currentYearMonth);
  if (!SMART_FORECAST_ACCRUAL_CANDIDATE.eligibleBrands.includes(brand) || !current) return [];
  const seen = new Set();
  return months.map(({ yearMonth, accuracy }) => {
    const month = normalizeYearMonth(yearMonth);
    if (!month || month >= current || seen.has(month)) return null;
    seen.add(month);
    const status = buildProjectionAccuracyObservabilitySnapshot({ accuracy, brandId: brand, yearMonth: month, currentYearMonth: current });
    if (status.status !== "healthy") return { yearMonth: month, available: false, reason: status.statusLabel, days: [] };
    const days = PROJECTION_ACCURACY_CHECKPOINT_KEYS.map((key) => {
      const checkpoint = accuracy.checkpoints?.[key];
      const date = `${month}-${key.slice(3)}`;
      const quality = checkpoint?.cutoffDayCompleteness;
      const qualityLabel = !quality ? "當時回報狀態不明" : quality.complete === true ? "當時回報完整" : (quality.scopeReady !== true || !Number.isFinite(quality.missingCount) || !Number.isFinite(quality.duplicateCount)) ? "當時回報範圍或品質待確認" : `當時 ${quality.missingCount} 家未回報${quality.duplicateCount ? `、${quality.duplicateCount} 家重複` : ""}`;
      const metrics = Object.fromEntries(["cash", "accrual"].map((metric) => {
        const finalActual = accuracy.finalActual?.[metric]?.value;
        const forecast = checkpoint?.effective?.[metric]?.standard;
        const reasons = checkpoint?.scoreEligibility?.[metric]?.reasons;
        const valid = checkpoint?.cutoffDate === date && Array.isArray(reasons)
          && reasons.every((reason) => ["CUTOFF_DAY_INCOMPLETE", "SHADOW_V1_NOT_VALID", "NAIVE_CURRENT_PACE_NOT_VALID"].includes(reason))
          && Number.isFinite(finalActual) && finalActual > 0 && Number.isFinite(forecast);
        const errorPct = valid ? Math.abs(forecast - finalActual) / finalActual * 100 : null;
        return [metric, { valid, errorPct }];
      }));
      const shadow = checkpoint?.accrualResidualShadow;
      const candidateValid = metrics.accrual.valid && date >= SMART_FORECAST_ACCRUAL_CANDIDATE.activationDate
        && shadow?.candidateId === SMART_FORECAST_ACCRUAL_CANDIDATE.candidateId
        && shadow?.eligible === true && Number.isFinite(shadow?.standard);
      const candidateErrorPct = candidateValid ? Math.abs(shadow.standard - accuracy.finalActual.accrual.value) / accuracy.finalActual.accrual.value * 100 : null;
      return { day: Number(key.slice(3)), present: Boolean(checkpoint), qualityLabel, qualityComplete: quality?.complete === true, metrics, candidateValid, candidateErrorPct };
    });
    const summarize = (rows, getError) => rows.length ? rows.reduce((sum, row) => sum + getError(row), 0) / rows.length : null;
    const cashRows = days.filter((d) => d.metrics.cash.valid);
    const actualRows = days.filter((d) => d.metrics.accrual.valid);
    const matched = days.filter((d) => d.candidateValid);
    const matchedComplete = matched.filter((d) => d.qualityComplete);
    return { yearMonth: month, available: true, days,
      usage: { cashCount: cashRows.length, cashMeanErrorPct: summarize(cashRows, (d) => d.metrics.cash.errorPct), accrualCount: actualRows.length, accrualMeanErrorPct: summarize(actualRows, (d) => d.metrics.accrual.errorPct) },
      comparison: { count: matched.length, completeCount: matchedComplete.length, currentMeanErrorPct: summarize(matched, (d) => d.metrics.accrual.errorPct), candidateMeanErrorPct: summarize(matched, (d) => d.candidateErrorPct), completeCurrentMeanErrorPct: summarize(matchedComplete, (d) => d.metrics.accrual.errorPct), completeCandidateMeanErrorPct: summarize(matchedComplete, (d) => d.candidateErrorPct) } };
  }).filter(Boolean);
};

// Only saved prospective candidate checkpoints are counted; historical reconstructions are excluded.
export const evaluateNaturalForecastMonths = ({ brandId = "", currentYearMonth = "", months = [] } = {}) => {
  const brand = normalizeBrandId(brandId);
  const current = normalizeYearMonth(currentYearMonth);
  if (!SMART_FORECAST_ACCRUAL_CANDIDATE.eligibleBrands.includes(brand) || !current) {
    return { available: false, months: [], completeCount: 0 };
  }
  const seen = new Set();
  const rows = months.map(({ yearMonth, accuracy }) => {
    const month = normalizeYearMonth(yearMonth);
    if (!month || month >= current || seen.has(month)) return null;
    seen.add(month);
    if (`${month}-25` < SMART_FORECAST_ACCRUAL_CANDIDATE.activationDate) return { yearMonth: month, complete: false, reason: "新模式尚未開始觀察" };
    const status = buildProjectionAccuracyObservabilitySnapshot({ accuracy, brandId: brand, yearMonth: month, currentYearMonth: current });
    if (status.status !== "healthy") return { yearMonth: month, complete: false, reason: status.statusLabel };
    const actual = accuracy.finalActual?.accrual?.value;
    if (!Number.isFinite(actual) || actual <= 0) return { yearMonth: month, complete: false, reason: "月底權責業績無法比較" };
    const [performance] = evaluateSavedForecastPerformance({ brandId: brand, currentYearMonth: current, months: [{ yearMonth: month, accuracy }] });
    const details = PROJECTION_ACCURACY_CHECKPOINT_KEYS.map((key) => {
      const item = accuracy.checkpoints?.[key];
      const day = Number(key.slice(3));
      const savedDay = performance?.days?.find((row) => row.day === day);
      const date = `${month}-${key.slice(3)}`;
      const quality = item?.cutoffDayCompleteness;
      let reason = "可比較";
      if (date < SMART_FORECAST_ACCRUAL_CANDIDATE.activationDate) reason = "新模式當時尚未開始觀察";
      else if (!item) reason = "沒有保存觀察紀錄";
      else if (item.cutoffDate !== date) reason = "觀察日期不一致";
      else if (quality?.scopeReady !== true || !Number.isFinite(quality?.expectedCount) || quality.expectedCount <= 0) reason = "當時門市範圍無法確認";
      else if (!Number.isFinite(quality?.duplicateCount) || quality.duplicateCount !== 0) reason = "當時回報資料重複或無法確認";
      else if (!Number.isFinite(quality?.missingCount) || quality.missingCount < 0) reason = "當時回報狀態無法確認";
      else if (!item.accrualResidualShadow) reason = "沒有保存新模式結果";
      else if (item.accrualResidualShadow.candidateId !== SMART_FORECAST_ACCRUAL_CANDIDATE.candidateId) reason = "新模式版本不一致";
      else if (item.accrualResidualShadow.eligible !== true || !Number.isFinite(item.accrualResidualShadow.standard)) reason = describeCandidateCheckpointIssue(item.accrualResidualShadow.reason);
      else if (!savedDay?.candidateValid) reason = "當時推估或月底業績無法比較";
      const warning = reason === "可比較" && quality.missingCount > 0 ? `當時 ${quality.missingCount} 家尚未回報` : "";
      return { day, complete: reason === "可比較", reason, warning };
    });
    const complete = details.every((row) => row.complete);
    const completed = details.filter((row) => row.complete).length;
    return { yearMonth: month, complete, details, historicalDetail: explainHistoricalScorecard(accuracy), reason: complete ? "六個觀察日均可比較" : `可比較 ${completed}/6 日` };
  }).filter(Boolean);
  return { available: true, months: rows, completeCount: rows.filter((row) => row.complete).length };
};

export const buildSmartForecastControlCenterSnapshot = ({
  accuracy = null,
  brandId = "",
  currentDate = "",
} = {}) => {
  const normalizedBrandId = normalizeBrandId(brandId);
  const today = normalizeProjectionDateKey(currentDate) || getTaipeiProjectionDateKey();
  const currentYearMonth = normalizeYearMonth(today.slice(0, 7));
  const history = buildProjectionHistoricalAccuracyComparison({
    brandId: normalizedBrandId,
    latestMonthCount: 24,
  });
  const candidate = SMART_FORECAST_ACCRUAL_CANDIDATE;
  const candidateEligible = candidate.eligibleBrands.includes(normalizedBrandId);
  const formalSmartExpected = PROJECTION_V2_BRANDS.includes(normalizedBrandId);
  const formalMode = {
    key: formalSmartExpected ? "smart_calibrated" : "standard",
    label: formalSmartExpected ? "智慧校正設定" : "標準模式",
    detail: formalSmartExpected
      ? "此品牌設定使用智慧校正；實際是否套用取決於模型與資料狀態，模型未就緒時會依目前進度推估。新的權責模式仍在背景觀察。"
      : "目前維持標準推估；尚未加入新的權責背景觀察。",
  };

  const accuracySnapshot = buildProjectionAccuracyObservabilitySnapshot({
    accuracy,
    brandId: normalizedBrandId,
    yearMonth: currentYearMonth,
    currentYearMonth,
  });
  const rawCheckpoints = (
    accuracy
    && typeof accuracy === "object"
    && normalizeBrandId(accuracy?.brandId) === normalizedBrandId
    && normalizeYearMonth(accuracy?.yearMonth) === currentYearMonth
    && accuracy?.checkpoints
    && typeof accuracy.checkpoints === "object"
  ) ? accuracy.checkpoints : {};

  const timeline = SMART_FORECAST_CHECKPOINT_DAYS.map((day) => {
    const checkpointKey = `day${String(day).padStart(2, "0")}`;
    const date = `${currentYearMonth}-${String(day).padStart(2, "0")}`;
    const checkpoint = rawCheckpoints?.[checkpointKey] || null;
    const shadow = checkpoint?.accrualResidualShadow || null;
    const afterActivation = Boolean(date && date >= candidate.activationDate);
    const matchesCandidate = String(shadow?.candidateId || "") === candidate.candidateId;
    const completed = candidateEligible
      && afterActivation
      && matchesCandidate
      && shadow?.eligible === true
      && typeof shadow?.standard === "number"
      && Number.isFinite(shadow.standard);
    const hasIssue = candidateEligible
      && afterActivation
      && matchesCandidate
      && shadow?.eligible === false;

    let status = "upcoming";
    let statusLabel = "待觀察";
    let detail = "系統會在這個時間點自然保存背景驗證，不需要手動操作。";

    if (!candidateEligible) {
      status = "not_applicable";
      statusLabel = "目前不適用";
      detail = "目前品牌尚未加入新的權責背景觀察。";
    } else if (!afterActivation) {
      status = "not_applicable";
      statusLabel = "尚未開始";
      detail = "新的權責模式當時尚未開始背景觀察，不會回頭補寫成自然驗證。";
    } else if (completed) {
      status = "complete";
      statusLabel = "已完成";
      detail = "當次自然資料已成功留下背景驗證結果。";
    } else if (hasIssue) {
      status = "attention";
      statusLabel = "需要確認";
      detail = describeCandidateCheckpointIssue(shadow?.reason);
    } else if (date < today) {
      status = "attention";
      statusLabel = "尚未完成";
      detail = "這個自然驗證時間點已經過了，但目前沒有完整的背景驗證結果，建議確認資料狀態。";
    } else if (date === today) {
      status = "today";
      statusLabel = "今天等待";
      detail = "今天是自然驗證時間點；系統會在背景保存，不需要另外按按鈕。";
    }

    return {
      checkpointKey,
      day,
      date,
      completed,
      status,
      statusLabel,
      detail,
    };
  });

  const candidateTimeline = timeline.filter((row) => (
    row.date >= candidate.activationDate
    && candidateEligible
  ));
  const completedRows = candidateTimeline.filter((row) => row.completed);
  const attentionRows = candidateTimeline.filter((row) => row.status === "attention");
  const pendingRows = candidateTimeline.filter((row) => !row.completed && row.date >= today);
  const nextRow = pendingRows[0] || null;

  const scoredCount = Math.max(
    0,
    Number(accuracy?.scorecard?.overall?.accrual?.accrualResidualShadow?.count || 0)
  );

  let stage = "standard_only";
  let stageLabel = "維持目前正式模式";
  let stageDetail = "目前品牌尚未加入新的權責背景觀察。";
  let stageTone = "stone";

  if (candidateEligible) {
    if (today < candidate.activationDate) {
      stage = "waiting_activation";
      stageLabel = "準備完成・等待自然驗證";
      stageDetail = `權責新模式已完成歷史測試，將從 ${candidate.activationDate.slice(5).replace("-", "/")} 起開始真實營運觀察。`;
      stageTone = "amber";
    } else if (attentionRows.length > 0) {
      stage = "attention";
      stageLabel = "有驗證時間點需要確認";
      stageDetail = "系統發現已到期的自然驗證尚未完整留下結果，建議先確認資料，再繼續累積。";
      stageTone = "rose";
    } else if (scoredCount > 0) {
      stage = "month_scored";
      stageLabel = "本月自然驗證已完成";
      stageDetail = "本月已有月底實際結果可比較；仍須累積完整月份並經人工評估。";
      stageTone = "emerald";
    } else if (candidateTimeline.length > 0 && completedRows.length >= candidateTimeline.length) {
      stage = "awaiting_month_end";
      stageLabel = "本月觀察時間點已完成";
      stageDetail = "本月自然觀察已收齊，正在等待月底正式結果完成比較。";
      stageTone = "emerald";
    } else if (completedRows.length > 0) {
      stage = "live_observation";
      stageLabel = "真實營運觀察中";
      stageDetail = `已完成 ${completedRows.length}/${candidateTimeline.length} 個本月自然驗證時間點，正式推估仍維持不變。`;
      stageTone = "amber";
    } else {
      stage = "waiting_first_checkpoint";
      stageLabel = "等待第一筆自然驗證";
      stageDetail = nextRow
        ? `下一個自然驗證是 ${nextRow.date.slice(5).replace("-", "/")}；系統會自行保存，不需要當天手動操作。`
        : "目前正在等待下一個自然驗證時間點。";
      stageTone = "amber";
    }
  }

  return {
    schemaVersion: SMART_FORECAST_CONTROL_CENTER_SCHEMA_VERSION,
    brandId: normalizedBrandId,
    currentDate: today,
    currentYearMonth,
    formalMode,
    candidate: {
      candidateId: candidate.candidateId,
      eligible: candidateEligible,
      activationDate: candidate.activationDate,
      metric: candidate.metric,
      historicalMonthCount: history.availableMonths.length,
      historicalMonths: history.availableMonths,
      completedCheckpointCount: completedRows.length,
      expectedCheckpointCount: candidateTimeline.length,
      scoredCheckpointCount: scoredCount,
    },
    stage,
    stageLabel,
    stageDetail,
    stageTone,
    nextCheckpoint: nextRow,
    attentionCount: attentionRows.length,
    timeline,
    capabilities: {
      historyReview: history.available === true,
      refreshStatus: true,
      manualModeSwitch: {
        enabled: false,
        label: "切換推估模式",
        reason: candidateEligible
          ? "建議累積至少 3 個完整自然觀察月，再比較準確度並由人員評估；切換功能目前尚未開放。"
          : "目前品牌尚未進入智慧模式切換評估。",
      },
      automaticSmartForecast: {
        enabled: false,
        label: "啟用自動智慧推估",
        reason: "建議累積至少 6 個完整自然觀察月，並完成準確度及安全評估；自動切換目前尚未開放。",
      },
    },
    learningSteps: [
      {
        key: "history",
        label: "歷史資料準備",
        status: history.availableMonths.length >= candidate.independentMonthCountPerBrand ? "complete" : "current",
      },
      {
        key: "comparison",
        label: "歷史準確度比較",
        status: history.available === true ? "complete" : "current",
      },
      {
        key: "candidate",
        label: "新的權責模式測試",
        status: candidateEligible ? "complete" : "locked",
      },
      {
        key: "live",
        label: "真實營運觀察",
        status: candidateEligible
          ? (stage === "month_scored" ? "complete" : "current")
          : "locked",
      },
      {
        key: "switch",
        label: "正式模式評估",
        status: "locked",
      },
      {
        key: "automatic",
        label: "自動智慧推估",
        status: "locked",
      },
    ],
    accuracyStatus: accuracySnapshot.status,
  };
};

export const getProjectionObservabilityTone = (status = "") => {
  if (status === "healthy") return "emerald";
  if (status === "error") return "rose";
  return "amber";
};
