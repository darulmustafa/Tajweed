# Tajweed

## Salamot Tajweed Engine (STE)

This repository contains the **Salamot Tajweed Engine**, a project-owned foundation for
Quran-recitation review. The product direction is explicit: **no third-party recitation
website, hosted inference API, SDK, CDN, or remote model provider**. The intended model and
candidate selector run locally inside this project.

### Current build

The engine now includes:

- the Phase 1 core: sessions, module registry, evidence gate, reporting and demo-data quarantine;
- a custom local audio feature extractor (MFCC, energy, zero-crossing and clip-quality features);
- an experimental DTW template-model implementation scoped to Al-Fatihah 1:2 (code only; no trained voice templates);
- an in-process model contract that refuses remote/network-enabled models;
- a candidate selector that only surfaces calibrated, time-localized segments for teacher review;
- a same-origin-only Content Security Policy and a development server with matching headers.

**The one-reader demo is not a tajweed error detector.** The test console can locally compare
one reader's uploaded/recorded Al-Fatihah 1:2 take with known-correct personal references and
flag acoustic deviation beyond the observed reference variation. That is not proof of a
mistake and does not identify a rule. There are no trained voice templates, no bundled Quran
text/phoneme reference, and no measured accuracy; the rule-specific model remains untrained.
Audio is decoded in the browser and is not sent to a remote service or stored by the app.

- Homepage (site root): [`index.html`](index.html) — Bengali landing page with a direct link to the demo.
- Interactive test console: [`Salamot-Tajweed-Engine/ste-test.html`](Salamot-Tajweed-Engine/ste-test.html)
- Tests: `node Salamot-Tajweed-Engine/tests/run-all.js`
- Engine and data plan: [`Salamot-Tajweed-Engine/docs/LOCAL-ENGINE.md`](Salamot-Tajweed-Engine/docs/LOCAL-ENGINE.md)
- Roadmap: [`Salamot-Tajweed-Engine/docs/DEVELOPMENT-ROADMAP.md`](Salamot-Tajweed-Engine/docs/DEVELOPMENT-ROADMAP.md)

> Automated suggestions must remain review prompts until they pass an expert-validated
evidence gate. They never replace a qualified tajweed teacher or give a religious ruling.
