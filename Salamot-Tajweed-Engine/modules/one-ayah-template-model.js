/*!
 * STE one-ayah experimental template model
 *
 * A project-owned, offline DTW prototype for one target only: Al-Fatihah 1:2
 * in Hafs 'an Asim. It compares MFCC sequences from teacher-labelled correct
 * and rule-specific examples. No weights or voice recordings are bundled.
 *
 * IMPORTANT: this is a trainable prototype, not a pretrained Quran-recitation
 * recognizer. It must be fitted and calibrated with real, consented, teacher-
 * reviewed recordings before it can return candidates. A candidate covers the
 * whole ayah; this version does not localize the precise word/letter.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) {
    root.STE.modules = root.STE.modules || {};
    root.STE.modules.oneAyahTemplateModel = lib;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODEL_ID = 'ste-fatihah-1-2-dtw';
  var MODEL_SCHEMA = 'ste-one-ayah-template/v1';
  var FEATURE_SCHEMA = 'ste-audio-features/v1';
  var TARGET = Object.freeze({ surah: 1, ayah: 2, reading: "Hafs 'an Asim" });
  var FEATURE_DIMENSIONS = 13;
  var MAX_INPUT_FRAMES = 12000;
  var MAX_SEQUENCE_FRAMES = 500;

  function isObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function isNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function makeError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function sameTarget(target) {
    return !!target && target.surah === TARGET.surah && target.ayah === TARGET.ayah;
  }

  function distinctSpeakerCount(samples) {
    var speakers = Object.create(null);
    samples.forEach(function (sample) { speakers[sample.speakerId] = true; });
    return Object.keys(speakers).length;
  }

  function featureSequence(features) {
    if (!isObject(features) || features.schemaVersion !== FEATURE_SCHEMA ||
        !Array.isArray(features.frames) || features.frames.length < 2 ||
        features.frames.length > MAX_INPUT_FRAMES ||
        !isNumber(features.durationMs) || features.durationMs <= 0) {
      throw makeError('invalid_features', 'Expected 2 to 12000 ste-audio-features/v1 frames.');
    }

    var dimensions = null;
    var vectors = [];
    for (var i = 0; i < features.frames.length; i++) {
      var frame = features.frames[i];
      if (!isObject(frame) || !Array.isArray(frame.mfcc) || frame.mfcc.length !== FEATURE_DIMENSIONS) {
        throw makeError('invalid_features', 'Every frame must contain exactly 13 MFCC coefficients from the STE extractor.');
      }
      if (dimensions === null) dimensions = frame.mfcc.length;
      if (frame.mfcc.length !== dimensions) {
        throw makeError('invalid_features', 'MFCC dimensions must match across frames.');
      }
      var vector = [];
      for (var d = 0; d < dimensions; d++) {
        if (!isNumber(frame.mfcc[d])) throw makeError('invalid_features', 'MFCC values must be finite numbers.');
        vector.push(frame.mfcc[d]);
      }
      vectors.push(vector);
    }

    // Keep DTW bounded on longer ayahs and low-end phones.
    var stride = Math.max(1, Math.ceil(vectors.length / MAX_SEQUENCE_FRAMES));
    var compressed = [];
    for (var start = 0; start < vectors.length; start += stride) {
      var end = Math.min(vectors.length, start + stride);
      var mean = new Array(dimensions);
      for (var d2 = 0; d2 < dimensions; d2++) {
        var total = 0;
        for (var row = start; row < end; row++) total += vectors[row][d2];
        mean[d2] = total / (end - start);
      }
      compressed.push(mean);
    }

    // Cepstral mean/variance normalisation reduces absolute channel/gain effects.
    var means = new Array(dimensions);
    var deviations = new Array(dimensions);
    for (var column = 0; column < dimensions; column++) {
      var sum = 0;
      for (var rowIndex = 0; rowIndex < compressed.length; rowIndex++) sum += compressed[rowIndex][column];
      means[column] = sum / compressed.length;
      var variance = 0;
      for (var rowIndex2 = 0; rowIndex2 < compressed.length; rowIndex2++) {
        var delta = compressed[rowIndex2][column] - means[column];
        variance += delta * delta;
      }
      deviations[column] = Math.sqrt(variance / compressed.length) || 1;
    }
    for (var rowIndex3 = 0; rowIndex3 < compressed.length; rowIndex3++) {
      for (var column2 = 0; column2 < dimensions; column2++) {
        compressed[rowIndex3][column2] =
          (compressed[rowIndex3][column2] - means[column2]) / deviations[column2];
      }
    }

    return { vectors: compressed, durationMs: features.durationMs, dimensions: dimensions };
  }

  function vectorDistance(a, b) {
    var sum = 0;
    for (var i = 0; i < a.length; i++) {
      var delta = a[i] - b[i];
      sum += delta * delta;
    }
    return Math.sqrt(sum / a.length);
  }

  /** Banded dynamic-time-warping distance, normalized by path length. */
  function dtwDistance(left, right) {
    var n = left.length;
    var m = right.length;
    if (!n || !m || left[0].length !== right[0].length) return Infinity;

    var band = Math.max(Math.abs(n - m) + 2, Math.ceil(Math.max(n, m) * 0.25));
    var previous = new Float64Array(m + 1);
    var current = new Float64Array(m + 1);
    for (var init = 0; init <= m; init++) previous[init] = Infinity;
    previous[0] = 0;

    for (var i = 1; i <= n; i++) {
      for (var reset = 0; reset <= m; reset++) current[reset] = Infinity;
      var first = Math.max(1, i - band);
      var last = Math.min(m, i + band);
      for (var j = first; j <= last; j++) {
        var best = Math.min(previous[j], current[j - 1], previous[j - 1]);
        current[j] = vectorDistance(left[i - 1], right[j - 1]) + best;
      }
      var swap = previous;
      previous = current;
      current = swap;
    }
    return previous[m] / (n + m);
  }

  function nearestDistance(query, templates) {
    var nearest = Infinity;
    for (var i = 0; i < templates.length; i++) {
      var distance = dtwDistance(query, templates[i]);
      if (distance < nearest) nearest = distance;
    }
    return nearest;
  }

  /**
   * Personal one-reader demo: compare a test take with one or more of the same
   * reader's known-correct reference takes. This measures acoustic deviation,
   * not a tajweed error or a specific rule.
   */
  function compareWithReferences(referenceFeatures, testFeatures, target) {
    if (!Array.isArray(referenceFeatures) || referenceFeatures.length < 1 || referenceFeatures.length > 8) {
      return { available: false, deviationStatus: 'unavailable', reason: 'Select 1 to 8 reference recordings.' };
    }
    if (!sameTarget(target) ||
        (target.reading !== undefined && target.reading !== TARGET.reading)) {
      return { available: false, deviationStatus: 'unavailable', reason: "This demo only supports Al-Fatihah 1:2 in Hafs 'an Asim." };
    }

    try {
      var references = referenceFeatures.map(function (features) { return featureSequence(features).vectors; });
      var test = featureSequence(testFeatures).vectors;
      var nearest = nearestDistance(test, references);
      var maxReferenceDistance = null;
      if (references.length >= 2) {
        maxReferenceDistance = 0;
        for (var i = 0; i < references.length; i++) {
          for (var j = i + 1; j < references.length; j++) {
            maxReferenceDistance = Math.max(maxReferenceDistance, dtwDistance(references[i], references[j]));
          }
        }
      }
      var deviationStatus = references.length < 2 ? 'not_calibrated'
        : (nearest > maxReferenceDistance ? 'possible_deviation' : 'within_reference_variation');
      return {
        available: true,
        target: { surah: TARGET.surah, ayah: TARGET.ayah, reading: TARGET.reading },
        referenceCount: references.length,
        nearestReferenceDistance: nearest,
        maxReferenceDistance: maxReferenceDistance,
        deviationStatus: deviationStatus,
        scoreType: 'dtw_distance_not_probability',
        coverage: 'whole_ayah',
        note: 'Same-reader acoustic comparison only; a deviation is not proof of a tajweed error and does not identify a rule.'
      };
    } catch (error) {
      return { available: false, deviationStatus: 'unavailable', reason: error.message, code: error.code };
    }
  }

  function validateExample(example, label) {
    if (!isObject(example) || !sameTarget(example.target)) {
      throw makeError('wrong_ayah', 'Every example must target Surah 1, ayah 2.');
    }
    if (example.target.reading !== TARGET.reading) {
      throw makeError('wrong_reading', "Training examples must explicitly declare Hafs 'an Asim.");
    }
    if (example.label !== 'correct' && example.label !== 'error') {
      throw makeError('invalid_label', 'Example label must be correct or error.');
    }
    if (typeof example.speakerId !== 'string' || !example.speakerId.trim()) {
      throw makeError('missing_speaker_id', 'Each example needs a pseudonymous speakerId for speaker-safe splits.');
    }
    if (example.teacherReviewed !== true) {
      throw makeError('unreviewed_example', 'Only examples reviewed by a qualified teacher can train this prototype.');
    }
    if (example.label === 'error' && (typeof example.ruleId !== 'string' || !example.ruleId.trim())) {
      throw makeError('missing_rule_id', 'An error example needs the teacher-labelled ruleId.');
    }
    if (label && example.label !== label) {
      throw makeError('invalid_calibration_label', 'Calibration example label does not match the requested group.');
    }
    return {
      speakerId: example.speakerId.trim(),
      label: example.label,
      ruleId: example.label === 'error' ? example.ruleId : null,
      sequence: featureSequence(example.features),
      durationMs: example.features.durationMs
    };
  }

  function createModel() {
    var correctTemplates = [];
    var errorTemplates = Object.create(null);
    var ruleCalibration = Object.create(null);
    var trained = false;
    var modelGeneration = 0;
    var trainingSpeakerCount = 0;
    var trainingExampleCount = 0;

    function scoreAgainst(sequence, ruleId, correctBank, errorBank) {
      var correctDistance = nearestDistance(sequence, correctBank);
      var ruleTemplates = errorBank[ruleId] || [];
      var errorDistance = nearestDistance(sequence, ruleTemplates);
      if (!isFinite(correctDistance) || !isFinite(errorDistance)) return null;
      // A larger margin means the clip is more like this rule's error templates.
      var margin = correctDistance / (correctDistance + errorDistance + 1e-12);
      return {
        margin: margin,
        correctDistance: correctDistance,
        errorDistance: errorDistance
      };
    }

    function fit(trainingExamples, calibrationExamples) {
      if (!Array.isArray(trainingExamples) || trainingExamples.length < 2) {
        throw makeError('insufficient_training_data', 'Provide teacher-reviewed correct and error examples for this ayah.');
      }
      var parsedTraining = trainingExamples.map(function (sample) { return validateExample(sample); });
      var correct = parsedTraining.filter(function (sample) { return sample.label === 'correct'; });
      var errors = parsedTraining.filter(function (sample) { return sample.label === 'error'; });
      if (correct.length < 2 || errors.length < 2) {
        throw makeError('insufficient_classes', 'Training needs at least two correct and two rule-labelled error examples.');
      }
      if (distinctSpeakerCount(correct) < 2) {
        throw makeError('insufficient_training_speakers', 'Correct training examples must include at least two speakers.');
      }

      var errorsByRule = Object.create(null);
      errors.forEach(function (sample) {
        errorsByRule[sample.ruleId] = errorsByRule[sample.ruleId] || [];
        errorsByRule[sample.ruleId].push(sample);
      });
      Object.keys(errorsByRule).forEach(function (ruleId) {
        if (errorsByRule[ruleId].length < 2 || distinctSpeakerCount(errorsByRule[ruleId]) < 2) {
          throw makeError('insufficient_training_speakers',
            'Each rule needs at least two error examples from two different speakers: ' + ruleId + '.');
        }
      });

      var nextCorrect = correct.map(function (sample) { return sample.sequence.vectors; });
      var nextErrors = Object.create(null);
      Object.keys(errorsByRule).forEach(function (ruleId) {
        nextErrors[ruleId] = errorsByRule[ruleId].map(function (sample) { return sample.sequence.vectors; });
      });

      var trainingSpeakers = Object.create(null);
      parsedTraining.forEach(function (sample) { trainingSpeakers[sample.speakerId] = true; });
      var warnings = [];
      var distinctTrainingSpeakers = Object.keys(trainingSpeakers).length;
      if (distinctTrainingSpeakers < 2) {
        warnings.push('single_speaker_training_not_generalizable');
      }

      var nextCalibration = Object.create(null);
      var parsedCalibration = [];
      if (calibrationExamples !== undefined && calibrationExamples !== null) {
        if (!Array.isArray(calibrationExamples)) {
          throw makeError('invalid_calibration_data', 'calibrationExamples must be an array.');
        }
        parsedCalibration = calibrationExamples.map(function (sample) { return validateExample(sample); });
        for (var c = 0; c < parsedCalibration.length; c++) {
          if (trainingSpeakers[parsedCalibration[c].speakerId]) {
            throw makeError('speaker_leakage', 'Training and calibration must use different speakerIds.');
          }
        }
      }

      Object.keys(nextErrors).forEach(function (ruleId) {
        var negativeMargins = [];
        var errorMargins = [];
        var negativeSpeakers = Object.create(null);
        var errorSpeakers = Object.create(null);
        for (var cIndex = 0; cIndex < parsedCalibration.length; cIndex++) {
          var sample = parsedCalibration[cIndex];
          var score = scoreAgainst(sample.sequence.vectors, ruleId, nextCorrect, nextErrors);
          if (!score) continue;
          if (sample.label === 'error' && sample.ruleId === ruleId) {
            errorMargins.push(score.margin);
            errorSpeakers[sample.speakerId] = true;
          } else {
            // Correct clips and clips labelled as a different error are both negatives for this rule.
            negativeMargins.push(score.margin);
            negativeSpeakers[sample.speakerId] = true;
          }
        }

        var threshold = null;
        var status = 'unverified';
        var enoughIndependentCalibration = negativeMargins.length >= 2 && errorMargins.length >= 2 &&
          Object.keys(negativeSpeakers).length >= 2 && Object.keys(errorSpeakers).length >= 2;
        if (enoughIndependentCalibration) {
          var maxNegative = Math.max.apply(null, negativeMargins);
          var minError = Math.min.apply(null, errorMargins);
          if (maxNegative < minError) {
            threshold = (maxNegative + minError) / 2;
            status = 'experimental';
          } else {
            status = 'unseparable';
          }
        }
        nextCalibration[ruleId] = {
          status: status,
          threshold: threshold,
          negativeCalibrationCount: negativeMargins.length,
          errorCalibrationCount: errorMargins.length,
          negativeCalibrationSpeakerCount: Object.keys(negativeSpeakers).length,
          errorCalibrationSpeakerCount: Object.keys(errorSpeakers).length
        };
      });

      // Swap in a complete fit only after all validation/calibration succeeds.
      correctTemplates = nextCorrect;
      errorTemplates = nextErrors;
      ruleCalibration = nextCalibration;
      trained = true;
      modelGeneration++;
      trainingSpeakerCount = distinctTrainingSpeakers;
      trainingExampleCount = parsedTraining.length;
      if (parsedCalibration.length === 0) warnings.push('no_independent_calibration_samples');
      Object.keys(nextCalibration).forEach(function (ruleId) {
        if (nextCalibration[ruleId].status !== 'experimental') {
          warnings.push('rule_not_calibrated:' + ruleId);
        }
      });

      return {
        trained: true,
        target: { surah: TARGET.surah, ayah: TARGET.ayah, reading: TARGET.reading },
        trainingExampleCount: trainingExampleCount,
        trainingSpeakerCount: trainingSpeakerCount,
        ruleCalibration: getCalibrationSummary(),
        warnings: warnings
      };
    }

    function getCalibrationSummary() {
      var summary = {};
      Object.keys(ruleCalibration).forEach(function (ruleId) {
        var entry = ruleCalibration[ruleId];
        summary[ruleId] = {
          status: entry.status,
          threshold: entry.threshold,
          negativeCalibrationCount: entry.negativeCalibrationCount,
          errorCalibrationCount: entry.errorCalibrationCount,
          negativeCalibrationSpeakerCount: entry.negativeCalibrationSpeakerCount,
          errorCalibrationSpeakerCount: entry.errorCalibrationSpeakerCount
        };
      });
      return summary;
    }

    function predictWithState(features, target, state) {
      if (!state.trained) {
        return { available: false, candidates: [], reason: 'The one-ayah template model has not been trained.' };
      }
      if (!sameTarget(target) ||
          (target.reading !== undefined && target.reading !== TARGET.reading)) {
        return { available: false, candidates: [], reason: "This model requires the target Surah 1, ayah 2 in Hafs 'an Asim." };
      }

      var ruleIds = Object.keys(state.errorTemplates);
      var calibratedRuleIds = ruleIds.filter(function (ruleId) {
        var entry = state.ruleCalibration[ruleId];
        return entry && entry.status === 'experimental' && isNumber(entry.threshold);
      });
      var uncalibratedRules = ruleIds.filter(function (ruleId) {
        return calibratedRuleIds.indexOf(ruleId) === -1;
      });
      if (calibratedRuleIds.length === 0) {
        return {
          available: false,
          candidates: [],
          uncalibratedRules: uncalibratedRules,
          reason: 'No rule has enough independent, separable calibration examples.'
        };
      }

      var query;
      try {
        query = featureSequence(features);
      } catch (error) {
        return { available: false, candidates: [], reason: error.message, code: error.code };
      }

      var candidates = [];
      calibratedRuleIds.forEach(function (ruleId) {
        var calibration = state.ruleCalibration[ruleId];
        var score = scoreAgainst(query.vectors, ruleId, state.correctTemplates, state.errorTemplates);
        if (!score || score.margin < calibration.threshold) return;
        candidates.push({
          ruleId: ruleId,
          confidence: score.margin,
          scoreType: 'dtw_distance_margin_not_probability',
          audioTimeRange: { startMs: 0, endMs: features.durationMs },
          coverage: 'whole_ayah',
          distance: {
            correctTemplate: score.correctDistance,
            labelledErrorTemplate: score.errorDistance
          }
        });
      });

      return {
        available: true,
        target: { surah: TARGET.surah, ayah: TARGET.ayah, reading: TARGET.reading },
        candidates: candidates,
        uncalibratedRules: uncalibratedRules,
        note: 'Experimental whole-ayah template comparison; not a confirmed tajweed verdict.'
      };
    }

    function predict(features, target) {
      return predictWithState(features, target, {
        trained: trained,
        correctTemplates: correctTemplates,
        errorTemplates: errorTemplates,
        ruleCalibration: ruleCalibration
      });
    }

    function asLocalModel() {
      if (!trained) {
        throw makeError('model_not_trained', 'Fit the one-ayah model before attaching it to the local engine.');
      }
      var state = {
        trained: trained,
        correctTemplates: correctTemplates,
        errorTemplates: errorTemplates,
        ruleCalibration: ruleCalibration
      };
      var calibrationRules = {};
      Object.keys(state.ruleCalibration).forEach(function (ruleId) {
        var entry = state.ruleCalibration[ruleId];
        if (entry.status === 'experimental' && isNumber(entry.threshold)) {
          calibrationRules[ruleId] = { status: 'experimental', threshold: entry.threshold };
        }
      });
      if (Object.keys(calibrationRules).length === 0) {
        throw makeError('uncalibrated_model', 'At least one rule needs independent, separable calibration before attachment.');
      }
      var attachedGeneration = modelGeneration;
      var model = {
        manifest: {
          schemaVersion: 'ste-local-model/v1',
          modelId: MODEL_ID,
          version: '0.1.0',
          origin: 'project',
          execution: 'in_process',
          networkAccess: false
        },
        calibration: { rules: calibrationRules },
        infer: function (input) {
          // Do not pair updated weights with a stale calibration snapshot.
          if (modelGeneration !== attachedGeneration) {
            return { candidates: [], unavailable: true, reason: 'The fitted model changed after attachment.' };
          }
          var result = predictWithState(input && input.features, input && input.target, state);
          return { candidates: result.available ? result.candidates : [] };
        }
      };
      return model;
    }

    return {
      modelSchema: MODEL_SCHEMA,
      target: { surah: TARGET.surah, ayah: TARGET.ayah, reading: TARGET.reading },
      fit: fit,
      predict: predict,
      asLocalModel: asLocalModel,
      getStatus: function () {
        return {
          modelId: MODEL_ID,
          target: { surah: TARGET.surah, ayah: TARGET.ayah, reading: TARGET.reading },
          trained: trained,
          inferenceAvailable: trained && Object.keys(ruleCalibration).some(function (ruleId) {
            return ruleCalibration[ruleId].status === 'experimental' && isNumber(ruleCalibration[ruleId].threshold);
          }),
          trainingExampleCount: trainingExampleCount,
          trainingSpeakerCount: trainingSpeakerCount,
          ruleCalibration: getCalibrationSummary()
        };
      },
      reset: function () {
        correctTemplates = [];
        errorTemplates = Object.create(null);
        ruleCalibration = Object.create(null);
        trained = false;
        modelGeneration++;
        trainingSpeakerCount = 0;
        trainingExampleCount = 0;
        return { reset: true };
      }
    };
  }

  return {
    createModel: createModel,
    MODEL_ID: MODEL_ID,
    MODEL_SCHEMA: MODEL_SCHEMA,
    FEATURE_SCHEMA: FEATURE_SCHEMA,
    TARGET: TARGET,
    dtwDistance: dtwDistance,
    compareWithReferences: compareWithReferences
  };
});
