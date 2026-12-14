/*!
 * STE module: timing-engine
 * Phase 7 groundwork. Phase 1 scope: duration arithmetic and honest refusal.
 *
 * HONESTY CONTRACT
 *  - Counting milliseconds between two timestamps is not tajweed analysis.
 *    `analyzeMadd()` therefore returns `available: false` until a model's
 *    timing head and measured thresholds are attached.
 *  - `describeUtteranceRate()` is descriptive only: it reports speech rate for a
 *    session. It is never converted into a score.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.timingEngine = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'timing-engine';

  /** Reference durations in ms for one harakah at a given tempo. */
  var HARAKAH_MS_BY_TEMPO = {
    murattal: 220,
    mujawwad: 330,
    hadr: 150
  };

  function createModule(core) {
    if (!core) throw new Error('timing-engine requires the STE core.');

    var THRESHOLD_SOURCE = 'none'; // becomes 'model_calibration' only if attached

    function analyzeMadd() {
      return {
        available: false,
        thresholdSource: THRESHOLD_SOURCE,
        reason: 'Madd measurement needs the model\'s timing_log_probs head plus a calibrated ' +
                'baseline for short-vowel spans. Neither is attached in Phase 1, so STE will ' +
                'not estimate counts from raw audio.'
      };
    }

    var api = {
      version: '0.1.0',
      phase: 7,

      getCapabilities: function () {
        return {
          durationArithmetic: true,
          maddMeasurement: false,
          thresholdSource: THRESHOLD_SOURCE,
          tempos: Object.keys(HARAKAH_MS_BY_TEMPO)
        };
      },

      getHarakahMs: function (tempo) {
        return HARAKAH_MS_BY_TEMPO[tempo] || null;
      },

      /** Pure helper — used by tests and by the report viewer. */
      durationOf: function (range) {
        if (!range || typeof range.startMs !== 'number' || typeof range.endMs !== 'number') return null;
        if (range.endMs <= range.startMs) return null;
        return range.endMs - range.startMs;
      },

      /**
       * Descriptive speech-rate summary over a list of observations.
       * NOT an evaluation: it carries no pass/fail and no score.
       */
      describeUtteranceRate: function (observations, durationMs) {
        if (!Array.isArray(observations) || !durationMs || durationMs <= 0) {
          return { available: false, reason: 'Need observations and a positive duration.' };
        }
        var spans = observations
          .map(function (o) { return api.durationOf(o.audioTimeRange); })
          .filter(function (v) { return typeof v === 'number'; });
        if (spans.length === 0) {
          return { available: false, reason: 'No observation carried an audio time range.' };
        }
        var total = spans.reduce(function (a, b) { return a + b; }, 0);
        return {
          available: true,
          descriptiveOnly: true,
          observationCount: spans.length,
          coveredSpeechMs: total,
          coveredShare: total / durationMs,
          meanSpanMs: total / spans.length,
          minSpanMs: Math.min.apply(null, spans),
          maxSpanMs: Math.max.apply(null, spans),
          note: 'Descriptive timing only. Not a tajweed judgement and not a score.'
        };
      },

      analyzeMadd: analyzeMadd,

      analyze: function () { return analyzeMadd(); },

      attachModelCalibration: function (calibration) {
        if (!calibration) {
          THRESHOLD_SOURCE = 'none';
          return { attached: false };
        }
        // Attaching calibration makes thresholds available to the *evaluation*
        // layer later, but measurement is still not implemented in Phase 1.
        THRESHOLD_SOURCE = 'model_calibration';
        return {
          attached: true,
          note: 'Calibration attached for future use. Madd measurement is still not implemented.'
        };
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 7,
      kind: 'analysis',
      validationStatus: 'unverified',
      capabilities: ['duration_arithmetic'],
      requires: [],
      api: api,
      validate: function () { return true; }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME, HARAKAH_MS_BY_TEMPO: HARAKAH_MS_BY_TEMPO };
});
