# Activity Sales V1.0 — Business Requirements Baseline

**Document status:** BUSINESS REQUIREMENTS FINALIZED — Owner-confirmed V1 business baseline.<br>
**Purpose:** The single business-requirements reference for the future Activity Sales V1 technical design review.<br>
**Scope:** Business requirements only. It does not prescribe Firestore schema, Functions, Rules, indexes, login changes, deployment, or a technical solution.<br>
**Release status:** NO-GO. The earlier Step 4I Candidate is **SUSPENDED / ARCHIVED / NOT DEPLOYED** and is not a V1 baseline.
**Owner change (2026-11-26):** Activity creation and direct publication use the existing SaaS effective action permissions; no submission or approval workflow is required. Earlier approval/publish restrictions and five-state requirements are superseded. All other confirmed business rules remain in force.

## 1. Authority and status labels

| Label | Meaning |
|---|---|
| **Owner CONFIRMED** | Explicitly confirmed by the Owner for Activity Sales V1. |
| **OPEN BUSINESS DECISION** | A business rule still genuinely requires Owner definition. It is not inferred from Step 4I, existing SaaS behaviour, or technical convenience. |
| **SOURCE VERIFICATION REQUIRED** | Existing SaaS responsibility or compatibility evidence to confirm against the Owner-designated latest formal Source; this is not an open V1 business rule. |

This document supersedes no Production document and does not make `/Users/joelo/cyj-new` the formal Production Source.

## 2. V1 purpose and non-goals

### Owner CONFIRMED

- V1 is an Activity Sales capability for the existing three-brand DRCYJ SaaS.
- Its operational scope includes Activity Campaign management, Activity Performance, and Activity Monthly Targets.
- Store daily reports record Activity **group quantity only**.
- Activity statistical amount = recognized closing group quantity × the activity's fixed plan selling price.
- Recognition occurs when the company’s existing formal closing/sale is established; full payment is not required.
- Discounts, refunds, cancellations, installment payment, and accrual amount are not considered by Activity statistical amount.
- A refund/cancellation after recognition does not deduct group quantity. Only an original reporting error may be corrected.
- V1 must preserve existing SaaS LoginView/name selection, Application Identity, Trusted Device, brand isolation, and local development workflow.
- V1 must not change existing A/B/C daily reporting, financial Summary, or existing amount-calculation authority.

### Explicit non-goals

- A second accounting or financial-settlement system.
- Discount, refund, cancellation, installment, accrual, special-price recognition, annual historical governance, global backfill, or legacy daily-report reconstruction logic.
- A Demo Login, Identity Bridge, replacement authentication flow, or another UAT platform.
- Reuse or restoration of the suspended Step 4I Candidate as a V1 implementation baseline.
- A separate Activity submission, approval, or rejection workflow.

## 3. Activity campaign / plan

| Topic | Baseline |
|---|---|
| Create / edit | **Owner CONFIRMED (2026-11-26):** Existing SaaS-authorized headquarters personnel with the corresponding effective action permission can create and edit a draft; submission is not a required step. |
| Direct publish / close | **Owner CONFIRMED (2026-11-26):** A user with effective existing SaaS `publish` permission can directly publish a draft without submission or approval, including their own draft. Early termination, extension, and closing remain restricted to the highest administrator. |
| Fixed plan price | **Owner CONFIRMED:** An activity uses a fixed plan selling price for Activity statistical amount. |
| Published targets / applicable stores | **Owner CONFIRMED:** Highest administrator may adjust published targets and applicable stores, subject to the future-only and audit rules below. |
| Required business fields | **Owner CONFIRMED:** activity name, brand, activity content/execution instructions, inclusive start/end dates, one fixed plan selling price, applicable stores, and a group-quantity target for every applicable store. |
| Optional display data | **Owner CONFIRMED:** auxiliary display information may be optional. V1 does not add complex tags, category, or marketing-material management. |
| Operating date | **Owner CONFIRMED:** Asia/Taipei; start and end dates are both included. An unpublished activity cannot receive formal group reporting. Late publication does not backfill prior dates and begins on the next valid business date. Existing SaaS business-date cutover semantics remain SOURCE VERIFICATION REQUIRED. |
| Published price lock | **Owner CONFIRMED:** all applicable stores use one fixed price; after publish it cannot be edited. A different price requires a new activity plan. Recognized groups and historical statistical amount remain unchanged. |

## 4. Roles and operational authority

| Action | Baseline |
|---|---|
| Headquarters create / edit | **Owner CONFIRMED (2026-11-26):** personnel with the relevant existing SaaS action permission may directly create or edit a draft. |
| Direct publish | **Owner CONFIRMED (2026-11-26):** a user with effective existing SaaS `publish` permission may publish directly; no separate reviewer or approval is required. |
| Highest administrator | **Owner CONFIRMED:** exclusively early-terminates, extends, closes, performs recorded exception closure, adjusts published targets/applicable stores, and performs post-close outcome revision for an original reporting error. |
| Store reporting | **Owner CONFIRMED:** store daily reporting supplies Activity group quantity only. |
| Role mapping | **SOURCE VERIFICATION REQUIRED:** the actual latest-SaaS role/module permission mapping for “authorized headquarters personnel” and highest administrator; V1 does not define a new login or role system. |
| Delegation / acting authority | **SOURCE VERIFICATION REQUIRED:** whether existing delegation is applicable to any V1 action; no V1 delegation behaviour is assumed. |

## 5. Activity quantity and recognition

| Topic | Baseline |
|---|---|
| Daily input | **Owner CONFIRMED:** daily reporting supplies Activity group quantity only. Explicit `0` is valid. A missing daily report must not be silently treated as `0`. |
| Reporting applicability | **Owner CONFIRMED:** an unpublished activity cannot be formally reported; no report is required for dates before late publication becomes effective. |
| Amount formula | **Owner CONFIRMED:** Activity statistical amount = recognized closing group quantity × fixed plan selling price. |
| Recognition trigger | **Owner CONFIRMED:** recognize when the company’s existing formal closing is established; do not require full payment. |
| Excluded commercial variables | **Owner CONFIRMED:** discounts, refunds, cancellation, installment payment, and accrual amount do not enter Activity statistical amount. |
| Refund / cancellation after recognition | **Owner CONFIRMED:** do not deduct Activity group quantity. Only an original reporting error is correctable. |
| Multi-activity attribution | **Owner CONFIRMED:** every closing group belongs to exactly one activity. Different transactions using different activity plans may each count their own group quantity. |
| Blank / missing UI state | **SOURCE VERIFICATION REQUIRED:** existing daily-report UI/state semantics for an unfilled Activity quantity field versus a report not submitted. The V1 business result is fixed: explicit zero is valid; missing report is not zero. |
| Formal closing source mapping | **SOURCE VERIFICATION REQUIRED:** the existing formal closing source/event and its reliable mapping to Activity quantity; V1 does not introduce a new closing authority. |

## 6. Store targets, KPI, ranking, and completeness

| Topic | Baseline |
|---|---|
| Per-store group target | **Owner CONFIRMED:** headquarters sets each store’s Activity group-quantity target. |
| Amount target | **Owner CONFIRMED:** the system automatically converts group target to amount target using the fixed plan selling price. |
| Published target adjustment | **Owner CONFIRMED:** highest administrator may adjust a published target; preserve before/after value, editor, time, and reason. Achievement rate recalculates; actual recognized group quantity and Activity statistical amount do not change. |
| Ranking scope | **Owner CONFIRMED:** applicable stores are the ranking unit. Primary ranking is group-target achievement rate; secondary ranking is actual recognized group quantity. Equal values share the same rank; primary ranking presents Top 3. Targets of `0` or not set do not receive achievement-rate rank. Region and brand are aggregate statistics only; V1 adds no manager or individual ranking and does not affect existing cash-performance rankings. |
| Completeness | **Owner CONFIRMED:** Activity reporting completeness is presented. Normal closure requires 100% reporting completeness. |
| Completeness denominator / cutoff / exemption | **SOURCE VERIFICATION REQUIRED:** existing daily-report eligibility, cutoff, leave/store-lifecycle, and exemption authority must be confirmed before defining the operational denominator. V1 does not create a second attendance/eligibility system. |
| Aggregate / personal presentation | **Owner CONFIRMED:** region and brand are aggregate statistics only. V1 does not add manager or individual ranking. |

## 7. Applicable stores and future-effective change

| Topic | Baseline |
|---|---|
| Applicable stores | **Owner CONFIRMED:** an activity has applicable stores. |
| Add/remove after publish | **Owner CONFIRMED:** highest administrator may add or remove applicable stores. |
| Effective timing | **Owner CONFIRMED:** change applies only in the future; historical results must not be deleted. |
| New store target | **Owner CONFIRMED:** adding an applicable store requires setting its group-quantity target. |
| Historical denominator/result preservation | **Owner CONFIRMED:** future adjustment must not delete or redefine historical achievements. |
| Store lifecycle mapping | **SOURCE VERIFICATION REQUIRED:** existing store lifecycle/operational eligibility source and how it affects Activity future participation. |

## 8. Termination, extension, closure, and historical correction

| Topic | Baseline |
|---|---|
| Normal close | **Owner CONFIRMED:** normal closure requires 100% Activity reporting completeness. |
| Exception close | **Owner CONFIRMED:** highest administrator may execute a recorded exception closure. |
| Early termination / extension | **Owner CONFIRMED:** only highest administrator may early-terminate or extend an activity. |
| Post-close correction | **Owner CONFIRMED:** highest administrator may make a recorded post-close outcome revision only for an original reporting error. |
| Historical outcome preservation | **Owner CONFIRMED:** closing, exception, termination, extension, and permitted corrections retain a historical record. |
| Lifecycle | **Owner CONFIRMED (2026-11-26):** the management states are Draft, Published, and Closed; a permitted user can transition directly from Draft to Published. Not started, in progress, and expired remain date determinations rather than parallel approval states. |
| Audit content | **Owner CONFIRMED (2026-11-26):** important changes retain activity identity, operator, time, action type, applicable before/after values, reason, and related version/revision. Direct publication is recorded; submission/approval/rejection audit steps are not required. |
| Post-close revision | **Owner CONFIRMED:** original close record is not overwritten. Highest administrator confirms a new revision for an original reporting error; no arbitrary V1 correction deadline is introduced, while existing SaaS restrictions still apply. Activity quantity reporting errors follow existing daily-report permission and history-correction flow. |

## 9. Three-brand and existing SaaS boundary

### Owner CONFIRMED

- CYJ, Anniu, and Yibo remain isolated brands.
- V1 preserves original A/B/C daily reports, financial Summary, and existing amount calculations.
- V1 preserves existing brand isolation, Application Identity, and Trusted Device protection.

### SOURCE VERIFICATION REQUIRED

- The latest formal CYJ legacy and Anniu/Yibo standard path resolver.
- Actual current module/role permission and server-side authorization boundaries, including rechecking the effective action permission at the Activity API rather than relying only on login-time UI visibility.
- Existing daily-report, target, Summary, audit, PWA update, and old-client compatibility contracts.
- The latest formal SaaS source/release identity before any technical design or modification.

No Activity collection, document key, API, Function, trigger, Rule, index, listener, or schema is defined by this business document.

## 10. Operational acceptance cases

1. A headquarters user with effective `create`/`edit` permissions creates or edits a draft; a user with effective `publish` permission can publish directly without submission/approval, including their own draft. Highest administrator retains closure authority.
2. A store reports Activity group quantity; explicit `0` is accepted; a missing report is not converted to `0`.
3. Established formal closings produce Activity amount as group quantity × fixed plan selling price; full payment is not required.
4. Discounts, refunds, cancellation, installments, and accrual do not change Activity statistical amount; refund/cancellation does not deduct group quantity.
5. Each closing group is attributed to one activity only; separate transactions under separate activity plans may each count.
6. Headquarters sets per-store group targets; system derives amount targets.
7. Highest administrator adjusts a published target with before/after value, actor, time, and reason; achievement rate changes while actual group quantity and Activity amount remain unchanged.
8. Store ranking uses achievement rate first, actual recognized group quantity second; equal values share rank; primary ranking presents Top 3.
9. Adding/removing a store after publication is future-effective; prior outcomes stay present; an added store has a group target.
10. Activity dates are Asia/Taipei inclusive; unpublished and pre-effective late-publication dates do not require Activity reporting.
11. Published price is locked; a different price requires a new activity plan and leaves historical results unchanged.
12. Normal close requires 100% reporting completeness; highest administrator may record an exception close and a separately preserved post-close revision for an original reporting error.
13. CYJ, Anniu, and Yibo never mix data or authority; A/B/C, financial Summary, existing amount calculations, and cash-performance ranking remain unaffected.

## 11. V1-01 Source Fit reconciliation

| V1-01 finding | V1 baseline status |
|---|---|
| No Activity Sales runtime in `cyj-new` | Confirmed business rules do not change this: all Activity lifecycle/read/write capabilities are new work after the formal Source Gate closes. |
| Existing daily browser writers cannot safely absorb Activity data | Confirmed business outcome is group-only reporting with explicit zero and no missing-report auto-zero. Writer/API/Rules selection is SOURCE VERIFICATION REQUIRED technical design. |
| Existing targets are annual cash/accrual targets | Confirmed V1 requires per-store group targets and automatic amount-target conversion. Storage/reader design is not defined here. |
| Closing/refund/history rules incomplete | Reconciled: the recognized closing, no-full-payment, no-discount/refund/cancellation/installment/accrual calculation, no post-refund quantity deduction, and original-error-only correction rules are Owner CONFIRMED. |
| Formal source unknown | Remains SOURCE VERIFICATION REQUIRED; no implementation is authorized. |

## 12. Remaining OPEN BUSINESS DECISIONS

**None at the Activity Sales V1 business-baseline level.** The five decisions formerly listed here are Owner CONFIRMED in sections 3, 5, 6, and 8. Future optional features or changed business policy require a new explicit Owner decision; they are not inferred from this baseline.

All writer, path, schema, function, Rules, index, PWA, formal-closing source, permission-mapping, and existing-business-date compatibility questions remain **SOURCE VERIFICATION REQUIRED**, not Owner business decisions.

## 13. Required next step

**Under separate Owner authorization, reconcile the actual existing Identity, Daily Writer, Rules, and Index responsibilities needed by V1; then prepare an implementation-ready contract against the confirmed frontend baseline without reusing old Step 4I Candidate code.**

## Status

`BUSINESS REQUIREMENTS FINALIZED`: Owner-confirmed V1 business rules are reconciled in this document.<br>
`SOURCE GATE`: Backend identity, Login/Identity/Trusted Device, Daily Writer, Rules, Indexes, PWA compatibility, formal closing source, lifecycle compatibility, and all runtime contracts remain unresolved until separately verified.<br>
`Step 4I`: SUSPENDED / ARCHIVED / NOT DEPLOYED.<br>
`Release`: NO-GO.
