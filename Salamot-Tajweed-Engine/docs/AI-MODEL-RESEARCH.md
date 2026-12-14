# AI Model Research — Quran-specific audio analysis

**Researched:** 2026-12-14
**Researcher:** STE Phase 1
**Verdict:** located a credible candidate with genuine documentation; **not integrated** in
Phase 1, and no accuracy figure is claimed.

---

## 1. Method

The brief lists 12 questions that must be answered before adopting a model, and forbids
inventing any SDK API, function name or parameter. So:

- **Documentation was read directly** from `https://sdk.quranlab.ai/docs` (start page, web
  quickstart, concepts, and the "build your own feedback" page) on 2026-12-14.
- Everything marked **documented** below is a paraphrase of a statement on those pages.
- Everything marked **not_tested** was **not** verified by this project. It is not a pass.
- **No SDK code was executed.** No key was requested. No model file was downloaded.

The machine-readable version of this table ships in the engine itself
(`modules/ai-adapter.js` → `quranLabEvaluation()`), so the test page renders the same
honest statuses it is tested against.

## 2. Candidate: Quran Lab — TajweedFormer V4

### 2.1 The 12 required checks

| # | Question | Answer | Detail |
| --- | --- | --- | --- |
| 1 | Is a Web SDK genuinely available? | **yes** | One script tag from `https://web.quranlab.ai/4/loader.js` (mirror `web2.quranlab.ai`), or npm `@quran-lab/tajweedformer` (4.1.2 at time of reading). Public source on GitHub. |
| 2 | Current API interface | **documented, not exercised** | `QuranLab.TajweedClient.create({ key })` → `client.model()` → `model.listen({ endOnSilenceMs })` → `for await (const chunk of session.chunks) chunk.decoded.text`. Supplied audio: `model.session()` + `session.push(samples)`. |
| 3 | Android Chrome / Android WebView | **not_tested** | Runs in a page behind a hidden Quran Lab frame; needs a secure context. WebView frame + mic permission must be measured on a device. |
| 4 | HopWeb | **not_tested** | Same two risks as WebView. No claim made. |
| 5 | First download size | **documented** | 55.5 MB over network / 68.4 MB on disk, CPU set, default context `c16_l64`. |
| 6 | RAM / CPU | **partially documented** | CPU engine runs on every phone; docs quote ~692 ms model open on an entry-level Android phone and 320 ms chunk cadence. **No RAM figure published** → must be measured. |
| 7 | Offline capability | **yes after first run** | Kept in browser storage; first run without network fails with `needs_connection`. |
| 8 | Licence / commercial use | **documented, with constraints** | NPL-1.3. Source is public; model and core are closed and must not be extracted or reverse-engineered. **May not be charged for.** |
| 9 | Key & origin security | **documented** | Web keys are public by design and bound to exact https origins; each origin registers as its own app. Never commit a key. |
| 10 | Which tajweed features are actually detectable | **partially** | 12 heads over a 38-token vocabulary (28 consonants, ikhfa nasal, short/long vowels, word boundary, foreign sound). In this release: gemination **off**, qalqalah **experimental**, `attr_ghunna` / `attr_tafkheem` have **no validated thresholds**. Madd-lazim unreliable; madd-muttasil the weakest class. |
| 11 | Reliability of output | **thresholds ship as data** | `calibration.json` carries per-class thresholds and per-item `status` (`validated` / `experimental` / `unverified` / `off`). Must be read from the loaded model, never copied into code. |
| 12 | False positive / negative rates | **not measured by us** | Docs describe four threshold sets fitted to a target false-alarm rate. STE has run **no evaluation**, so it publishes no number. |

### 2.2 What the SDK explicitly does *not* do

This matters more than the feature list:

> The SDK is an inference engine. It does not judge a recitation; your app builds its own
> feedback on the model's output. **Quran Lab ships no scorer.**

and:

> The greedy text alone is never evidence that a learner recited something wrong.

That division is exactly the architecture the brief asks for (section 3: model produces
observations, STE's own rules/reference/evaluation produce the verdict). It also means
adopting the SDK does **not** remove the need for Phase 3, 8 and 10 of this project.

### 2.3 Licence obligations that shape STE's UI

1. **Never present model output as a religious ruling on anyone's recitation.**
   → STE already refuses this: the report and feedback both carry a disclaimer, and
   nothing in the schema is a ruling.
2. **Never charge for the model or any feature it powers.**
   → recorded here as a hard product constraint. STE must not become a paid feature.
3. **Read thresholds and statuses from the loaded model at runtime.**
   → implemented as `tajweed-rules.attachModelCalibration()` +
   `validation_status: "runtime_determined"`. STE never hard-codes a threshold or a
   per-rule "supported" flag.

## 3. Decision

```
adoptionDecision.status = 'not_integrated'
```

**Why not integrate now:**

1. No key exists, and embedding one is forbidden on a static GitHub Pages site.
2. Device behaviour (Android WebView frame, mic permission, 55 MB first load, RAM) is
   unmeasured. Adopting on documentation alone would be exactly what the brief forbids.
3. STE has measured no false-alarm rate, so it cannot honestly show any flag to a learner.
4. No rule has passed expert review (Phase 10), so the evidence gate would downgrade every
   model output to `uncertain` anyway — integration would add 55 MB and change nothing the
   learner sees.

**Prerequisites before Phase 5 work starts:**

- [ ] Owner obtains a **web** key and registers the production https origin.
- [ ] Device test on target Android hardware: frame support, permission prompt, first-load
      time, RAM headroom, offline second run.
- [ ] STE runs correct recitations through the model and measures its own false-alarm rate
      before any flag is surfaced.
- [ ] At least one rule reaches `validated` with expert sign-off.
- [ ] Key handling designed so it is supplied at runtime (build-time env or a settings
      screen) and never committed.

## 4. Adapter design already in place

`modules/ai-adapter.js` provides:

- a **provider contract** (`providerId`, `getCapabilities`, `getModelInfo`, optional
  `isReady`) so a different Quran-specific model can be added without touching the core —
  this is the brief's "AI Model পরিবর্তন হলেও STE-এর Core Architecture পরিবর্তন করতে হবে না";
- a registry with explicit activation that **throws** on an unknown provider rather than
  silently doing nothing;
- `isModelAvailable()` returning `false` today, and `getStatus().headline` stating
  "No Quran-specific AI model is integrated in this build."

A second candidate model was **not** evaluated in Phase 1. That is a gap, stated openly:
one candidate was verified against its own documentation; no comparison was made.

## 5. Sources

- Quran Lab SDK start page — `https://sdk.quranlab.ai/docs`
- Web quick start — `https://sdk.quranlab.ai/docs/quickstart/web`
- Concepts (downloads, offline, keys) — `https://sdk.quranlab.ai/docs/concepts`
- Build your own feedback (heads, calibration, limits, licence) —
  `https://sdk.quranlab.ai/docs/feedback`

All fetched 2026-12-14. Documentation changes; re-verify before integration.
