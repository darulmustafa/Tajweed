# Salamot Tajweed Engine (STE)

**Version 0.1.0 · Core + in-house local-engine groundwork · Android-first web app**

STE is a project-owned Quran recitation analysis engine. The runtime is designed to work
without a third-party recitation website, hosted speech API, SDK, CDN, or remote model.

> **Honest status:** the test console now has a one-reader local reference-comparison demo for
> Al-Fatihah 1:2. It can report acoustic deviation from known-correct takes by the same reader,
> but cannot identify a tajweed rule or prove an error. The rule-specific project-owned model
> remains untrained; there is no Quran text/phoneme reference or score.

## Current capabilities

| Component | Status |
| --- | --- |
| Core sessions, event bus, evidence gate, reports | Implemented and tested |
| Local audio features | Implemented: MFCC, RMS/dBFS, zero-crossing and clipping/silence summaries from supplied mono PCM |
| In-house model contract | Implemented: only project-origin, in-process, network-disabled models are accepted |
| One-ayah prototype | Experimental DTW template model for Al-Fatihah 1:2; training/calibration code exists, but no real voice templates are bundled |
| Candidate selector | Implemented: checks known rules, per-rule calibration threshold and a valid audio time range; candidates remain `uncertain` review prompts |
| Same-origin network policy | Implemented for the test page and development server (`connect-src 'self'`) |
| One-reader audio demo | Upload or record multiple same-reader reference takes plus a test take; only acoustic deviation is reported |
| Microphone | Exclusive lease + level meter; the demo uses the leased stream for an explicit, temporary recording |
| Quran reference | Metadata only: 114 surahs and 6236 ayah counts; no scripture text |
| Tajweed catalog | 24 provisional rules; none has expert-validated status |
| Rule-specific Tajweed evaluation, phoneme alignment, scoring | Not implemented |

The current page is a laboratory, not the end-user Quran app. It says so in the UI and uses
DEMO data for all sample observations.

## Run locally

No install, build step, package manager or external runtime service is needed. Use Node 18+
for the development server:

```bash
node Salamot-Tajweed-Engine/dev-server.js 8100
```

Open `http://localhost:8100/` for the Bengali homepage, then choose **এক-পাঠক ডেমো খুলুন**
to open the interactive console. The console is also available directly at
`http://localhost:8100/Salamot-Tajweed-Engine/ste-test.html`. The server binds to `0.0.0.0`,
serves JSON with the correct MIME type, and blocks cross-origin connections with a Content
Security Policy. It is a static, read-only development server.

Run automated tests:

```bash
node Salamot-Tajweed-Engine/tests/run-all.js
```

## Local model contract

`modules/local-recitation-engine.js` exposes an in-process API for a model authored and
shipped by this project. A model must declare:

```js
{
  manifest: {
    schemaVersion: 'ste-local-model/v1',
    modelId: 'project-model-name',
    version: '…',
    origin: 'project',
    execution: 'in_process',
    networkAccess: false
  },
  calibration: { rules: { /* per-rule thresholds and measured status */ } },
  infer(input) { /* consumes local audio features; returns candidate regions */ }
}
```

Remote models, remote endpoints and network-enabled manifests are refused. The local
selector requires an explicit per-rule threshold before displaying a candidate; candidates
are labelled for teacher review and remain uncertain. A threshold marked `validated` also
requires a named reviewer, evaluation dataset, false-alarm rate and sample count. The STE
core applies its own evidence gate after that and cannot be bypassed by the UI.

No rule-specific trained model is bundled yet. The one-reader comparison needs at least two
takes the reader considers correct to estimate their own acoustic variation; that comparison
is only a deviation prompt. Rule-specific error detection still needs consented,
teacher-reviewed examples labelled correct and with the exact error, plus independent
calibration/evaluation data. The current demo does not claim a mistake from acoustic
similarity alone.

## Repository layout

```
Salamot-Tajweed-Engine/
├── ste-core.js                         ← sessions, evidence policy and report schema
├── ste-test.html / ste-test.js         ← no-index test console
├── ste-styles.css                      ← offline styles, no remote assets
├── modules/
│   ├── local-recitation-engine.js      ← PCM features, local model contract, selector
│   ├── one-ayah-template-model.js      ← untrained DTW prototype for Al-Fatihah 1:2
│   ├── audio-engine.js                 ← exclusive mic lease + level meter
│   ├── quran-reference.js              ← Kufi ayah metadata; refuses missing scripture
│   ├── tajweed-rules.js                ← provisional rule catalog
│   ├── timing-engine.js                ← duration arithmetic only
│   ├── evaluation-engine.js            ← evidence enrichment; score stays null
│   └── feedback-engine.js              ← respectful bn/en feedback
├── data/
│   ├── quran-reference.json            ← metadata only; no Quran text
│   └── tajweed-rules.json              ← 24 rules, none validated
├── tests/                              ← dependency-free Node + DOM-shim tests
└── docs/
    ├── LOCAL-ENGINE.md                 ← in-house, offline architecture and data gates
    ├── ARCHITECTURE.md
    ├── DEVELOPMENT-ROADMAP.md
    ├── MODULE-INTERFACES.md
    ├── REPOSITORY-AUDIT.md
    └── TEST-REPORT.md
```

## Evidence and safety

- A confidence number alone can never produce `possible_issue`.
- The core requires independent evidence, a valid rule, a concrete audio range and expert
  validation. Unsupported or unvalidated results are downgraded to `uncertain` with reasons.
- Candidate output is a review prompt, not a declared mistake or religious ruling.
- Microphone recording is explicit and temporary: the demo keeps its recording in page memory only; it does not send audio to a server or persist it to disk.
- No accuracy percentage is stated until held-out, teacher-labelled evaluation is performed.

See [`docs/LOCAL-ENGINE.md`](docs/LOCAL-ENGINE.md) before adding a model or audio dataset.
