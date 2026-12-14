# Salamot Tajweed Engine (STE)

**Version 0.1.0 · Phase 1 (core architecture) · Android-first web application**

A modular, evidence-gated Quran recitation and tajweed analysis engine for the
**AL QURAN KAREEM** project.

> **Phase 1 status, stated first:** STE does **not** analyse recitation yet.
> There is no AI model, no phoneme analysis, no audio processing and **no score**.
> What exists is the chassis — session lifecycle, module registry, rule catalog,
> evidence policy, report schema — plus 122 automated tests and a test console that
> proves the parts which refuse to lie.

---

## Critical finding before anything else

The brief describes an existing website (Quran Reader, Audio Player, Bookmark, Qibla,
Prayer Times, Microphone Tracker) and asks us to inspect and preserve it.

**That application is not in this repository.** `darulmustafa/Tajweed` contained exactly
one file before this work began:

```
README.md   (10 bytes: "# Tajweed")
```

No `index.html`, no JavaScript, no CSS, no assets, no dependencies, no GitHub Actions, and
**no GitHub Pages site** (the Pages API returns 404).

The app described in the brief appears to be **`darulmustafa/AlquranEpoint`**, a separate
repository (798 files, QCF4 Hafs fonts, word indexes). Nothing was written to it.

Full analysis: [`docs/REPOSITORY-AUDIT.md`](docs/REPOSITORY-AUDIT.md).

Two consequences you should know up front:

1. There is nothing here to break, so the "do not delete existing features" constraint is
   satisfied trivially — but no integration could be performed either.
2. The requested branch `feature/salamot-tajweed-engine` could not be created; this session
   is bound to `arena/dbd46d9a-tajweed`. Nothing was merged to `main`.

---

## Quick start

STE is plain HTML/CSS/JavaScript. No build, no npm install, no bundler.

```bash
# from the repository root — serves the console at / (no directory listing)
node Salamot-Tajweed-Engine/dev-server.js 8100
# then open: http://localhost:8100/  → redirects to the test console
```

A local server is required because the page fetches its JSON datasets — `file://` will not
work.

`python3 -m http.server` also works, but you must then open the full path
(`/Salamot-Tajweed-Engine/ste-test.html`) and it will show a directory listing at `/`.
`dev-server.js` exists so the root lands on the app, sets correct JSON MIME types
(`fetch().json()` can fail on `text/plain`), disables caching, and refuses `.git/`, dotfiles
and path traversal. It is a development tool: static, read-only, no dependencies.

Run the tests:

```bash
node Salamot-Tajweed-Engine/tests/run-all.js
```

Expected: `ALL SUITES PASSED` (102 core + 20 UI = 122).

---

## What is real, and what is a shell

| Component | Phase 1 reality |
| --- | --- |
| Module registry, duplicate/dependency handling, module status | **Real** |
| Event bus with unsubscribe, listener fault isolation | **Real** |
| Session lifecycle (start / observe / finish / reset / history) | **Real** |
| **Evidence gate** (the anti-false-accusation policy) | **Real, and central** |
| Report schema `ste-report/v1` with demo quarantine, limitations, disclaimer | **Real** |
| Kufi verse metadata (114 surahs, 6236 ayahs) | **Real** |
| Tajweed rule catalog (24 rules, honest statuses) | **Real as data; no detection** |
| Bilingual (bn/en) feedback wording | **Real, driven by demo evidence** |
| Microphone **lease** + level meter, nothing recorded | **Real** |
| Quran text / word segmentation / phonemes | **Not implemented** — refuses with a reason |
| Audio processing, madd measurement | **Not implemented** — refuses with a reason |
| AI model integration | **None** — capability probe only |
| Scoring | **Does not exist** — `score: null`, always |

---

## The one design decision everything else follows from

The brief's hardest requirement is: *never declare a tajweed mistake on the strength of an
AI confidence number.* STE enforces that in the core, not the UI:

```
possible_issue claim
  → needs ≥ 2 independent sources
  → needs AI confidence ≥ 0.90 AND a concrete audio range (≥ 60 ms)
  → needs a known rule id
  → needs that rule to be expert-VALIDATED
  → demo data can never qualify
  → anything that fails becomes `uncertain`, with the reason recorded
```

Because **no rule is validated yet**, every real issue claim is downgraded in Phase 1. That
is correct behaviour, not a missing feature. The gate is tested in both directions: it
refuses AI-only claims, and it *does* pass a synthesised validated rule — proving it is a
gate and not a blanket "no".

The catalog's `runtime_determined` status handles model uncertainty properly: whether
ghunnah or qalqalah can be checked depends on the loaded model build, so STE reads that
status from the model's own calibration at runtime instead of hard-coding it.

---

## Layout

```
Salamot-Tajweed-Engine/
├── ste-test.html            ← standalone test console (noindex, DEMO banner)
├── ste-test.js              ← console controller
├── ste-styles.css           ← self-contained, offline, no remote assets
├── ste-core.js              ← engine: registry, events, sessions, evidence gate, reports
├── modules/
│   ├── audio-engine.js      ← exclusive microphone lease + level meter
│   ├── ai-adapter.js        ← provider contract + 12-point research record
│   ├── quran-reference.js   ← metadata only; refuses to return scripture
│   ├── tajweed-rules.js     ← rule catalog, resolution, runtime status
│   ├── timing-engine.js     ← duration arithmetic only
│   ├── evaluation-engine.js ← rule context; score hard-coded to null
│   └── feedback-engine.js   ← respectful bn/en feedback
├── data/
│   ├── quran-reference.json ← 114 surahs, 6236 ayahs, NO Quran text
│   └── tajweed-rules.json   ← 24 rules, none "validated"
├── tests/
│   ├── run-all.js           ← runs both suites
│   ├── ste-core.test.js     ← 102 tests
│   ├── ui-smoke.test.js     ← 20 tests driving the page in a minimal DOM
│   └── run-tests.js
└── docs/
    ├── ARCHITECTURE.md
    ├── AI-MODEL-RESEARCH.md
    ├── REPOSITORY-AUDIT.md
    ├── MODULE-INTERFACES.md
    ├── DEVELOPMENT-ROADMAP.md
    ├── TEST-REPORT.md
    └── test-results.json    ← generated by the test run
```

---

## Data sources and licences

| Data | Source | Licence | Status |
| --- | --- | --- | --- |
| Surah numbers, names, Kufi verse counts | Standard Kufi count (bibliographic metadata, no scripture) | Project compilation | Present, self-verified (sums to 6236) |
| Quran text, word segmentation, phonemes | **Not bundled** | — | **Must come from a licensed source in Phase 2** |
| Tajweed rule taxonomy and wording | Classical public-domain knowledge, paraphrased for this project | Project compilation | Provisional, **not expert-reviewed** |
| AI model | Quran Lab TajweedFormer V4 — **researched only, not integrated** | NPL-1.3 | See `docs/AI-MODEL-RESEARCH.md` |

No Quran text is reproduced anywhere in this repository. Every string in
`data/quran-reference.json` is a number or a transliterated surah name.

---

## Known limitations

1. **No analysis.** STE cannot tell you whether a recitation is correct, because nothing
   listens to it.
2. **No score**, and no plan to invent one before Phase 10.
3. **No Quran text.** `lookupText()` returns `null` with a reason instead of guessing.
4. **No AI model.** Everything AI-related is a contract and a research record.
5. **Android WebView / HopWeb untested.** Never run there.
6. **Bengali wording not reviewed** by a teacher or native-speaker specialist.
7. **The rule catalog is not a fiqh reference.** It is a software taxonomy awaiting expert
   review.
8. **UI tested in a DOM shim**, not a real browser engine.

---

## Safety and conduct

- Automatic tajweed feedback can be wrong and never replaces a qualified teacher.
- Nothing produced by STE is a religious ruling on any recitation.
- STE records no audio, stores no audio, and sends no audio anywhere.
- No API key, token or secret is committed; none is required to run Phase 1.

---

## Documentation

| Document | What it covers |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Pipeline reality vs. target, evidence gate, module system, events, report schema |
| [`docs/MODULE-INTERFACES.md`](docs/MODULE-INTERFACES.md) | Every module API, rule schema, error codes |
| [`docs/AI-MODEL-RESEARCH.md`](docs/AI-MODEL-RESEARCH.md) | The 12 required checks on Quran Lab's SDK, with `not_tested` kept honest |
| [`docs/REPOSITORY-AUDIT.md`](docs/REPOSITORY-AUDIT.md) | What was in the repo, what was not, what was deliberately skipped |
| [`docs/DEVELOPMENT-ROADMAP.md`](docs/DEVELOPMENT-ROADMAP.md) | Phases 2–12 with exit gates, and the decisions that block them |
| [`docs/TEST-REPORT.md`](docs/TEST-REPORT.md) | 122 tests, the 7 defects they found, and what is *not* covered |

---

**License:** code MIT. Project-authored data MIT. Third-party model and datasets retain
their own licences as noted above.
