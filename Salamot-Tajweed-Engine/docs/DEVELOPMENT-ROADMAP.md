# STE Development Roadmap

Phase 1 is complete. Each later phase has an explicit **exit gate** — the next phase does
not start until it is met, per the brief's rule "প্রতিটি Phase-এর সফলতা যাচাই না করে
পরবর্তী Phase-এ যাবে না".

---

## Phase 1 — Core architecture and testing ✅ DONE

**Delivered:** `ste-core.js` (module registry, event bus, session lifecycle, evidence gate,
report schema), 7 module shells, 2 datasets, test console, 122 automated tests, 6 documents.

**Honest scope:** no audio analysis, no Quran text, no AI model, no scoring.

**Exit gate:** all 122 tests pass; no rule claims `validated`; `score` is always `null`.
✅ Met.

---

## Phase 2 — Quran Reference Engine

**Goal:** the actual reference text and word segmentation, from a licensed source.

**Work:**

1. **Choose the source.** Two options, both requiring the owner's decision:
   - reuse `data/quran/` (`words-0xx.js` + QCF4 Hafs fonts) already present in
     `darulmustafa/AlquranEpoint`, which is already shipping and already attributed; or
   - ingest a published dataset (e.g. Tanzil, Quran.com API exports) after reading its
     licence.
2. **Never transcribe from memory.** Every string must come from the chosen dataset.
3. Implement `lookupText()` and `getWordSegmentation()` for real, replacing the refusal
   stubs.
4. Add word-level indices and ayah positions; verify against the 6236 core table.
5. Record source, edition, licence and version in `data/quran-reference.json`
   `dataset.provenance` and in this document.

**Exit gate:** 114 surahs, 6236 ayahs, spot-checked word counts against an independent
copy; `dataset.contains.quran_text === true`; provenance complete; a test asserts the word
counts match the sum of per-ayah counts.

**Risk:** licence. Do not proceed on a dataset whose terms are unreadable.

---

## Phase 3 — Tajweed Rules Database

**Status:** a 24-rule catalog exists with honest statuses, but it is **not** a detection
engine and **not** expert-reviewed.

**Remaining work:**

1. Complete the taxonomy (currently strongest on noon/meem sakinah, madd, qalqalah,
   lam/ra; thinner on sifat detail).
2. For each rule, define the precise machine-checkable condition — this is the hard part
   and where most rules will be re-classified as `not_supported`.
3. Expert review (can be brought forward from Phase 10 for the highest-value rules).

**Exit gate:** every rule has a documented checkable condition or is explicitly
`not_supported`; at least one rule reaches `validated` with a named reviewer.

---

## Phase 4 — Audio Processing Engine

**Goal:** turn microphone audio into frames the model can consume.

**Work:** capture path (Web Audio, 16 kHz mono), framing, level/VAD, and a
`session.push(samples)`-shaped hand-off. Reuse the lease from Phase 1 — do not open a second
stream.

**Exit gate:** a recorded take produces correctly-sized sample blocks; `dispose()` always
releases the device; measured latency on target Android hardware.

**Blocker to note now:** the Quran Lab SDK runs inference inside its own frame and asks for
the microphone itself. STE must therefore choose *one* of: hand its own captured audio to
the SDK via `model.session()` + `session.push()`, or let the SDK own the microphone and have
STE observe. This decision must be taken before writing capture code, not after.

---

## Phase 5 — Quran-specific AI Model Adapter

**Blocked on:** a web key, a registered https origin, device tests, and measured false-alarm
rates. See `AI-MODEL-RESEARCH.md` §3 for the full prerequisite list.

**Work:** implement one provider behind the existing contract; read `calibration.json` and
pass it to `tajweed-rules.attachModelCalibration()`; never hard-code a threshold.

**Exit gate:** model output flows into observations; calibration drives `runtime_determined`
statuses; STE's own false-alarm rate measured on correct recitation and published.

---

## Phase 6 — Arabic Phoneme Analysis

**Goal:** map model tokens to expected units per ayah. The SDK's `model.reference` already
provides expected units keyed by surah/ayah — join to it instead of inventing a parallel
vocabulary.

**Exit gate:** per-ayah expected sequences for the whole Quran, cross-checked; a unit error
rate measured on a labelled set.

---

## Phase 7 — Timing Analysis

**Goal:** madd and ghunnah duration checks against a calibrated baseline.

**Exit gate:** measured counts for madd tabeei on correct recitation with a low false-alarm
rate. Madd lazim and muttasil stay `unverified` until proven — the model's own docs call
them the weakest classes.

---

## Phase 8 — Tajweed Evaluation Engine

**Goal:** real rule evaluation on top of phases 6–7, replacing `computeScore()`'s refusal.

**Exit gate:** every flagged observation traces to a `validated` rule **and** a measured
false-alarm rate. Until then the core's gate keeps downgrading claims, by design.

---

## Phase 9 — Teacher Feedback Engine

**Status:** text generation exists (`ste-feedback/v1`), currently driven by demo evidence.
Remaining: richer per-rule practice guidance, progress comparison across sessions, and
Bengali review by a teacher.

**Exit gate:** a tajweed teacher approves the wording for all rules flagged in production.

---

## Phase 10 — Expert Validation and Testing

**Goal:** real accuracy numbers.

**Work:** a labelled corpus of correct and incorrect recitations; precision/recall per rule;
a published methodology. Expert sign-off is the gate for `validation_status: validated`.

**Exit gate:** per-rule accuracy published, including where STE is weak. No rule becomes
`validated` without a named reviewer.

---

## Phase 11 — AL QURAN KAREEM Integration

**Not started, and blocked on a decision:** see §"Open decisions". The existing app is in a
different repository. Integration must not remove any existing feature (reader, audio
player, bookmark, last position, qibla, prayer times, tracker, theme), and only one audio
session may hold the microphone at a time — the lease already enforces this.

---

## Phase 12 — Full Quran Expansion

Roll out to all 114 surahs, with per-surah QA and a fallback when the model cannot process a
verse (return "not assessed", never a guess).

---

## Open decisions for the repository owner

1. **Where does STE live?** This repo (`Tajweed`) is empty; the app is in
   `AlquranEpoint`. Options: (a) keep STE here and load it into the app later, (b) move it
   into the app repo, (c) publish it as a standalone Pages demo and embed it.
2. **Which Quran text source?** Reuse the app's existing `data/quran/` or ingest a new
   licensed dataset. This blocks Phase 2.
3. **Who is the expert reviewer** for Phase 3/10? Without a named reviewer, `validated` can
   never be reached and STE will keep downgrading every claim to `uncertain` — correctly, but
   the engine will never be useful.
4. **Is a backend acceptable?** GitHub Pages cannot run model server code. If a future model
   needs server inference, hosting must change; that is a product decision, not a technical
   detail.
5. **Branch naming:** Phase 1 lives on `arena/dbd46d9a-tajweed` rather than
   `feature/salamot-tajweed-engine` (environment constraint — see `REPOSITORY-AUDIT.md` §4).
