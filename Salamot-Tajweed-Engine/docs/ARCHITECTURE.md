# STE Architecture — Phase 1

Salamot Tajweed Engine **v0.1.0**, build `phase-1`.

---

## 1. The pipeline the brief specifies, and what actually exists today

The brief's target pipeline:

```
Microphone → Audio Processing → AI Model Adapter → Phoneme Analysis
  → Quran Reference → Tajweed Rules → Timing → Evaluation → Feedback → Report
```

What Phase 1 actually implements, honestly marked:

| Stage | Phase 1 reality | Where |
| --- | --- | --- |
| Microphone | **Lease + level meter only.** No recording, no capture to disk. | `modules/audio-engine.js` |
| Audio processing | **Not implemented.** | — |
| AI model adapter | **Capability probe + provider contract.** No model, no inference. | `modules/ai-adapter.js` |
| Phoneme analysis | **Not implemented.** Explicitly refuses. | — |
| Quran reference | **Metadata only** (114 surahs, 6236 ayahs). No text. | `modules/quran-reference.js` |
| Tajweed rules | **Catalog of 24 rules with honest statuses** (15 unverified, 5 not supported, 4 runtime-determined, 0 validated). No detection. | `modules/tajweed-rules.js` |
| Timing | **Duration arithmetic only.** No madd measurement. | `modules/timing-engine.js` |
| Evaluation | **Rule-context enrichment; score hard-coded to `null`.** | `modules/evaluation-engine.js` |
| Feedback | **Bilingual text generation from evidence + rule catalog.** | `modules/feedback-engine.js` |
| Report | **Complete, schema-versioned, JSON-serialisable.** This part is real. | `ste-core.js` |

The point of Phase 1 is the **chassis**: session lifecycle, module registry, event bus,
evidence policy and report schema. Those are done and tested. The analysis stages are
deliberately empty shells that refuse to pretend.

## 2. Why the evidence gate is the centre of the architecture

The brief's strongest requirement is: *never call something a tajweed mistake on the
strength of an AI confidence number.*

That is not a UI rule; it is a data rule, so it lives in the core and cannot be bypassed
by a module, a provider or the page:

```
raw observation (status: possible_issue)
        │
        ▼
┌──────────────────────────────────────────────────────────┐
│ EVIDENCE GATE  (ste-core.js → evaluateEvidence)          │
│                                                          │
│  1. ≥ 2 independent sources?                             │
│  2. if source = ai_model: confidence ≥ 0.90?             │
│  3. if source = ai_model: concrete audio range + ≥ 60ms? │
│  4. if source = manual: a named verifier?                │
│  5. rule id known to the catalog?                        │
│  6. rule validation_status ∈ {validated}?                │
│  7. rule is not not_supported?                           │
└──────────────────────────────────────────────────────────┘
        │ pass                      │ fail
        ▼                           ▼
  possible_issue            uncertain  (rawStatus + reasons kept)
```

Guarantees that follow:

- **A demo observation can never be an issue.** Rule 0: `demo: true` always downgrades.
- **A high AI confidence alone can never be an issue.** It fails rules 1, 5 and 6.
- **An unverifiable rule can never be an issue**, even with two sources and 0.99
  confidence — because no rule in the catalog is `validated` yet, **every real issue is
  downgraded in Phase 1**. That is the intended state, not a bug.
- **Downgrades are recorded, not hidden.** `rawStatus`, `evidence.reasons`,
  `evidence.flags` and the `observation:downgraded` event preserve what the caller
  claimed.
- **A `match` on a `not_supported` rule is also downgraded.** STE must not imply a pass
  for something it cannot check.

The gate is unit-tested in both directions: it refuses AI-only claims, and it *does*
pass a synthesised validated rule, proving it is a real gate and not a blanket refusal.

## 3. Module system

A module is a plain object:

```js
{
  name: 'tajweed-rules',      // unique, [a-z0-9._-]
  version: '0.1.0',
  phase: 3,                    // which roadmap phase it belongs to
  kind: 'rules',               // reference | rules | capture | ai | analysis | presentation
  validationStatus: 'unverified',
  capabilities: ['rule_catalog', 'rule_resolution'],
  requires: [],                // names of modules that must be registered first
  api: { ... },                // the module's own surface
  validate: function () { return true; }   // optional self-check; string = reject reason
}
```

Lifecycle:

1. `registerModule(def)` validates shape, name, version, uniqueness, then calls
   `validate()`. A returned string (or a throw) rejects registration with
   `module_failed_validation`.
2. `status` becomes `ready`, or `blocked` if a declared `requires` target is missing.
   Blocked modules are visible but not claimed as working.
3. `setModuleError(name, msg)` marks a runtime fault as `error` without crashing the
   engine.

Registration is **not** cosmetic: the presence of `tajweed-rules` changes what the
evidence gate is allowed to conclude (see §5).

## 4. Events

| Event | Fired when | Payload |
| --- | --- | --- |
| `engine:ready` | inside `create()` | engine id, version, policy version |
| `module:registered` | registration succeeds | public module view |
| `module:rejected` | duplicate or failed self-validation | name, code, message |
| `session:started` | `startSession()` | session snapshot |
| `observation:added` | `addObservation()` | normalised observation |
| `observation:downgraded` | gate lowered a status | id, rawStatus, status, reasons |
| `observation:rejected` | input validation failed | field-level errors |
| `session:finished` | `finishSession()` | full report |
| `session:reset` | `resetSession()` | what was discarded |
| `error` | module/listener failure | scope, message |

`on()` returns an unsubscribe function. A throwing listener cannot break the engine; it is
reported on the `error` event instead. Because `engine:ready` fires *inside* `create()`, a
caller cannot subscribe in time — hence the `onReady` option.

## 5. Rule resolution — the subtle part

`normaliseObservation()` needs a rule object to apply rules 5–7 of the gate. Resolution
order:

1. `create({ ruleResolver })` — explicit, used by tests and embedders.
2. The registered `tajweed-rules` module's `resolve()`.
3. `null`.

`null` means "no catalog": the gate appends `rule_catalog_unavailable` and the claim
becomes `uncertain`. This was a real defect caught by the test suite during development —
the first implementation only consulted option (1), so every claim was marked
"catalog unavailable" even with the rules module loaded. It is fixed and covered by tests.

### `runtime_determined` rules

Some rules' verifiability depends on the loaded model build (e.g. ghunnah thresholds, or
gemination, which the current Quran Lab release marks `off`). These carry
`validation_status: "runtime_determined"` in the catalog and are resolved by looking up
the model head named in the rule's own `supported_ai_features` inside the attached
calibration. With no calibration attached they resolve to `unverified` — the safe answer.
STE never hard-codes "gemination works" because a future build may change it.

## 6. Report schema (`ste-report/v1`)

```jsonc
{
  "schemaVersion": "ste-report/v1",
  "reportId": "report-...",
  "engineVersion": "0.1.0",
  "sessionId": "session-...",
  "dataClassification": "empty | demo_only | mixed | real",
  "isDemoData": true,
  "demoNotice": "…",
  "summary": {
    "totalObservations": 3,
    "assessedObservations": 2,      // demo excluded
    "demoObservations": 1,
    "byStatus": { "match": 1, "uncertain": 1, "possible_issue": 0 },
    "byStatusIncludingDemo": { … },
    "bySourceAssessed": { "ai_model": 1, "rule_engine": 1, "manual": 0 },
    "downgradedToUncertain": 1,
    "assessmentStatus": "insufficient_data | provisional",
    "verifiedIssues": 0,
    "ruleBreakdown": { }
  },
  "score": null,                     // ALWAYS null in Phase 1
  "scoreStatus": "not_available",
  "scoreNote": "…",
  "observations": [ … ],
  "demoObservations": [ … ],
  "limitations": [ … ],
  "disclaimer": "…",
  "evidencePolicy": { … },
  "moduleStatus": [ … ]
}
```

Design decisions worth noting:

- **`score: null` is structural, not an omission.** The evaluation module cannot inject a
  score: the core discards any report whose `schemaVersion` changed, and a test asserts a
  malicious module cannot set `score: 100`.
- **Demo data is quarantined twice**: excluded from `byStatus`, and separated into
  `demoObservations`.
- **`assessmentStatus` never says "pass".** An empty session is `insufficient_data`.
- **The policy that produced the report travels with it**, so an old report can always be
  re-interpreted.

## 7. Why the audio module takes a lease

The brief warns that the existing microphone tracker and a new audio engine must not
conflict, and that only one session may control the microphone at a time.

`acquireLease(holder)` returns a promise for an exclusive lease id. A second acquire is
rejected with `code: 'lease_busy'` naming the current holder. `releaseLease(id)` refuses a
mismatched id so one holder cannot steal another's microphone. On `beforeunload` the page
calls `dispose()`, which stops every track — no hot mic is left behind.

Nothing is recorded. `analyze()` returns `{ available: false, reason: … }` on purpose.

## 8. What is intentionally absent

- No phoneme layer, no forced alignment, no madd measurement.
- No scoring, no grading, no "accuracy %".
- No Quran text (only counts and transliterated names).
- No model, no key, no network calls at runtime.
- No service worker, no build step, no npm dependency.

Anything in that list that a user might expect is stated on the test page, in the report
`limitations`, and in the feedback text.
