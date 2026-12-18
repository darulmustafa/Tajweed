# STE in-house local recitation engine

**Decision:** runtime recitation analysis belongs to this project. Do not call, embed, or
fall back to another organization's recitation website, speech API, SDK, hosted model, CDN,
or inference endpoint. The application is same-origin-only and the local model contract
requires in-process execution with network access disabled.

This decision is about the **runtime engine**. Quran text or audio used to train/validate the
model must still have documented provenance, licence/permission, consent and expert labels.
We will not copy scripture or recordings from a source whose rights are unclear.

## What is implemented now

`modules/local-recitation-engine.js` contains three real pieces:

1. **Local PCM feature extraction** — accepts mono PCM samples and produces versioned
   `ste-audio-features/v1` frames with MFCCs, RMS/dBFS, zero-crossing rate and simple clip/
   silence summaries. It uses project code only and does not store or transmit the input.
2. **A project-owned model contract** — an attached model must use
   `ste-local-model/v1`, declare `origin: 'project'`, `execution: 'in_process'` and
   `networkAccess: false`, and implement `infer(input)`. There is no provider list, URL
   loader, network fallback or vendor-specific adapter.
3. **A candidate selector** — a model proposal is surfaced only when its rule is in the
   project catalog, the rule is supported, its confidence reaches a per-rule threshold with
   `experimental` or `validated` calibration status, and it has a valid audio range of at
   least 60 ms within the clip. A result is
   labelled `review_candidate` / `uncertain`, not a confirmed mistake.

The core evidence gate remains authoritative. A local model cannot mark its own output
`possible_issue` by setting a high confidence value. Expert validation, independent evidence,
rule status and audio localization are still required before any issue claim can pass.

## One-ayah experimental model

`modules/one-ayah-template-model.js` adds a small project-owned **DTW template classifier**
for the current pilot target, Al-Fatihah 1:2, Hafs 'an Asim. It consumes the local MFCC
frames above, compares a recording with teacher-labelled correct and rule-specific error
templates, and can be adapted to the existing local candidate selector with
`model.asLocalModel()`.

This is an experimental whole-ayah baseline, not a pretrained recognizer. It does not know
Quran text or phoneme alignment, and a selected result covers the entire ayah rather than a
word or letter. It can only learn the error labels present in its training examples. The current page does
not train or attach this rule-specific model; its separate one-reader audio panel only compares
acoustic distance to personal references.

Training records use this shape (features are produced locally; do not commit private voice
recordings):

```js
{
  target: { surah: 1, ayah: 2, reading: "Hafs 'an Asim" },
  speakerId: 'anon-reciter-01',
  label: 'correct', // or 'error'
  ruleId: null,     // required for an error label, e.g. a teacher-approved rule id
  teacherReviewed: true,
  features: featureObject // ste-audio-features/v1 produced locally
}
```

Prepare each `features` object from consented PCM using the local extractor, then fit and
attach only when a rule has an experimental threshold:

```js
const features = STE.modules.localRecitationEngine.extractFeatures(pcm, sampleRate);
const model = STE.modules.oneAyahTemplateModel.createModel();
const fit = model.fit(trainingExamples, independentCalibrationExamples);
if (fit.ruleCalibration['TJW-MD-001'].status === 'experimental') {
  localRecitationApi.attachLocalModel(model.asLocalModel());
}
```

The page can capture/upload audio for personal reference comparison, but it does not collect
teacher-labelled rule-training records or attach a trained model. Never use synthetic patterns
as voice examples.

Each training rule needs at least two examples from two different speakers; training
labels must declare the reading explicitly. Calibration speakers must not overlap with
training speakers. For each rule, the held-out calibration split needs at least two negative
examples (correct recitations or a different labelled error) and two examples of that rule,
with two distinct speakers in each group. The threshold is only created when these examples
are separable; overlapping classes are marked `unseparable` and emit no candidate. This
small calibration split is not a performance evaluation and must never be described as
80–90% accurate. Its `confidence` is a normalized DTW-distance margin, **not a probability**.
Even a returned candidate remains `uncertain` and spans the whole ayah.

## What is not implemented

- No teacher-labelled voice templates or trained model data are bundled; the DTW code is
  present but **untrained**.
- The one-reader UI can extract uploaded/recorded audio for a same-reader reference comparison, but that audio is not connected to a trained rule-specific model.
- No Quran text, word alignment, phoneme/letter mapping or rule-location database is bundled.
- No trained ASR/phoneme-alignment model is present; the one-ayah DTW prototype does not decode Arabic letters or locate a word-level error.
- No measured precision, recall, false-alarm rate or 80–90% accuracy claim exists.

## One-reader personal reference demo

The test console provides a deliberately narrow way to try your own voice now:

1. Upload or record 1–8 takes by the **same reader**, each treated as a correct recitation of
   Al-Fatihah 1:2 in the same reading. Two or more are needed to estimate that reader's
   observed acoustic variation.
2. Select a separate test recording, or use the mic button to record a new test take.
3. The browser decodes each clip locally, converts it to mono MFCC features, and compares the
   test take to the references with DTW. If the test is farther from its nearest reference
   than the largest pairwise reference distance, it shows “possible acoustic deviation.”

This is a **personal deviation demo**, not rule-specific mistake detection: it cannot tell
whether the difference is a Tajweed error, identify a rule, or prove the reference is
correct. With one reference it shows a distance but reports `not_calibrated`. Recording and
comparison stay in browser memory; no audio is uploaded or written to disk. Files must be
under 30 MB and clips under 120 seconds; codec support depends on the browser.

Therefore this code is the **in-house engine foundation and selection layer**, not yet a
working recitation grader. When no local model is attached, `analyze()` returns
`available: false`; it will not make a request to a remote service or simulate a result.

## Candidate model interface

A future project-owned model can be attached through `api.attachLocalModel(model)`:

```js
{
  manifest: {
    schemaVersion: 'ste-local-model/v1',
    modelId: 'ste-quran-recitation-v1',
    version: '1.0.0',
    origin: 'project',
    execution: 'in_process',
    networkAccess: false
  },
  calibration: {
    rules: {
      'TJW-…': {
        status: 'experimental',
        threshold: 0.91
      }
    }
  },
  infer({ target, features }) {
    return {
      candidates: [{
        ruleId: 'TJW-…',
        confidence: 0.94,
        wordIndex: 2,
        audioTimeRange: { startMs: 840, endMs: 1140 }
      }]
    };
  }
}
```

A `validated` calibration entry must additionally contain `reviewer`, `evaluationDataset`,
`falseAlarmRate` and `sampleCount`. In production the model metadata must be generated from
the actual training/evaluation process; do not type a status into JSON merely to make a rule
appear validated.

`api.analyze({ pcm, sampleRate, target: { surah, ayah } })` creates features in memory and
passes those features to the local model. The response contains a compact audio summary and
selected candidates; it does not return or persist the raw PCM or full feature matrix.

## Data needed before training

Correct-example recordings alone will not teach the engine where errors are. For every
supported rule, collect a balanced and consented set that includes:

- clean correct recitations from multiple qualified reciters, ages, pitches, tempos and
  recording conditions;
- teacher-labelled examples of the exact targeted error, including difficult near-misses;
- the target ayah, selected riwayah, rule id, expected pronunciation, actual label and
  millisecond region(s) for each sample;
- adjudication notes when teachers disagree, plus separate train, validation and held-out
  test splits **by reciter** so one voice cannot leak into both training and testing;
- documented licence/permission, consent and retention policy for every audio file.

A recording of each isolated letter can help build phonetic references, but it does not by
itself represent connected Quran recitation: coarticulation, waqf, tempo, ghunnah, madd and
speaker variation must be represented too.

## Accuracy gates

Do not report an overall accuracy number without a defined test set. For every rule, measure
at least precision, recall, false-positive rate on correct recitations, false-negative rate,
coverage/abstention rate, and confidence calibration on a held-out set of unseen reciters.
The product should prefer “not enough evidence” to a false accusation. A future target such
as 80–90% is a hypothesis to verify—not a promise and not a model threshold.

Before any rule becomes `validated`:

1. a qualified tajweed reviewer signs off on the rule's machine-checkable definition;
2. an independent held-out evaluation dataset and its sampling method are recorded;
3. a per-rule false-alarm rate and limitations are documented;
4. the model threshold is loaded from the evaluated calibration data;
5. the STE evidence gate and teacher-facing wording are tested together.

## Network and privacy guardrails

- `ste-test.html` has a Content Security Policy with `connect-src 'self'` and
  `script-src 'self'`.
- The development server returns the same policy as response headers.
- No remote scripts, external fonts, external styles, model downloads or API calls are
  required to open the test console.
- Future model weights must be bundled or served by the project itself and run in-process;
  do not add an external inference endpoint. If model size makes that impractical, stop and
  get an explicit product decision rather than silently switching providers.
- Recording is opt-in. The one-reader demo holds an explicitly recorded clip or selected
  file only in page memory for local comparison; it does not upload, save to disk, or retain
  it after the page is cleared/reloaded. The underlying audio-engine module still only owns
  the exclusive mic lease and level meter.

## Next engineering steps

1. Choose an appropriately licensed, locally bundled Quran text/word/phoneme reference and
   verify it against the selected riwayah.
2. Obtain expert-approved rule definitions and machine-checkable locations.
3. Connect the in-memory audio features to an experimental rule-specific model only after
   reviewed labels are available; keep the exclusive lease and clear controls.
4. Build a consented, teacher-labelled dataset and baseline local model.
5. Evaluate per rule on unseen reciters before surfacing any candidate to learners.
