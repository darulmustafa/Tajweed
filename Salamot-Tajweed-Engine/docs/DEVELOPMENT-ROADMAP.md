# STE Development Roadmap

Every phase has an explicit exit gate. The project is committed to a **project-owned local
engine**: no third-party recitation website, SDK, hosted inference API or remote model
provider will be used at runtime.

---

## Phase 1 — Core architecture and safety ✅

**Delivered:** session lifecycle, module registry, event bus, evidence policy, report schema,
provisional rule catalog, test console and test suite.

**Exit gate:** core tests pass; no unreviewed rule is marked validated; score remains `null`.

---

## Phase 2 — Quran reference data 🔒

**Goal:** provide a local, licensed, versioned reference for the selected riwayah.

**Work:** choose the source/licence with the repository owner; add Uthmani text, word
segmentation, ayah boundaries and provenance; spot-check the data against an independent
mushaf; keep the dataset bundled with the application or served by the project itself.

**Exit gate:** provenance and licence are complete; all 114 surahs and 6236 Kufi ayahs are
verified; word segmentation and text checks pass. No transcription from memory or runtime
fetch from an outside website.

---

## Phase 3 — Tajweed rule specification and expert review 🔒

**Goal:** turn the provisional 24-rule catalog into clear, machine-checkable definitions.

**Work:** specify exact triggers, acceptable recitation variants, waqf/wasl boundaries,
expected phoneme/timing evidence and failure modes. A qualified tajweed teacher must review
each rule intended for automatic feedback. Mark rules `not_supported` where audio cannot
reliably establish them.

**Exit gate:** each rule is either explicitly unsupported or has a signed-off definition and
local reference examples.

---

## Phase 4 — Audio capture and local preprocessing 🟡

**Delivered in the one-reader demo:** local audio-file decoding, temporary MediaRecorder
capture through the exclusive microphone lease, PCM-to-MFCC extraction, and same-reader
reference comparison for Al-Fatihah 1:2. Audio remains in page memory; clear/stop controls
release the lease. This detects only acoustic deviation from the selected reference takes.

**Remaining:** test microphone permissions/codecs in real browsers and Android WebViews;
measure latency/memory; improve quality checks; connect any future labeled rule model to the
capture flow. The current comparator is not rule-aware.

**Exit gate:** known PCM inputs yield deterministic feature frames; capture is temporary,
explicit and released on stop/unload; device resource use is documented.

---

## Phase 5 — Consent-based, expert-labelled recitation corpus 🔒

**Goal:** collect data that can teach and test the project's own model. The personal demo
is intentionally single-reader and does not generalize to other reciters.

**Work:** obtain diverse correct and targeted-incorrect samples from multiple reciters;
record selected riwayah, ayah, rule id, ground-truth label, time range, reviewer, consent and
licence; resolve disagreements; split train/validation/test by reciter, not by clip.

**Exit gate:** every sample has rights/consent and expert labels; held-out reciters and class
balance are documented. Keep voice recordings out of Git unless specifically approved; use
an appropriate controlled storage path.

---

## Phase 6 — Project-owned local model 🔒

**Groundwork delivered:** `one-ayah-template-model.js` contains an experimental DTW template
classifier scoped to Al-Fatihah 1:2. It has no recorded templates and is not trained; it
only emits review candidates after separate speaker-labelled training/calibration examples
are supplied.

**Goal:** train/build the model and run inference inside the app or project-controlled
runtime, with no remote inference service.

**Work:** choose model architecture and training process; build a versioned token/phoneme
vocabulary that joins to the local Quran reference; export model artifacts in a format
supported on target devices; provide per-rule calibration and conservative abstention.
No model should be marked validated just because it runs.

**Exit gate:** reproducible model build; all model files and code have documented ownership
and licence; inference works offline on target devices; measured memory, latency and
battery use.

---

## Phase 7 — Alignment and candidate selection 🟡

**Delivered in groundwork:** local candidate selector validates rule ids, thresholds and
localized audio ranges, then labels candidates as uncertain teacher-review prompts.

**Remaining:** connect model output to local text/phoneme references; align units to words
and milliseconds; test low-confidence, missing-data and accepted-variant cases.

**Exit gate:** every candidate points to a correct ayah/rule/time range or abstains. No
unsupported rule is surfaced as an error.

---

## Phase 8 — Per-rule evaluation and calibration 🔒

**Goal:** measure the system on held-out reciters before learners rely on it.

**Work:** report precision, recall, false-positive rate on correct recitations, false-negative
rate, coverage/abstention and calibration for each rule. Include confidence intervals and
failure examples. Avoid one blended accuracy number that hides weak rules.

**Exit gate:** independent evaluation is reproducible and signed off by a qualified
reviewer. The intended 80–90% target remains a hypothesis until measured.

---

## Phase 9 — Teacher feedback and accessibility

**Goal:** make candidate results understandable, respectful and useful for practice.

**Work:** Bengali review, timestamp playback, side-by-side expected text, user correction
flow and accessible controls. A teacher must approve wording for any rule surfaced.

**Exit gate:** teacher-reviewed Bengali/English feedback and explicit abstention messaging.

---

## Phase 10 — Product integration 🔒

The Quran reader/app is in another repository. Integration requires an owner decision and
must preserve existing reader/player/bookmark/qibla/prayer-time features. The exclusive
microphone lease remains the authority so two modules cannot own the mic at once.

---

## Phase 11 — Controlled expansion

Roll out one riwayah and one validated rule at a time, then expand per-surah after QA. If the
model cannot confidently process an ayah or recording, return “not assessed”—never guess.

---

## Current blockers

1. Licensed Quran text/word/phoneme reference.
2. Named qualified reviewer for the rule definitions.
3. Consent and secure storage plan for labelled voice data.
4. Model-training/evaluation plan and target Android hardware.
5. Decision on where the finished app and larger model artifacts will be hosted. Runtime
   inference must remain project-owned/local; no external provider fallback.
