# STE Architecture — core + in-house local-engine foundation

Salamot Tajweed Engine **v0.1.0**, build `phase-1` plus project-owned local analysis
scaffolding.

## 1. Pipeline and current implementation

Target flow:

```
Microphone → Audio capture → Local feature extraction → Project-owned local model
  → Local Quran/phoneme reference → Tajweed rules → Candidate selector
  → Core evidence gate → Teacher-facing feedback/report
```

| Stage | Current reality | Location |
| --- | --- | --- |
| Microphone | Exclusive lease + level meter; the one-reader demo uses the leased stream for an explicit temporary test recording. | `modules/audio-engine.js`, `ste-test.js` |
| Audio features | Real in-process MFCC, RMS/dBFS, zero-crossing and quality summary from supplied PCM. | `modules/local-recitation-engine.js` |
| One-reader demo | Local file decode or temporary mic recording; compares Al-Fatihah 1:2 against same-reader reference takes and reports acoustic deviation only. | `ste-test.js`, `modules/one-ayah-template-model.js` |
| Local model | In-process contract plus an untrained DTW rule-template prototype for Al-Fatihah 1:2; no voice templates are attached. | `modules/local-recitation-engine.js`, `modules/one-ayah-template-model.js` |
| Candidate selection | Real validation of rule, calibration threshold and localized audio range; candidate remains uncertain. | `modules/local-recitation-engine.js` |
| Quran reference | Metadata only (114 surahs, 6236 ayahs); no text or phoneme mapping. | `modules/quran-reference.js` |
| Tajweed rules | 24 provisional rules; none expert-validated; no live detection. | `modules/tajweed-rules.js` |
| Timing/evaluation | Duration arithmetic and report enrichment; score always `null`. | `modules/timing-engine.js`, `modules/evaluation-engine.js` |
| Feedback/report | Bilingual feedback and versioned JSON report. | `modules/feedback-engine.js`, `ste-core.js` |

The runtime is intentionally **project-owned and local-only**. There is no provider registry,
remote SDK, inference API, CDN, or URL-based model loader. `ste-test.html` and the
same-origin development server use a Content Security Policy that restricts network
connections and scripts to the project origin.

## 2. Candidate selector and evidence gate

The local model may propose a rule, confidence and audio region. The selector requires:

- a known rule in the local catalog;
- a supported rule status;
- a per-rule threshold from model calibration;
- a confidence at or above that threshold;
- a valid region at least 60 ms long and within the analyzed clip.

A selected item is `review_candidate` with `assessmentStatus: 'uncertain'`. It is not a
confirmed mistake. The core remains the only authority for any `possible_issue` report:

```
raw observation (status: possible_issue)
        │
        ▼
┌──────────────────────────────────────────────────────────┐
│ EVIDENCE GATE (ste-core.js → evaluateEvidence)            │
│  1. ≥ 2 independent sources?                             │
│  2. model confidence meets policy and has a time range?  │
│  3. rule id known and rule expert-validated?             │
│  4. rule is not marked not_supported?                    │
│  5. demo data and missing verifier are refused?          │
└──────────────────────────────────────────────────────────┘
        │ pass                      │ fail
        ▼                           ▼
  possible_issue            uncertain (reasons preserved)
```

The gate is tested both ways: it refuses unsupported/unvalidated claims and can pass a
synthetic expert-validated test rule. A high confidence number alone cannot pass it.

## 3. Local model boundary

`local-recitation-engine.js` has no `fetch`, XHR, WebSocket or provider fallback. A model
must declare `schemaVersion: 'ste-local-model/v1'`, `origin: 'project'`,
`execution: 'in_process'`, `networkAccess: false`, and an `infer()` function. The app's CSP
also restricts `connect-src` to `'self'`.

The model receives extracted features and an ayah target, not an external endpoint. Raw PCM
and feature matrices are not returned in the analysis result. The one-ayah DTW code is
present but has no trained templates, so the page has no model attached and `analyze()`
returns `available: false`. It never simulates detection. When fitted, that prototype can
only nominate a whole-ayah review candidate; it cannot locate an exact word or letter.

A calibration entry marked `validated` must carry a named reviewer, evaluation-dataset id,
false-alarm rate and sample count. A `validated` local threshold alone does not override the
rule catalog's expert-review status or the core evidence gate.

## 4. Modules and lifecycle

A module has a plain-object interface:

```js
{
  name: 'tajweed-rules',
  version: '0.1.0',
  phase: 3,
  kind: 'rules',
  validationStatus: 'unverified',
  capabilities: ['rule_catalog', 'rule_resolution'],
  requires: [],
  api: { /* module methods */ },
  validate: function () { return true; }
}
```

`registerModule()` checks shape, uniqueness, dependencies and module self-validation.
`status` is `ready`, `blocked`, `invalid` or `error`. Events cover module registration,
sessions, observations and errors; a failing listener cannot break the engine.

## 5. Rule resolution and reports

The core resolves rules from an explicit `ruleResolver`, then from the registered
`tajweed-rules` module. A missing catalog or unknown rule causes an `uncertain` result with
a recorded reason. `runtime_determined` statuses may be resolved from project-local
calibration data; no external model status is read.

Reports use `ste-report/v1`, carry the policy and limitations used, quarantine demo data,
and preserve a nullable score. `score` remains `null` until an expert-verified scoring
method exists.

## 6. Deliberately absent

- trained rule-specific model weights and measured rule thresholds;
- automatic microphone-to-rule-model inference (the one-reader comparator currently emits acoustic deviation only);
- licensed Quran text, word segmentation and phoneme map;
- fully implemented makhraj or tajweed detection;
- accuracy/precision/recall claims or a score.

See [`LOCAL-ENGINE.md`](LOCAL-ENGINE.md) for data, privacy, evaluation and model gates.
