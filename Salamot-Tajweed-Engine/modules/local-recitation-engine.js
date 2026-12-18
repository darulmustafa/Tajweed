/*!
 * Salamot Tajweed Engine — in-house local recitation engine
 *
 * This module is owned by this project. It has no provider registry, no remote
 * fallback, no URL loader, and no network calls. Audio features and inference
 * run in-process. The actual learned model is intentionally absent until the
 * project has teacher-labelled recordings and measured calibration.
 *
 * The module can extract local speech features and select candidate regions
 * from a project-owned model's output. A candidate is a review prompt, never a
 * religious verdict. The STE core's evidence gate remains the only path to a
 * reported possible_issue.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) {
    root.STE.modules = root.STE.modules || {};
    root.STE.modules.localRecitationEngine = lib;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'local-recitation-engine';
  var MODEL_SCHEMA = 'ste-local-model/v1';
  var FEATURE_SCHEMA = 'ste-audio-features/v1';
  var MIN_CANDIDATE_RANGE_MS = 60;
  var MAX_FRAME_COUNT = 12000;

  var CALIBRATION_STATUSES = ['unverified', 'experimental', 'validated', 'off'];

  function isPlainObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    var proto = Object.getPrototypeOf ? Object.getPrototypeOf(value) : Object.prototype;
    return proto === Object.prototype || proto === null;
  }

  function isNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function isInteger(value) {
    return isNumber(value) && Math.floor(value) === value;
  }

  function isSampleArray(samples) {
    if (Array.isArray(samples)) return true;
    return typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView &&
      ArrayBuffer.isView(samples) && typeof samples.length === 'number';
  }

  function makeError(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  function cloneData(value) {
    if (value === null || typeof value === 'string' || typeof value === 'number' ||
        typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.map(cloneData);
    if (isPlainObject(value)) {
      var copy = {};
      Object.keys(value).forEach(function (key) { copy[key] = cloneData(value[key]); });
      return copy;
    }
    throw makeError('invalid_local_model', 'Model metadata must contain only plain JSON data.');
  }

  function freezeDeep(value) {
    if (!value || typeof value !== 'object') return value;
    Object.keys(value).forEach(function (key) { freezeDeep(value[key]); });
    if (Object.freeze) Object.freeze(value);
    return value;
  }

  function nextPowerOfTwo(value) {
    var n = 1;
    while (n < value) n *= 2;
    return n;
  }

  /** In-place radix-2 FFT. The input arrays must have the same power-of-two length. */
  function fft(real, imag) {
    var n = real.length;
    var j = 0;
    var i;
    for (i = 1; i < n; i++) {
      var bit = n >> 1;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
      if (i < j) {
        var tmp = real[i];
        real[i] = real[j];
        real[j] = tmp;
        tmp = imag[i];
        imag[i] = imag[j];
        imag[j] = tmp;
      }
    }

    for (var size = 2; size <= n; size *= 2) {
      var angle = -2 * Math.PI / size;
      var stepReal = Math.cos(angle);
      var stepImag = Math.sin(angle);
      var half = size >> 1;
      for (var start = 0; start < n; start += size) {
        var wReal = 1;
        var wImag = 0;
        for (var k = 0; k < half; k++) {
          var even = start + k;
          var odd = even + half;
          var oddReal = real[odd] * wReal - imag[odd] * wImag;
          var oddImag = real[odd] * wImag + imag[odd] * wReal;
          var evenReal = real[even];
          var evenImag = imag[even];
          real[even] = evenReal + oddReal;
          imag[even] = evenImag + oddImag;
          real[odd] = evenReal - oddReal;
          imag[odd] = evenImag - oddImag;
          var nextWReal = wReal * stepReal - wImag * stepImag;
          wImag = wReal * stepImag + wImag * stepReal;
          wReal = nextWReal;
        }
      }
    }
  }

  function hzToMel(hz) {
    return 2595 * Math.log(1 + hz / 700) / Math.LN10;
  }

  function melToHz(mel) {
    return 700 * (Math.pow(10, mel / 2595) - 1);
  }

  function makeMelBank(sampleRate, fftSize, filterCount) {
    var lowMel = hzToMel(0);
    var highMel = hzToMel(sampleRate / 2);
    var points = [];
    var i;
    for (i = 0; i < filterCount + 2; i++) {
      var mel = lowMel + (highMel - lowMel) * i / (filterCount + 1);
      var hz = melToHz(mel);
      points.push(Math.max(0, Math.min(fftSize / 2,
        Math.floor((fftSize + 1) * hz / sampleRate))));
    }

    var bank = [];
    for (i = 0; i < filterCount; i++) {
      var bins = [];
      var left = points[i];
      var middle = points[i + 1];
      var right = points[i + 2];
      for (var lowBin = left; lowBin < middle; lowBin++) {
        bins.push({ index: lowBin, weight: middle === left ? 0 : (lowBin - left) / (middle - left) });
      }
      for (var highBin = middle; highBin <= right; highBin++) {
        bins.push({ index: highBin, weight: right === middle ? 0 : (right - highBin) / (right - middle) });
      }
      bank.push(bins);
    }
    return bank;
  }

  /**
   * Convert mono PCM into compact, local per-frame speech features.
   * This is preprocessing only; it does not identify letters or judge tajweed.
   */
  function extractFeatures(samples, sampleRate, options) {
    options = options || {};
    if (!isSampleArray(samples) || samples.length === 0) {
      throw makeError('invalid_audio', 'PCM samples must be a non-empty array or typed array.');
    }
    if (!isNumber(sampleRate) || sampleRate < 8000 || sampleRate > 96000) {
      throw makeError('invalid_sample_rate', 'sampleRate must be between 8000 and 96000 Hz.');
    }
    if (samples.length / sampleRate > 120) {
      throw makeError('audio_too_long', 'A single local analysis clip may not exceed 120 seconds.');
    }

    var frameMs = options.frameMs === undefined ? 25 : options.frameMs;
    var hopMs = options.hopMs === undefined ? 10 : options.hopMs;
    var filterCount = options.melFilterCount === undefined ? 26 : options.melFilterCount;
    var coefficientCount = options.coefficientCount === undefined ? 13 : options.coefficientCount;
    if (!isNumber(frameMs) || frameMs < 10 || frameMs > 60) {
      throw makeError('invalid_feature_options', 'frameMs must be between 10 and 60.');
    }
    if (!isNumber(hopMs) || hopMs < 5 || hopMs > frameMs) {
      throw makeError('invalid_feature_options', 'hopMs must be between 5 and frameMs.');
    }
    if (!isInteger(filterCount) || filterCount < 8 || filterCount > 40 ||
        !isInteger(coefficientCount) || coefficientCount < 1 || coefficientCount > filterCount) {
      throw makeError('invalid_feature_options', 'Mel filters and coefficients are outside the supported range.');
    }

    var frameSize = Math.max(1, Math.round(sampleRate * frameMs / 1000));
    var hopSize = Math.max(1, Math.round(sampleRate * hopMs / 1000));
    var fftSize = nextPowerOfTwo(frameSize);
    var frameCount = Math.max(1, Math.ceil(Math.max(0, samples.length - frameSize) / hopSize) + 1);
    if (frameCount > MAX_FRAME_COUNT) {
      throw makeError('audio_too_long', 'This clip would create too many analysis frames.');
    }

    var melBank = makeMelBank(sampleRate, fftSize, filterCount);
    var frames = [];
    var clippedSamples = 0;
    var totalSamples = samples.length;
    var silentFrames = 0;
    var peak = 0;
    var silenceThreshold = isNumber(options.silenceThreshold) ? options.silenceThreshold : 0.003;

    // Measure clip quality over the original input once (frames overlap).
    for (var sourceIndex = 0; sourceIndex < samples.length; sourceIndex++) {
      var sourceSample = Number(samples[sourceIndex]);
      if (!isFinite(sourceSample)) {
        throw makeError('invalid_audio', 'PCM contains a non-finite sample.');
      }
      var sourceMagnitude = Math.abs(sourceSample);
      if (sourceMagnitude >= 0.999) clippedSamples++;
      if (sourceMagnitude > peak) peak = Math.min(1, sourceMagnitude);
    }

    for (var frameIndex = 0; frameIndex < frameCount; frameIndex++) {
      var offset = frameIndex * hopSize;
      if (offset >= samples.length) break;
      var available = Math.min(frameSize, samples.length - offset);
      var real = new Float64Array(fftSize);
      var imag = new Float64Array(fftSize);
      var sumSquares = 0;
      var crossings = 0;
      var frameClippedSamples = 0;
      var previous = 0;

      for (var n = 0; n < frameSize; n++) {
        var sample = n < available ? Number(samples[offset + n]) : 0;
        if (Math.abs(sample) > 1) sample = sample < 0 ? -1 : 1;
        var magnitude = Math.abs(sample);
        if (n < available && magnitude >= 0.999) frameClippedSamples++;
        sumSquares += sample * sample;
        if (n > 0 && n < available &&
            ((sample >= 0 && previous < 0) || (sample < 0 && previous >= 0))) crossings++;
        previous = sample;

        // Hann window for the spectrum. Pad the remainder of the FFT with zeroes.
        var window = frameSize <= 1 ? 1 : 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (frameSize - 1));
        real[n] = sample * window;
      }

      var rms = Math.sqrt(sumSquares / Math.max(1, available));
      if (rms < silenceThreshold) silentFrames++;
      fft(real, imag);

      var power = new Float64Array(fftSize / 2 + 1);
      for (var bin = 0; bin < power.length; bin++) {
        power[bin] = (real[bin] * real[bin] + imag[bin] * imag[bin]) / fftSize;
      }

      var logMel = [];
      for (var filter = 0; filter < melBank.length; filter++) {
        var energy = 0;
        var filterBins = melBank[filter];
        for (var bi = 0; bi < filterBins.length; bi++) {
          energy += power[filterBins[bi].index] * filterBins[bi].weight;
        }
        logMel.push(Math.log(Math.max(energy, 1e-12)));
      }

      var mfcc = [];
      for (var coefficient = 0; coefficient < coefficientCount; coefficient++) {
        var sum = 0;
        for (var melIndex = 0; melIndex < logMel.length; melIndex++) {
          sum += logMel[melIndex] * Math.cos(Math.PI * coefficient * (melIndex + 0.5) / logMel.length);
        }
        mfcc.push(sum * Math.sqrt(2 / logMel.length));
      }

      frames.push({
        startMs: offset * 1000 / sampleRate,
        endMs: Math.min(samples.length, offset + available) * 1000 / sampleRate,
        rms: rms,
        dbfs: rms > 0 ? 20 * Math.log(rms) / Math.LN10 : -Infinity,
        zeroCrossingRate: crossings / Math.max(1, available - 1),
        clippingRatio: frameClippedSamples / Math.max(1, available),
        mfcc: mfcc
      });
    }

    return {
      schemaVersion: FEATURE_SCHEMA,
      sampleRate: sampleRate,
      durationMs: samples.length * 1000 / sampleRate,
      frameMs: frameMs,
      hopMs: hopMs,
      frameCount: frames.length,
      frames: frames,
      quality: {
        peak: peak,
        clippedSampleShare: totalSamples ? clippedSamples / totalSamples : 0,
        silentFrameShare: frames.length ? silentFrames / frames.length : 0
      },
      note: 'Acoustic preprocessing only; these features are not a tajweed judgement.'
    };
  }

  function validateCalibration(calibration) {
    if (calibration === undefined || calibration === null) return { rules: {} };
    if (!isPlainObject(calibration) || !isPlainObject(calibration.rules || {})) {
      throw makeError('invalid_local_model', 'Model calibration must contain a rules object.');
    }
    var rules = calibration.rules || {};
    Object.keys(rules).forEach(function (ruleId) {
      var entry = rules[ruleId];
      if (!isPlainObject(entry) || CALIBRATION_STATUSES.indexOf(entry.status) === -1 ||
          !isNumber(entry.threshold) || entry.threshold < 0 || entry.threshold > 1) {
        throw makeError('invalid_local_model', 'Invalid calibration entry for ' + ruleId + '.');
      }
      if (entry.status === 'validated') {
        if (typeof entry.reviewer !== 'string' || !entry.reviewer.trim() ||
            typeof entry.evaluationDataset !== 'string' || !entry.evaluationDataset.trim() ||
            !isNumber(entry.falseAlarmRate) || entry.falseAlarmRate < 0 || entry.falseAlarmRate > 1 ||
            !isInteger(entry.sampleCount) || entry.sampleCount < 1) {
          throw makeError('invalid_local_model',
            'A validated threshold needs a named reviewer, evaluation dataset, false-alarm rate and sample count.');
        }
      }
    });
    return calibration;
  }

  function validateLocalModel(model) {
    if (!isPlainObject(model) || !isPlainObject(model.manifest)) {
      throw makeError('invalid_local_model', 'A project-owned model manifest is required.');
    }
    var manifest = model.manifest;
    if (manifest.schemaVersion !== MODEL_SCHEMA ||
        typeof manifest.modelId !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(manifest.modelId) ||
        typeof manifest.version !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(manifest.version)) {
      throw makeError('invalid_local_model', 'Model manifest must declare a valid schemaVersion, modelId and version.');
    }
    if (manifest.origin !== 'project' || manifest.execution !== 'in_process' || manifest.networkAccess !== false) {
      throw makeError('remote_model_refused',
        'STE accepts only project-owned, in-process models with network access disabled.');
    }
    if (typeof model.infer !== 'function') {
      throw makeError('invalid_local_model', 'The local model must implement infer(input).');
    }
    var calibration = cloneData(validateCalibration(model.calibration));
    freezeDeep(calibration);
    return {
      manifest: {
        schemaVersion: manifest.schemaVersion,
        modelId: manifest.modelId,
        version: manifest.version,
        origin: 'project',
        execution: 'in_process',
        networkAccess: false
      },
      calibration: calibration,
      infer: model.infer
    };
  }

  function createModule(core, dependencies) {
    if (!core) throw new Error('local-recitation-engine requires the STE core.');
    dependencies = dependencies || {};
    var rules = dependencies.rules || null;
    var localModel = null;

    function resolveRule(ruleId) {
      if (!rules || typeof rules.resolve !== 'function') return null;
      return rules.resolve(ruleId);
    }

    function selectCandidates(rawCandidates, target, durationMs) {
      var selected = [];
      var rejected = [];
      if (!Array.isArray(rawCandidates)) {
        return { candidates: selected, rejected: [{ reason: 'model_output_not_array' }] };
      }

      rawCandidates.forEach(function (raw, index) {
        if (!isPlainObject(raw)) {
          rejected.push({ index: index, reason: 'candidate_not_object' });
          return;
        }
        if (typeof raw.ruleId !== 'string' || !raw.ruleId.trim()) {
          rejected.push({ index: index, reason: 'missing_rule_id' });
          return;
        }
        var rule = resolveRule(raw.ruleId);
        if (!rule) {
          rejected.push({ index: index, reason: 'unknown_rule_id' });
          return;
        }
        if (rule.validation_status === 'not_supported') {
          rejected.push({ index: index, reason: 'rule_not_supported', ruleId: raw.ruleId });
          return;
        }
        if (!isNumber(raw.confidence) || raw.confidence < 0 || raw.confidence > 1) {
          rejected.push({ index: index, reason: 'invalid_confidence', ruleId: raw.ruleId });
          return;
        }
        var range = raw.audioTimeRange;
        if (!isPlainObject(range) || !isNumber(range.startMs) || !isNumber(range.endMs) ||
            range.startMs < 0 || range.endMs <= range.startMs ||
            range.endMs - range.startMs < MIN_CANDIDATE_RANGE_MS ||
            (isNumber(durationMs) && range.endMs > durationMs)) {
          rejected.push({ index: index, reason: 'invalid_audio_range', ruleId: raw.ruleId });
          return;
        }

        var calibrationEntry = localModel && localModel.calibration && localModel.calibration.rules
          ? localModel.calibration.rules[raw.ruleId] : null;
        if (!calibrationEntry || calibrationEntry.status === 'off' || calibrationEntry.status === 'unverified') {
          rejected.push({ index: index, reason: 'no_active_rule_calibration', ruleId: raw.ruleId });
          return;
        }
        if (raw.confidence < calibrationEntry.threshold) {
          rejected.push({ index: index, reason: 'below_local_threshold', ruleId: raw.ruleId });
          return;
        }

        var ayah = raw.ayah === undefined ? target.ayah : raw.ayah;
        if (!core.isValidAyah(target.surah, ayah)) {
          rejected.push({ index: index, reason: 'invalid_ayah', ruleId: raw.ruleId });
          return;
        }
        if (raw.wordIndex !== undefined && (!isInteger(raw.wordIndex) || raw.wordIndex < 1)) {
          rejected.push({ index: index, reason: 'invalid_word_index', ruleId: raw.ruleId });
          return;
        }

        selected.push({
          candidateId: 'candidate-' + (index + 1),
          candidateStatus: 'review_candidate',
          assessmentStatus: 'uncertain',
          surah: target.surah,
          ayah: ayah,
          wordIndex: raw.wordIndex || null,
          phonemeIndex: isInteger(raw.phonemeIndex) && raw.phonemeIndex >= 0 ? raw.phonemeIndex : null,
          ruleId: raw.ruleId,
          ruleName: rule.rule_name,
          confidence: raw.confidence,
          scoreType: typeof raw.scoreType === 'string' ? raw.scoreType : 'model_confidence',
          threshold: calibrationEntry.threshold,
          calibrationStatus: calibrationEntry.status,
          ruleValidationStatus: rule.validation_status,
          coverage: raw.coverage === 'whole_ayah' ? 'whole_ayah' : 'localized',
          audioTimeRange: { startMs: range.startMs, endMs: range.endMs },
          explanation: {
            bn: 'এই অংশটি তাজবিদ শিক্ষকের সঙ্গে যাচাই করুন; ইঞ্জিন একে নিশ্চিত ভুল বলছে না।',
            en: 'Review this segment with a qualified teacher; the engine is not declaring an error.'
          }
        });
      });

      selected.sort(function (a, b) {
        if (b.confidence !== a.confidence) return b.confidence - a.confidence;
        if (a.audioTimeRange.startMs !== b.audioTimeRange.startMs) {
          return a.audioTimeRange.startMs - b.audioTimeRange.startMs;
        }
        return a.ruleId < b.ruleId ? -1 : (a.ruleId > b.ruleId ? 1 : 0);
      });
      return { candidates: selected, rejected: rejected };
    }

    function analyze(input) {
      if (!localModel) {
        return Promise.resolve({
          available: false,
          candidates: [],
          reason: 'No project-owned local recitation model is attached. STE will not call a remote service or simulate detection.'
        });
      }
      if (!isPlainObject(input) || !isPlainObject(input.target) ||
          !core.isValidAyah(input.target.surah, input.target.ayah)) {
        return Promise.resolve({
          available: false,
          candidates: [],
          reason: 'A valid target {surah, ayah} is required before local analysis.'
        });
      }

      var features;
      try {
        features = extractFeatures(input.pcm, input.sampleRate, input.featureOptions);
      } catch (err) {
        return Promise.resolve({ available: false, candidates: [], reason: err.message, code: err.code || 'invalid_audio' });
      }

      var model = localModel;
      var target = { surah: input.target.surah, ayah: input.target.ayah };
      return Promise.resolve().then(function () {
        return model.infer({
          schemaVersion: MODEL_SCHEMA,
          target: target,
          features: features
        });
      }).then(function (modelOutput) {
        var proposed = Array.isArray(modelOutput) ? modelOutput
          : (modelOutput && Array.isArray(modelOutput.candidates) ? modelOutput.candidates : null);
        if (!proposed) {
          return {
            available: false,
            candidates: [],
            reason: 'The local model returned an invalid candidate payload.'
          };
        }
        var selection = selectCandidates(proposed, target, features.durationMs);
        return {
          available: true,
          model: { modelId: model.manifest.modelId, version: model.manifest.version },
          target: target,
          audioSummary: {
            durationMs: features.durationMs,
            frameCount: features.frameCount,
            sampleRate: features.sampleRate,
            clippedSampleShare: features.quality.clippedSampleShare,
            silentFrameShare: features.quality.silentFrameShare
          },
          candidates: selection.candidates,
          rejected: selection.rejected,
          note: 'Candidates are review prompts, not verified mistakes or religious rulings.'
        };
      }).catch(function (err) {
        return {
          available: false,
          candidates: [],
          reason: 'Local model inference failed: ' + (err && err.message ? err.message : String(err)),
          code: 'local_inference_failed'
        };
      });
    }

    var api = {
      version: '0.1.0',
      phase: 5,
      getCapabilities: function () {
        return {
          localFeatureExtraction: true,
          localInference: !!localModel,
          candidateSelection: true,
          externalNetworkAccess: false,
          score: false
        };
      },
      getStatus: function () {
        return {
          engine: 'Salamot project-owned local recitation engine',
          execution: 'in_process',
          externalNetworkAccess: false,
          modelLoaded: !!localModel,
          analysisAvailable: !!localModel,
          model: localModel ? {
            modelId: localModel.manifest.modelId,
            version: localModel.manifest.version
          } : null,
          note: localModel
            ? 'The attached project-owned model runs in-process; candidate output still needs evidence-gate review.'
            : 'The local pipeline and candidate selector are ready, but no trained project-owned model is attached yet.'
        };
      },
      attachLocalModel: function (model) {
        localModel = validateLocalModel(model);
        return {
          attached: true,
          modelId: localModel.manifest.modelId,
          version: localModel.manifest.version
        };
      },
      detachLocalModel: function () {
        var wasAttached = !!localModel;
        localModel = null;
        return { detached: wasAttached };
      },
      extractFeatures: extractFeatures,
      selectCandidates: function (rawCandidates, target, durationMs) {
        if (!localModel) {
          return { candidates: [], rejected: [{ reason: 'no_local_model' }] };
        }
        if (!isPlainObject(target) || !core.isValidAyah(target.surah, target.ayah)) {
          return { candidates: [], rejected: [{ reason: 'invalid_target' }] };
        }
        return selectCandidates(rawCandidates, target, durationMs);
      },
      analyze: analyze
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 5,
      kind: 'analysis',
      validationStatus: 'unverified',
      capabilities: ['local_audio_features', 'project_owned_inference', 'candidate_selection'],
      requires: ['tajweed-rules'],
      api: api,
      validate: function () {
        if (!rules || typeof rules.resolve !== 'function') return 'A tajweed-rules module is required.';
        return true;
      }
    };
  }

  return {
    createModule: createModule,
    extractFeatures: extractFeatures,
    MODULE_NAME: MODULE_NAME,
    MODEL_SCHEMA: MODEL_SCHEMA,
    FEATURE_SCHEMA: FEATURE_SCHEMA,
    MIN_CANDIDATE_RANGE_MS: MIN_CANDIDATE_RANGE_MS
  };
});
