# Tajweed

## Salamot Tajweed Engine (STE) — Phase 1

This repository hosts the **Salamot Tajweed Engine**, a modular Quran recitation and
tajweed analysis engine for the AL QURAN KAREEM project.

**Start here:** [`Salamot-Tajweed-Engine/README.md`](Salamot-Tajweed-Engine/README.md)

Phase 1 delivers the core engine, module system, evidence policy, report schema, a test
console and 122 automated tests. It does **not** deliver audio analysis, a Quran text
dataset, an AI model or any scoring — and it says so everywhere it matters.

- Test console: `Salamot-Tajweed-Engine/ste-test.html` (serve over HTTP, e.g.
  `python3 -m http.server 8100`)
- Tests: `node Salamot-Tajweed-Engine/tests/run-all.js`
- Repository audit (read this before planning Phase 2):
  [`docs/REPOSITORY-AUDIT.md`](Salamot-Tajweed-Engine/docs/REPOSITORY-AUDIT.md)

> Automatic tajweed feedback can be wrong and does not replace a qualified teacher.
