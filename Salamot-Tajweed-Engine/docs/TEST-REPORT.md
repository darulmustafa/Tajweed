# STE Phase 1 — Test Report

**Engine:** Salamot Tajweed Engine 0.1.0 (build `phase-1`)
**Date:** 2026-12-14
**Runner:** Node `v22.22.3` (core suite) + a minimal-DOM harness (UI suite)
**Reproduce:**

```bash
node Salamot-Tajweed-Engine/tests/run-all.js
```

---

## 1. Result

| Suite | Tests | Passed | Failed |
| --- | --- | --- | --- |
| Core + modules (`tests/ste-core.test.js`) | 102 | **102** | 0 |
| Test page, minimal DOM (`tests/ui-smoke.test.js`) | 20 | **20** | 0 |
| **Total** | **122** | **122** | **0** |

Machine-readable output: `docs/test-results.json` (regenerated on every run).

## 2. Coverage of the brief's required core tests (section 14)

Every test the brief names is present:

| Required test | Covered by |
| --- | --- |
| Engine Initialization | 7 tests in *Engine initialisation* |
| Module Registration | 7 tests in *Module registration* |
| Duplicate Module Handling | `duplicate module registration is refused…` |
| Event Subscription | `on() returns an unsubscribe function…` |
| Event Unsubscription | same + `off() detaches a named handler` |
| Session Creation | 7 tests in *Sessions* |
| Invalid Surah Handling | `surah 0, 115 and a non-integer are rejected` |
| Invalid Ayah Handling | `an ayah beyond the surah length is rejected` |
| Observation Validation | 11 tests in *Observation validation* |
| Invalid Confidence Handling | out-of-range and non-numeric cases |
| Session Completion | 8 tests in *Reports* |
| Report Generation | same |
| Session Reset | 4 tests in *Session reset* |
| Error Handling | 4 tests in *Error handling* |

### Expected results from the brief, and their status

| Expected | Status | Evidence |
| --- | --- | --- |
| Engine loads successfully | PASS | `create() returns an engine with the expected identity` |
| Module can be registered | PASS | `all seven STE modules register successfully` |
| Session can be created | PASS | *Sessions* group |
| Observation can be added | PASS | `a minimal valid observation is accepted and normalised` |
| Invalid input rejected | PASS | 11 validation tests, all asserting the throw |
| Report can be generated | PASS | `finishSession() produces a schema v1 report with score null` |
| `score` is `null` when unavailable | PASS | asserted in reports, feedback and evaluation tests |
| Demo observations never shown as real AI results | PASS | 3 tests in *Demo data quarantine* + UI test |

## 3. Tests that exist specifically to protect the honesty guarantees

These are the tests whose failure would mean STE has become misleading:

1. `NO rule claims "validated" in Phase 1` — a future contributor cannot silently mark a
   rule verified.
2. `every rule declares why it is not yet validated` — no unexplained `unverified`.
3. `high AI confidence alone can NEVER produce a possible_issue`.
4. `two independent sources still fail: the rule itself is unvalidated`.
5. `a not_supported rule is refused even with every other condition satisfied`.
6. `a "match" on a not_supported rule is downgraded to uncertain` — STE cannot imply a
   pass it did not check.
7. `the gate CAN pass when a rule is validated` — proves the gate is a gate, not a
   blanket refusal, so it will not silently block Phase 10 results.
8. `demo observations are flagged and cannot become possible_issue`.
9. `a demo-only report is marked as demo and excluded from assessed totals`.
10. `the report carries a teacher disclaimer and known limitations`.
11. `feedback never calls an uncertain result a mistake`.
12. `the Quran Lab research record marks untested items as not_tested, not as passes`.
13. `quran-reference refuses to hand out Quran text`.
14. `no rule claims expert review that did not happen`.
15. `a bogus schema from the evaluation module is discarded` — a module cannot inject a
    score.
16. `no mojibake: no rule text contains replacement characters` — guards the Bengali and
    Arabic strings.

## 4. Defects found and fixed during this phase

The suite was run before the code was considered done. It found real problems:

| # | Defect | Severity | Fix |
| --- | --- | --- | --- |
| 1 | **The evidence gate never consulted the registered rule catalog.** `normaliseObservation()` used only `options.ruleResolver`, so with `tajweed-rules` registered every claim was tagged `rule_catalog_unavailable` instead of applying rule-level policy. | **High** — the central guarantee was degraded to a blanket "no catalog" refusal. | Added `engine._resolveRule()` with documented resolution order (explicit resolver → rules module → null). Now `rule_not_validated` / `rule_not_supported` are reported correctly. |
| 2 | `runtime_determined` rules resolved by lower-casing the *rule id* and looking for a calibration key, which could never match a model head name. | Medium — model calibration could never actually affect a rule's status. | Resolution now uses the rule's own `supported_ai_features` against the calibration `blocks` (or a flat map). |
| 3 | `setActiveProvider('typo')` returned `{active: null}` silently. | Medium — a caller could believe a model was wired up. | Now throws `unknown_provider`. |
| 4 | `ayah` was not validated at all when `surah` was invalid, so callers saw only one error at a time. | Low | Both fields are now reported together. |
| 5 | Uncertain feedback text contained the phrase "not being called a **mistake**". | Low but meaningful — it echoed the vocabulary of a verdict. | Reworded to "no verdict is given". |
| 6 | The test page registered modules before its datasets finished loading, logging a spurious `Data files not loaded yet` error on every open. | Low | Boot order fixed: load data → build engine → register. |
| 7 | `engine:ready` fires inside `create()`, so a caller could never subscribe in time — and the original test for it was vacuous. | Low | Added the `onReady` option; test rewritten to assert the payload. |

Defects 1 and 2 were both caught by tests that had been written to describe the *intended*
behaviour; the tests were not weakened to make the code pass.

## 5. What these tests do **not** cover — stated plainly

Automated passing tests can create a false sense of completeness. They do not cover:

- **Real audio.** No test records or transcribes speech. The audio module has never
  captured sound in an automated run.
- **Real browser rendering.** The UI suite uses a hand-written DOM shim, not Chromium. It
  catches script errors, missing ids, load-order bugs and content regressions; it does
  **not** verify layout, CSS, touch behaviour or accessibility on a device.
- **Android WebView / HopWeb.** Never run there. `not_tested`.
- **The Quran Lab SDK.** No SDK code was executed; no model was downloaded; no key exists.
- **Tajweed correctness.** STE contains no detection logic, so there is nothing whose
  tajweed accuracy could be measured. When detection arrives, this report must gain
  precision/recall figures per rule before anything is shown to a learner.
- **Performance.** No timing or memory measurement on a low-end Android device.
- **Localisation quality.** Bengali and English strings are written by the project, not
  reviewed by a native-speaker teacher.

## 6. Manual verification performed

- Served the folder over `python3 -m http.server` and confirmed every asset returns HTTP
  200 (`ste-test.html`, `ste-core.js`, `ste-styles.css`, `ste-test.js`, both JSON datasets,
  a module file).
- Parsed every browser script with `vm.Script` to catch syntax errors that Node's
  CommonJS path would not exercise (the browser files use a UMD wrapper).
- Checked the stylesheet and HTML contain no remote `http(s)` asset references, so the page
  works offline and inside a WebView.

## 7. How to extend the suite

Add a `test('name', fn)` block in `tests/ste-core.test.js`. Use `assert`, `assertEqual`
and `assertThrows(fn, 'error_code')`. The runner writes `docs/test-results.json`
automatically and exits non-zero on any failure, so it can gate a future CI workflow.
