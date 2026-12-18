# STE Test Report

**Engine:** Salamot Tajweed Engine 0.1.0
**Runner:** Node + dependency-free minimal DOM harness
**Reproduce:**

```bash
node Salamot-Tajweed-Engine/tests/run-all.js
```

## Result

| Suite | Tests | Passed | Failed |
| --- | ---: | ---: | ---: |
| Core + modules | 113 | 113 | 0 |
| Test page | 21 | 21 | 0 |
| **Total** | **134** | **134** | **0** |

Machine-readable output: `docs/test-results.json`, regenerated on every run.

## Local recitation engine coverage

The core suite checks that:

1. the engine reports project-local execution, no external network access, and no model until
   a project-owned one is attached;
2. a synthetic audio buffer produces versioned MFCC and audio-quality features;
3. invalid audio, non-finite values and unsupported sample rates are rejected;
4. remote, third-party and network-enabled model manifests are refused;
5. only supported, time-localized, above-threshold proposals become review candidates;
6. candidates remain `uncertain` and never become verdicts from confidence alone;
7. model calibration is snapshotted so later mutation cannot lower a threshold;
8. a validated threshold cannot be declared without reviewer, dataset, false-alarm and sample
   count information;
9. model inference receives features and returns no raw PCM or feature matrix in its report.

The separate one-ayah model tests use synthetic MFCC patterns only. They verify target
and Hafs-reading restriction, MFCC shape limits, supervised template fitting, independent
speaker splits, multi-rule negative calibration, experimental thresholds, refusal when
classes cannot be separated, invalidation after model reset, and whole-ayah candidate
output. These tests validate algorithm plumbing—not Arabic speech recognition or tajweed
accuracy.

UI tests verify that the page and server policy restrict runtime scripts/network to the
project origin and that the status panel says plainly the one-ayah prototype is untrained.

## Core safety coverage

Tests also protect the evidence gate, session lifecycle, rule resolution, demo-data
quarantine, nullable score, report schema, feedback wording, audio lease behavior, Quran
metadata and data integrity. The gate refuses unvalidated and unsupported issue claims; a
synthetic validated rule proves the gate is not a blanket refusal.

## What the passing tests do not prove

- **No real recitation was evaluated.** Tests use synthetic sine-wave PCM only for checking
  feature extraction; there is no Arabic voice recognition or tajweed accuracy test.
- **No trained local model exists.** Candidate-selection tests feed controlled synthetic
  proposals to the selector.
- **No real recording path is connected.** The microphone module remains a lease and level
  meter; no audio file is saved.
- **No Android device/performance test has been run.** The DOM suite is a minimal shim, not a
  real browser or WebView.
- **No Quran text or phoneme alignment is bundled.** Metadata checks do not validate
  scripture.
- **No 80–90% accuracy claim is supported.** Per-rule precision/recall and false-alarm rates
  require a consented, teacher-labelled, held-out corpus and a real model.

## Quality note

The local feature extractor is an acoustic preprocessor, not itself an error detector. Passing
its tests only proves the output is finite and shaped correctly. A model must be trained and
independently evaluated before candidates are shown to learners.
