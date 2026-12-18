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

**It still does not evaluate a real recitation.** There is no trained project-owned model,
no bundled Quran text/phoneme reference, and no live recording-to-model connection yet.
The microphone panel only meters audio. The feature extractor accepts PCM provided to it,
but acoustic features alone are not a tajweed verdict. No score or accuracy percentage is
claimed.

- Test console: [`Salamot-Tajweed-Engine/ste-test.html`](Salamot-Tajweed-Engine/ste-test.html)
- Tests: `node Salamot-Tajweed-Engine/tests/run-all.js`
- Engine and data plan: [`Salamot-Tajweed-Engine/docs/LOCAL-ENGINE.md`](Salamot-Tajweed-Engine/docs/LOCAL-ENGINE.md)
- Roadmap: [`Salamot-Tajweed-Engine/docs/DEVELOPMENT-ROADMAP.md`](Salamot-Tajweed-Engine/docs/DEVELOPMENT-ROADMAP.md)

> Automated suggestions must remain review prompts until they pass an expert-validated
evidence gate. They never replace a qualified tajweed teacher or give a religious ruling.
