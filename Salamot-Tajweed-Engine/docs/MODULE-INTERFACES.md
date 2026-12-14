# Module Interfaces

Contract for every module in `Salamot-Tajweed-Engine/modules/`.
**Version 0.1.0.** Anything not listed here does not exist.

A module factory has the shape:

```js
createModule(core, deps) → moduleDefinition
```

where `moduleDefinition` is the object accepted by `core.registerModule()`.
`core` is always the live engine instance (so a module can read policy, emit events and
call `registerModule` helpers). `deps` is module-specific and documented per module.

---

## 0. Common rules for every module

1. **Never claim a status the data does not support.** `validationStatus` on the module and
   `validation_status` on each rule must reflect reality.
2. **Never emit an observation with `status: 'possible_issue'`.** Modules propose evidence
   and `rawStatus`; the core's evidence gate decides. A module that asserts a verdict is a
   bug.
3. **Never return a score.** `score` is `null` until Phase 10.
4. **Never fabricate Quran text, phoneme data or model output.** Return
   `{ available: false, reason: '…' }` instead.
5. **Never touch the microphone without a lease** from `audio-engine`.
6. **Pure functions where possible.** Anything that needs the DOM or a device is named
   `start*`, `stop*`, `acquire*` or `dispose` and is explicit.

---

## 1. `audio-engine`

```js
createModule(core) → module
```

| API | Signature | Notes |
| --- | --- | --- |
| `getCapabilities()` | `() → {supported, secureContext, recording, phonemeAnalysis, note}` | `recording` is always `false` in Phase 1. |
| `acquireLease(holder)` | `(string) → Promise<{leaseId, holder, stream}>` | Rejects with `code: 'lease_busy' \| 'unsupported' \| 'permission_denied'`. **Exclusive.** |
| `releaseLease(leaseId?)` | `(string?) → {released, lease?}` | Throws `lease_mismatch` if the id is not the current holder. Idempotent when no lease. |
| `isLeaseActive()` | `() → boolean` | |
| `getLeaseInfo()` | `() → {id, holder, acquiredAt} \| null` | |
| `startLevelMeter(leaseId?)` | `→ {running, alreadyRunning}` | Throws `no_lease`, `lease_mismatch`, `unsupported`. |
| `stopLevelMeter()` | `→ {running:false}` | |
| `getLevel()` | `→ {dbfs, at} \| null` | dBFS from an AnalyserNode. |
| `analyze()` | `→ {available:false, reason}` | **Always refuses** in Phase 1. |
| `wasCaptured()` | `→ boolean` | Whether a mic was ever acquired in this engine instance. |
| `dispose()` | `→ {disposed:true}` | Stops all tracks. Called on `beforeunload`. |

Capabilities: `microphone_lease`, `level_meter`. Requires: none.

---

## 2. `quran-reference`

```js
createModule(core, dataset /* data/quran-reference.json */) → module
```

| API | Signature | Notes |
| --- | --- | --- |
| `hasDataset()` | `→ boolean` | True only with all 114 surahs. |
| `getDatasetInfo()` | `→ {attached, id, version, status, contains, provenance, totals}` | `contains.quran_text === false` in Phase 1. |
| `getSurah(n)` | `(1–114) → {number, name, ayahs} \| null` | |
| `getAyahCount(surah)` | `→ number \| null` | Delegates to the core's Kufi table. |
| `isValidAyah(surah, ayah)` | `→ boolean` | |
| `verifyAgainstCore()` | `→ {ok, problems[], totals}` | Dataset ↔ core drift check. A test asserts `ok`. |
| `lookupText(surah, ayah)` | `→ {available:false, text:null, reason}` | **Refuses.** Phase 2 must replace this with a licensed source. |
| `getWordSegmentation()` | `→ {available:false, …, reason}` | Phase 2. |
| `getPhonemeMapping()` | `→ {available:false, …, reason}` | Phase 6; must join to the model vocabulary. |
| `getTajweedLocations()` | `→ {available:false, …, reason}` | Depends on the two above. |

Capabilities: `surah_metadata`, `ayah_validation`, `dataset_provenance`.

---

## 3. `tajweed-rules`

```js
createModule(core, dataset /* data/tajweed-rules.json */) → module
```

| API | Signature | Notes |
| --- | --- | --- |
| `hasCatalog()` | `→ boolean` | |
| `getDatasetInfo()` | `→ {attached, id, version, status, statusNote, provenance, licence, ruleCount, schemaProblems[], duplicateIds[]}` | `schemaProblems` must be empty or the module fails self-validation. |
| `resolve(ruleId)` | `→ rule \| null` | This is what the core's evidence gate calls. Returns a copy with **effective** `validation_status` plus the original as `declared_validation_status`. |
| `getRule(ruleId)` | `→ rule \| null` | Alias of `resolve`. |
| `getAllRules()` | `→ rule[]` | |
| `listRuleIds()` | `→ string[]` | |
| `getRulesByCategory(cat)` | `(string) → rule[]` | |
| `getCategories()` | `→ string[]` | |
| `getSummary()` | `→ {ruleCount, byValidationStatus, byExpertReviewStatus, byMethod, byCategory, effectiveStatus:{validated[], experimental[], unverified[], not_supported[]}, modelCalibrationAttached}` | |
| `attachModelCalibration(cal)` | `(object\|null) → {attached}` | Accepts `{ blocks: { <head>: { status } } }` or a flat map. Passing `null` detaches. |
| `hasModelCalibration()` | `→ boolean` | |
| `getVerifiableRuleIds()` | `→ string[]` | Only `validated` rules. **Empty in Phase 1, asserted by a test.** |
| `isUnverifiable(ruleId)` | `→ boolean` | |

### Rule schema

Required on every rule (enforced at registration):

```
rule_id, rule_name, arabic_name, category,
description_bn, description_en, applicable_conditions,
reference_examples, expected_pronunciation, validation_method,
supported_ai_features, validation_status, expert_review_status
```

Plus, in this dataset, `why_not_validated` for every non-validated rule.

`validation_status ∈ { validated, experimental, unverified, not_supported, runtime_determined }`.
`validation_method ∈ { timing, phoneme, phoneme_plus_timing, acoustic_attribute, none }`.

Capabilities: `rule_catalog`, `rule_resolution`, `rule_status`.

---

## 4. `ai-adapter`

```js
createModule(core) → module
```

| API | Signature | Notes |
| --- | --- | --- |
| `isModelAvailable()` | `→ boolean` | **`false`** in Phase 1. |
| `getStatus()` | `→ {modelIntegrated:false, providerActive, headline, consequence, evaluation}` | `consequence` explains that AI findings must stay `uncertain`. |
| `getQuranLabEvaluation()` | `→ {providerId, checked[], licenceObligations[], adoptionDecision}` | The 12-point research record, with `not_tested` / `not_measured_by_us` preserved. |
| `registerProvider(p)` | `(object) → {providerId, registered, missing[]}` | Throws if `providerId` or a required method is missing. |
| `listProviders()` | `→ string[]` | |
| `setActiveProvider(id\|null)` | `→ {active}` | **Throws `unknown_provider`** for an unregistered id. |
| `getActiveProvider()` | `→ string \| null` | |
| `attachCalibrationToRules(rulesModule, cal)` | `→ {attached}` | Convenience; throws if the rules module is missing. |
| `analyze()` | `→ {available:false, reason}` | **Always refuses.** |

### Provider contract

Required methods: `getCapabilities()`, `getModelInfo()`.
Optional: `isReady() → boolean` (used by `isModelAvailable()`).

Capabilities: `provider_registry`, `capability_probe`.

---

## 5. `timing-engine`

```js
createModule(core) → module
```

| API | Signature | Notes |
| --- | --- | --- |
| `getCapabilities()` | `→ {durationArithmetic:true, maddMeasurement:false, thresholdSource, tempos[]}` | |
| `getHarakahMs(tempo)` | `('murattal'\|'mujawwad'\|'hadr') → number \| null` | 220 / 330 / 150 ms. Reference values, not measurements. |
| `durationOf(range)` | `({startMs,endMs}) → number \| null` | `null` on inverted/absent range. |
| `describeUtteranceRate(obs, durationMs)` | `→ {available, descriptiveOnly:true, …}` | Explicitly **not** a judgement. |
| `analyzeMadd()` | `→ {available:false, thresholdSource, reason}` | Phase 7. |
| `attachModelCalibration(cal)` | `→ {attached, note}` | Makes thresholds available for future use only. |

Capabilities: `duration_arithmetic`.

---

## 6. `evaluation-engine`

```js
createModule(core, { rules }) → module     // requires: ['tajweed-rules']
```

| API | Signature | Notes |
| --- | --- | --- |
| `computeScore()` | `→ {score:null, scoreStatus:'not_available', reason, whatWouldBeNeeded[]}` | **Never returns a number.** |
| `assembleReport(session, report)` | `→ report` | Called by `finishSession()`. Enriches observations with `rule` context and `summary.ruleBreakdown`. Returns the report unchanged if `schemaVersion` does not match — the core then discards it. |
| `describeObservation(obs)` | `→ {location, ruleName, ruleId, bn, en, certainty}` | Uncertain results avoid the words "mistake" / "error" entirely. |

Capabilities: `report_enrichment`, `rule_context`.

---

## 7. `feedback-engine`

```js
createModule(core, { evaluation }) → module     // requires: ['evaluation-engine']
```

| API | Signature | Notes |
| --- | --- | --- |
| `getDisclaimer()` | `→ {bn, en}` | Teacher disclaimer. |
| `buildFeedback(report)` | `→ feedback object` | |
| `buildFromEngine(engine)` | `→ {available:true, feedback} \| {available:false, reason}` | |
| `analyze()` | `→ {available:false, reason}` | |

Feedback object (`ste-feedback/v1`):

```jsonc
{
  "schemaVersion": "ste-feedback/v1",
  "dataClassification": "demo_only",
  "isDemoData": true,
  "demoWarning": { "bn": "…", "en": "…" },
  "headline": { "bn": "…", "en": "…" },
  "items": [{
    "status": "uncertain",
    "isDemo": true,
    "location": "Surah 1, ayah 2",
    "message": { "bn": "…", "en": "…" },        // never calls uncertain a mistake
    "whyItMatters": { "bn": "…", "en": "…" },
    "expected": "…",
    "howToPractise": null,                       // only for validated rules
    "certaintyLabel": { "key": "uncertain", "bn": "…", "en": "…" }
  }],
  "notAssessed": [ … ],
  "score": null,
  "scoreStatus": "not_available",
  "scoreNote": { "bn": "…", "en": "…" },
  "nextSteps": [ … ],
  "disclaimer": { "bn": "…", "en": "…" }
}
```

Capabilities: `feedback_text`.

---

## 8. Core API (for module authors)

```js
SalamotTajweedEngine.create({ evidencePolicy?, ruleResolver?, now?, idFactory?, onReady? }) → engine
```

Methods: `registerModule`, `getModule`, `getModules`, `getModuleStatus`, `hasModule`,
`setModuleError`, `on`, `off`, `listenerCount`, `startSession`, `getActiveSession`,
`validateObservation`, `addObservation`, `finishSession`, `getLastReport`, `resetSession`,
`listSessions`, `getStatus`, `getVersion`, `getEvidencePolicy`, `getAyahCount`,
`isValidAyah`.

Constants: `OBSERVATION_STATUS`, `OBSERVATION_SOURCE`, `MODULE_STATUS`,
`VALIDATION_STATUS`, `EVENTS`, `DOWNGRADE_REASONS`, `DEFAULT_EVIDENCE_POLICY`,
`QURAN_META`, `KNOWN_LIMITATIONS`.

Error types: `STEValidationError` (bad input, `.code`), `STEStateError` (wrong lifecycle
order, `.code`, subclass of the former).

### Error codes

| Code | Meaning |
| --- | --- |
| `invalid_options`, `unknown_policy_key`, `invalid_policy` | bad `create()` input |
| `invalid_module`, `duplicate_module`, `module_failed_validation`, `module_not_found` | module registry |
| `invalid_event`, `invalid_handler` | event bus |
| `invalid_session`, `session_already_active`, `no_active_session` | session lifecycle |
| `invalid_surah`, `invalid_ayah`, `invalid_ayah_range` | Quran targeting |
| `invalid_observation` | any field-level failure (see `.details.errors[]`) |
| `unknown_provider` (AI adapter), `lease_busy` / `lease_mismatch` / `no_lease` / `unsupported` / `permission_denied` (audio) | module-specific |

### Downgrade reasons

`insufficient_independent_sources`, `ai_confidence_below_threshold`,
`missing_audio_time_range`, `audio_time_range_too_short`, `unknown_rule_id`,
`rule_catalog_unavailable`, `rule_not_validated`, `rule_not_supported`,
`demo_observation`, `manual_observation_without_verifier`.
