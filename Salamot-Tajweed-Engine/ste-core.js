/*!
 * Salamot Tajweed Engine (STE) — Core Controller
 * Version: 0.1.0 (Phase 1)
 * License: see README.md
 *
 * This file is dependency-free and must stay that way: it has to run inside
 * Android WebView / HopWeb, on GitHub Pages, and in plain Node (for tests).
 *
 * DESIGN RULES BAKED INTO THIS FILE
 *  1. The engine never claims a tajweed mistake on the strength of an AI
 *     confidence number alone. Every `possible_issue` passes an evidence gate
 *     (see EVIDENCE POLICY below) and is downgraded to `uncertain` when the
 *     evidence is not sufficient. Downgrades are recorded, never hidden.
 *  2. No scoring exists in Phase 1. `score` is `null` and `scoreStatus` is
 *     `not_available` until an expert-verified scoring model exists.
 *  3. Demo observations are quarantined: they are stored and displayed, but
 *     they are labelled and excluded from assessed totals.
 *  4. Any module that is not implemented reports `not_supported` /
 *     `unverified`. Nothing is presented as finished when it is not.
 */
(function (root, factory) {
  'use strict';
  var lib = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = lib;
  }
  if (root) {
    root.SalamotTajweedEngine = lib;
    root.STE = root.STE || {};
    root.STE.core = lib;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Constants
   * ------------------------------------------------------------------ */

  var ENGINE_ID = 'salamot-tajweed-engine';
  var VERSION = '0.1.0';
  var BUILD = 'phase-1';
  var SCHEMA_VERSION = 'ste-report/v1';

  var OBSERVATION_STATUS = Object.freeze({
    MATCH: 'match',
    UNCERTAIN: 'uncertain',
    POSSIBLE_ISSUE: 'possible_issue'
  });

  var OBSERVATION_SOURCE = Object.freeze({
    AI_MODEL: 'ai_model',
    RULE_ENGINE: 'rule_engine',
    MANUAL: 'manual'
  });

  var MODULE_STATUS = Object.freeze({
    READY: 'ready',
    BLOCKED: 'blocked',        // a declared dependency is not registered
    INVALID: 'invalid',
    ERROR: 'error'
  });

  /**
   * Validation status of a tajweed rule / module. Mirrors the vocabulary in
   * STE's project-owned local-model calibration data ("validated",
   * "experimental", "unverified", "off") plus STE's own additions.
   */
  var VALIDATION_STATUS = Object.freeze({
    VALIDATED: 'validated',
    EXPERIMENTAL: 'experimental',
    UNVERIFIED: 'unverified',
    NOT_SUPPORTED: 'not_supported',
    RUNTIME_DETERMINED: 'runtime_determined'
  });

  var EVENTS = Object.freeze({
    ENGINE_READY: 'engine:ready',
    MODULE_REGISTERED: 'module:registered',
    MODULE_REJECTED: 'module:rejected',
    SESSION_STARTED: 'session:started',
    SESSION_FINISHED: 'session:finished',
    SESSION_RESET: 'session:reset',
    OBSERVATION_ADDED: 'observation:added',
    OBSERVATION_DOWNGRADED: 'observation:downgraded',
    OBSERVATION_REJECTED: 'observation:rejected',
    ERROR: 'error'
  });

  /**
   * The Kufi verse counts used by the Hafs 'an Asim standard mushaf
   * (114 surahs, 6236 verses). This table is the engine's *validation* source of
   * truth for "is this ayah real?". `data/quran-reference.json` carries the same
   * numbers and a test asserts the two never drift apart.
   *
   * PROVENANCE: standard Kufi count. It is metadata (counts only, no Quran
   * text), so nothing here is guessed scripture. Phase 2 must replace this with
   * a licensed, published dataset (see docs/REPOSITORY-AUDIT.md).
   */
  var AYAH_COUNTS = Object.freeze([
    7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128,
    111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73,
    54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60,
    49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52, 44,
    28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30,
    20, 15, 21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4,
    5, 6
  ]);

  var QURAN_META = Object.freeze({
    totalSurahs: 114,
    totalAyahs: 6236,
    ayahCounts: AYAH_COUNTS
  });

  /**
   * Default evidence policy. A `possible_issue` may only survive this gate.
   * Phase 1 deliberately contains NO rule with `validation_status: "validated"`,
   * therefore every real (non-demo) `possible_issue` is downgraded to
   * `uncertain` today. That is the intended, honest state — not a bug.
   */
  var DEFAULT_EVIDENCE_POLICY = Object.freeze({
    policyVersion: 'evidence-policy-v1',
    /** Minimum AI confidence for an AI-sourced issue claim. */
    minAiConfidenceForIssue: 0.9,
    /** Number of *independent* evidence sources required for an issue claim. */
    requiredEvidenceSources: 2,
    /** A human verifier may raise an issue alone (teacher authority). */
    allowManualAlone: false,
    /** AI-sourced claims must point at a concrete slice of audio. */
    requireAudioRangeForAI: true,
    /** Anything shorter than this cannot support an issue claim. */
    minAudioRangeMs: 60,
    /** Only expert-validated rules may back an issue claim. */
    allowedRuleValidationStatuses: Object.freeze([VALIDATION_STATUS.VALIDATED]),
    /** A claim about a rule we cannot verify is never anything but uncertain. */
    treatUnsupportedRulesAsUncertain: true
  });

  var DOWNGRADE_REASONS = Object.freeze({
    INSUFFICIENT_SOURCES: 'insufficient_independent_sources',
    LOW_AI_CONFIDENCE: 'ai_confidence_below_threshold',
    MISSING_AUDIO_RANGE: 'missing_audio_time_range',
    AUDIO_RANGE_TOO_SHORT: 'audio_time_range_too_short',
    UNKNOWN_RULE: 'unknown_rule_id',
    RULE_CATALOG_UNAVAILABLE: 'rule_catalog_unavailable',
    RULE_NOT_VALIDATED: 'rule_not_validated',
    RULE_NOT_SUPPORTED: 'rule_not_supported',
    DEMO_OBSERVATION: 'demo_observation',
    MISSING_VERIFIER: 'manual_observation_without_verifier'
  });

  /* ------------------------------------------------------------------ *
   * Errors
   * ------------------------------------------------------------------ */

  /** Thrown for every rejected input. Carries a stable machine-readable code. */
  function STEValidationError(code, message, details) {
    var err = Error.call(this, message);
    this.name = 'STEValidationError';
    this.message = message;
    this.code = code;
    this.details = details || null;
    this.stack = err.stack;
  }
  STEValidationError.prototype = Object.create(Error.prototype);
  STEValidationError.prototype.constructor = STEValidationError;

  function STEStateError(code, message, details) {
    STEValidationError.call(this, code, message, details);
    this.name = 'STEStateError';
  }
  STEStateError.prototype = Object.create(STEValidationError.prototype);
  STEStateError.prototype.constructor = STEStateError;

  /* ------------------------------------------------------------------ *
   * Small utilities
   * ------------------------------------------------------------------ */

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function isInteger(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  }

  function isNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function isNonEmptyString(v) {
    return typeof v === 'string' && v.trim().length > 0;
  }

  function clone(v) {
    if (v === undefined || v === null || typeof v !== 'object') return v;
    if (typeof structuredClone === 'function') {
      try { return structuredClone(v); } catch (e) { /* fall through */ }
    }
    return JSON.parse(JSON.stringify(v));
  }

  function unique(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (out.indexOf(arr[i]) === -1) out.push(arr[i]);
    }
    return out;
  }

  function pickPolicy(overrides) {
    var policy = {};
    for (var k in DEFAULT_EVIDENCE_POLICY) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_EVIDENCE_POLICY, k)) {
        policy[k] = DEFAULT_EVIDENCE_POLICY[k];
      }
    }
    if (!isPlainObject(overrides)) return policy;

    for (var key in overrides) {
      if (!Object.prototype.hasOwnProperty.call(overrides, key)) continue;
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_EVIDENCE_POLICY, key)) {
        throw new STEValidationError(
          'unknown_policy_key',
          'Unknown evidence-policy key: ' + key,
          { key: key }
        );
      }
      policy[key] = overrides[key];
    }

    if (!isNumber(policy.minAiConfidenceForIssue) ||
        policy.minAiConfidenceForIssue < 0 || policy.minAiConfidenceForIssue > 1) {
      throw new STEValidationError(
        'invalid_policy',
        'minAiConfidenceForIssue must be a number between 0 and 1.',
        { field: 'minAiConfidenceForIssue' }
      );
    }
    if (!isInteger(policy.requiredEvidenceSources) || policy.requiredEvidenceSources < 1) {
      throw new STEValidationError(
        'invalid_policy',
        'requiredEvidenceSources must be an integer >= 1.',
        { field: 'requiredEvidenceSources' }
      );
    }
    if (!Array.isArray(policy.allowedRuleValidationStatuses) ||
        policy.allowedRuleValidationStatuses.length === 0) {
      throw new STEValidationError(
        'invalid_policy',
        'allowedRuleValidationStatuses must be a non-empty array.',
        { field: 'allowedRuleValidationStatuses' }
      );
    }
    policy.allowedRuleValidationStatuses = Object.freeze(
      policy.allowedRuleValidationStatuses.slice()
    );
    return Object.freeze(policy);
  }

  /* ------------------------------------------------------------------ *
   * Quran reference validation (metadata only — no Quran text in Phase 1)
   * ------------------------------------------------------------------ */

  function getAyahCount(surah) {
    if (!isInteger(surah) || surah < 1 || surah > QURAN_META.totalSurahs) return null;
    return AYAH_COUNTS[surah - 1];
  }

  function isValidAyah(surah, ayah) {
    var count = getAyahCount(surah);
    if (count === null) return false;
    return isInteger(ayah) && ayah >= 1 && ayah <= count;
  }

  /* ------------------------------------------------------------------ *
   * Evidence gate (pure). Exported as STE.evidence for reuse + testing.
   * ------------------------------------------------------------------ */

  /**
   * Decide the *reported* status of one observation.
   *
   * @param {object} input  {rawStatus, source, aiConfidence, audioTimeRange,
   *                         ruleId, corroboration, demo, verifier}
   * @param {object} policy resolved evidence policy
   * @param {object} [ctx]  {ruleResolver?: fn(ruleId) -> rule|null}
   * @returns {{status, downgraded, reasons: string[], flags: string[],
   *            sources: string[], rule: object|null}}
   */
  function evaluateEvidence(input, policy, ctx) {
    ctx = ctx || {};
    policy = policy || DEFAULT_EVIDENCE_POLICY;

    var rawStatus = input.rawStatus;
    var reasons = [];
    var flags = [];
    var sources = [input.source];
    if (Array.isArray(input.corroboration)) {
      sources = sources.concat(input.corroboration);
    }
    sources = unique(sources);

    var rule = null;
    if (isNonEmptyString(input.ruleId)) {
      if (typeof ctx.ruleResolver === 'function') {
        rule = ctx.ruleResolver(input.ruleId) || null;
        if (!rule) {
          flags.push(DOWNGRADE_REASONS.UNKNOWN_RULE);
        }
      } else {
        flags.push(DOWNGRADE_REASONS.RULE_CATALOG_UNAVAILABLE);
      }
    }

    function result(status, downgraded) {
      return {
        status: status,
        rawStatus: rawStatus,
        downgraded: !!downgraded,
        reasons: reasons,
        flags: unique(flags),
        sources: sources,
        rule: rule
      };
    }

    // `match` and `uncertain` are safe by construction; they never assert a
    // mistake. We only refuse to call something a `match` when the rule behind
    // it is known to be unverifiable.
    if (rawStatus !== OBSERVATION_STATUS.POSSIBLE_ISSUE) {
      if (rawStatus === OBSERVATION_STATUS.MATCH && rule) {
        var ruleStatusForMatch = rule.validation_status;
        if (ruleStatusForMatch === VALIDATION_STATUS.NOT_SUPPORTED) {
          reasons.push(DOWNGRADE_REASONS.RULE_NOT_SUPPORTED);
          return result(OBSERVATION_STATUS.UNCERTAIN, true);
        }
      }
      return result(rawStatus, false);
    }

    /* ---- rawStatus === possible_issue : the gate ------ */

    if (input.demo) {
      reasons.push(DOWNGRADE_REASONS.DEMO_OBSERVATION);
    }

    if (sources.length < policy.requiredEvidenceSources) {
      var manualException = policy.allowManualAlone &&
        input.source === OBSERVATION_SOURCE.MANUAL &&
        isNonEmptyString(input.verifier);
      if (!manualException) {
        reasons.push(DOWNGRADE_REASONS.INSUFFICIENT_SOURCES);
      }
    }

    if (input.source === OBSERVATION_SOURCE.MANUAL && !isNonEmptyString(input.verifier)) {
      reasons.push(DOWNGRADE_REASONS.MISSING_VERIFIER);
    }

    if (input.source === OBSERVATION_SOURCE.AI_MODEL) {
      if (!isNumber(input.aiConfidence)) {
        reasons.push(DOWNGRADE_REASONS.LOW_AI_CONFIDENCE);
      } else if (input.aiConfidence < policy.minAiConfidenceForIssue) {
        reasons.push(DOWNGRADE_REASONS.LOW_AI_CONFIDENCE);
      }
      if (policy.requireAudioRangeForAI) {
        if (!isPlainObject(input.audioTimeRange) ||
            !isNumber(input.audioTimeRange.startMs) ||
            !isNumber(input.audioTimeRange.endMs)) {
          reasons.push(DOWNGRADE_REASONS.MISSING_AUDIO_RANGE);
        }
      }
    }

    if (isPlainObject(input.audioTimeRange) &&
        isNumber(input.audioTimeRange.startMs) &&
        isNumber(input.audioTimeRange.endMs)) {
      var span = input.audioTimeRange.endMs - input.audioTimeRange.startMs;
      if (span < policy.minAudioRangeMs) {
        reasons.push(DOWNGRADE_REASONS.AUDIO_RANGE_TOO_SHORT);
      }
    }

    // Rule-level authority
    if (isNonEmptyString(input.ruleId)) {
      if (!rule && typeof ctx.ruleResolver === 'function') {
        reasons.push(DOWNGRADE_REASONS.UNKNOWN_RULE);
      } else if (!rule && typeof ctx.ruleResolver !== 'function') {
        // No catalog to consult: we cannot attribute the claim to a rule.
        reasons.push(DOWNGRADE_REASONS.RULE_CATALOG_UNAVAILABLE);
      } else if (rule) {
        if (rule.validation_status === VALIDATION_STATUS.NOT_SUPPORTED) {
          reasons.push(DOWNGRADE_REASONS.RULE_NOT_SUPPORTED);
        } else if (policy.allowedRuleValidationStatuses.indexOf(rule.validation_status) === -1) {
          reasons.push(DOWNGRADE_REASONS.RULE_NOT_VALIDATED);
        }
      }
    } else {
      reasons.push(DOWNGRADE_REASONS.UNKNOWN_RULE);
    }

    reasons = unique(reasons);

    if (reasons.length > 0) {
      return result(OBSERVATION_STATUS.UNCERTAIN, true);
    }
    return result(OBSERVATION_STATUS.POSSIBLE_ISSUE, false);
  }

  /* ------------------------------------------------------------------ *
   * Observation validation + normalisation
   * ------------------------------------------------------------------ */

  function validateObservation(raw) {
    var errors = [];
    function fail(field, code, message) {
      errors.push({ field: field, code: code, message: message });
    }

    if (!isPlainObject(raw)) {
      return {
        ok: false,
        errors: [{ field: '', code: 'invalid_observation', message: 'Observation must be a plain object.' }]
      };
    }

    if (Object.prototype.hasOwnProperty.call(raw, 'status') &&
        [OBSERVATION_STATUS.MATCH, OBSERVATION_STATUS.UNCERTAIN, OBSERVATION_STATUS.POSSIBLE_ISSUE]
          .indexOf(raw.status) === -1) {
      fail('status', 'invalid_status',
        'status must be one of: match, uncertain, possible_issue.');
    }
    if (!raw.status) fail('status', 'missing_status', 'status is required.');

    if ([OBSERVATION_SOURCE.AI_MODEL, OBSERVATION_SOURCE.RULE_ENGINE, OBSERVATION_SOURCE.MANUAL]
      .indexOf(raw.source) === -1) {
      fail('source', 'invalid_source',
        'source must be one of: ai_model, rule_engine, manual.');
    }

    var ayahCount = getAyahCount(raw.surah);
    if (ayahCount === null) {
      fail('surah', 'invalid_surah',
        'surah must be an integer between 1 and 114.');
    }
    if (ayahCount !== null) {
      if (!isValidAyah(raw.surah, raw.ayah)) {
        fail('ayah', 'invalid_ayah',
          'ayah must be an integer between 1 and ' + ayahCount +
          ' for surah ' + raw.surah + '.');
      }
    } else if (!isInteger(raw.ayah) || raw.ayah < 1) {
      // The surah is unknown, so no upper bound applies — but an ayah number of
      // zero, a negative or a non-integer is wrong regardless. Report every
      // problem at once instead of stopping at the first.
      fail('ayah', 'invalid_ayah',
        'ayah must be a positive integer.');
    }

    if (raw.wordIndex !== undefined && raw.wordIndex !== null &&
        (!isInteger(raw.wordIndex) || raw.wordIndex < 1)) {
      fail('wordIndex', 'invalid_word_index',
        'wordIndex must be a positive integer (1-based) when provided.');
    }

    if (raw.phonemeIndex !== undefined && raw.phonemeIndex !== null &&
        (!isInteger(raw.phonemeIndex) || raw.phonemeIndex < 0)) {
      fail('phonemeIndex', 'invalid_phoneme_index',
        'phonemeIndex must be a non-negative integer when provided.');
    }

    if (raw.ruleId !== undefined && raw.ruleId !== null && !isNonEmptyString(raw.ruleId)) {
      fail('ruleId', 'invalid_rule_id', 'ruleId must be a non-empty string when provided.');
    }

    if (raw.aiConfidence !== undefined && raw.aiConfidence !== null) {
      if (!isNumber(raw.aiConfidence) || raw.aiConfidence < 0 || raw.aiConfidence > 1) {
        fail('aiConfidence', 'invalid_confidence',
          'aiConfidence must be a number between 0 and 1 (or null).');
      }
    }

    if (raw.audioTimeRange !== undefined && raw.audioTimeRange !== null) {
      var r = raw.audioTimeRange;
      if (!isPlainObject(r)) {
        fail('audioTimeRange', 'invalid_audio_range',
          'audioTimeRange must be an object {startMs, endMs}.');
      } else {
        if (!isNumber(r.startMs) || r.startMs < 0) {
          fail('audioTimeRange.startMs', 'invalid_audio_range',
            'audioTimeRange.startMs must be a number >= 0.');
        }
        if (!isNumber(r.endMs)) {
          fail('audioTimeRange.endMs', 'invalid_audio_range',
            'audioTimeRange.endMs must be a number.');
        }
        if (isNumber(r.startMs) && isNumber(r.endMs) && r.endMs <= r.startMs) {
          fail('audioTimeRange.endMs', 'invalid_audio_range',
            'audioTimeRange.endMs must be greater than startMs.');
        }
      }
    }

    if (raw.explanation !== undefined && raw.explanation !== null &&
        typeof raw.explanation !== 'string' && !isPlainObject(raw.explanation)) {
      fail('explanation', 'invalid_explanation',
        'explanation must be a string or an object {bn, en}.');
    }

    if (raw.corroboration !== undefined && raw.corroboration !== null) {
      if (!Array.isArray(raw.corroboration)) {
        fail('corroboration', 'invalid_corroboration', 'corroboration must be an array of sources.');
      } else {
        for (var i = 0; i < raw.corroboration.length; i++) {
          if ([OBSERVATION_SOURCE.AI_MODEL, OBSERVATION_SOURCE.RULE_ENGINE, OBSERVATION_SOURCE.MANUAL]
            .indexOf(raw.corroboration[i]) === -1) {
            fail('corroboration', 'invalid_corroboration',
              'corroboration entries must be one of: ai_model, rule_engine, manual.');
          }
        }
      }
    }

    if (raw.demo !== undefined && raw.demo !== null && typeof raw.demo !== 'boolean') {
      fail('demo', 'invalid_demo_flag', 'demo must be a boolean when provided.');
    }

    return { ok: errors.length === 0, errors: errors };
  }

    function normaliseObservation(raw, session, engine) {
      var decision = evaluateEvidence({
        rawStatus: raw.status,
        source: raw.source,
        aiConfidence: isNumber(raw.aiConfidence) ? raw.aiConfidence : null,
        audioTimeRange: isPlainObject(raw.audioTimeRange) ? raw.audioTimeRange : null,
        ruleId: isNonEmptyString(raw.ruleId) ? raw.ruleId : null,
        corroboration: Array.isArray(raw.corroboration) ? raw.corroboration : [],
        demo: raw.demo === true,
        verifier: raw.verifier || null
      }, engine.getEvidencePolicy(), { ruleResolver: engine._resolveRule });

    var explanation = raw.explanation;
    if (typeof explanation === 'string') explanation = { bn: explanation, en: null };
    if (!isPlainObject(explanation)) explanation = { bn: null, en: null };

    return {
      observationId: engine._newId('obs'),
      sessionId: session.id,
      status: decision.status,
      rawStatus: raw.status,
      source: raw.source,
      surah: raw.surah,
      ayah: raw.ayah,
      wordIndex: raw.wordIndex === undefined ? null : raw.wordIndex,
      phonemeIndex: raw.phonemeIndex === undefined ? null : raw.phonemeIndex,
      ruleId: raw.ruleId || null,
      ruleName: decision.rule ? decision.rule.rule_name || null : null,
      ruleValidationStatus: decision.rule ? decision.rule.validation_status || null : null,
      audioTimeRange: isPlainObject(raw.audioTimeRange)
        ? { startMs: raw.audioTimeRange.startMs, endMs: raw.audioTimeRange.endMs }
        : null,
      aiConfidence: isNumber(raw.aiConfidence) ? raw.aiConfidence : null,
      evidence: {
        policyVersion: engine.getEvidencePolicy().policyVersion,
        sources: decision.sources,
        flags: decision.flags,
        downgraded: decision.downgraded,
        reasons: decision.reasons
      },
      analysisStatus: raw.demo === true ? 'demo' : 'evidence_checked',
      demo: raw.demo === true,
      verifier: raw.verifier || null,
      explanation: { bn: explanation.bn || null, en: explanation.en || null },
      createdAt: engine._now()
    };
  }

  /* ------------------------------------------------------------------ *
   * Report assembly
   * ------------------------------------------------------------------ */

  var KNOWN_LIMITATIONS = Object.freeze([
    'No tajweed rule is expert-validated yet, so no real observation can reach status "possible_issue" in Phase 1.',
    'No Arabic phoneme analysis is implemented (Phase 6).',
    'The one-reader console can temporarily compare local audio to personal references, but microphone/file audio is not connected to a trained rule-specific recitation model; no Tajweed error verdict is made.',
    'No Quran text, word segmentation or phoneme mapping is bundled. Only surah/ayah metadata is present (Phase 2).',
    'The project-owned local inference pipeline is implemented, but no trained model or calibrated dataset is attached; voice analysis is unavailable.',
    'Scoring is disabled by design until an expert-verified scoring method exists.'
  ]);

  function buildSessionReport(session, engine) {
    var observations = session.observations;
    var assessed = observations.filter(function (o) { return !o.demo; });
    var demo = observations.filter(function (o) { return o.demo; });

    function tally(list, key) {
      var out = { match: 0, uncertain: 0, possible_issue: 0 };
      for (var i = 0; i < list.length; i++) {
        if (out[list[i][key]] !== undefined) out[list[i][key]] += 1;
      }
      return out;
    }

    function sourceTally(list) {
      var out = { ai_model: 0, rule_engine: 0, manual: 0 };
      for (var i = 0; i < list.length; i++) {
        if (out[list[i].source] !== undefined) out[list[i].source] += 1;
      }
      return out;
    }

    var downgraded = observations.filter(function (o) { return o.evidence.downgraded; });

    var dataClassification = assessed.length === 0
      ? (demo.length === 0 ? 'empty' : 'demo_only')
      : (demo.length === 0 ? 'real' : 'mixed');

    return {
      schemaVersion: SCHEMA_VERSION,
      reportId: engine._newId('report'),
      engineId: ENGINE_ID,
      engineVersion: VERSION,
      engineBuild: BUILD,
      sessionId: session.id,
      sessionLabel: session.label || null,
      generatedAt: engine._now(),
      sessionDurationMs: session.endedAt && session.startedAt
        ? session.endedAt - session.startedAt
        : null,
      target: clone(session.target),
      dataClassification: dataClassification,
      isDemoData: dataClassification === 'demo_only' || dataClassification === 'mixed',
      demoNotice: demo.length > 0
        ? 'Some or all observations are DEMO data. They are excluded from assessed totals and are not a real recitation evaluation.'
        : null,
      summary: {
        totalObservations: observations.length,
        assessedObservations: assessed.length,
        demoObservations: demo.length,
        byStatus: tally(assessed, 'status'),
        byStatusIncludingDemo: tally(observations, 'status'),
        bySourceAssessed: sourceTally(assessed),
        downgradedToUncertain: downgraded.length,
        assessmentStatus: assessed.length === 0 ? 'insufficient_data' : 'provisional'
      },
      score: null,
      scoreStatus: 'not_available',
      scoreNote:
        'No scoring system exists in Phase 1. A numeric score requires an expert-verified ' +
        'method; until then STE reports evidence, never a grade.',
      observations: clone(observations),
      demoObservations: clone(demo),
      limitations: KNOWN_LIMITATIONS.slice(),
      disclaimer:
        'Automatic tajweed feedback can be wrong and does not replace a qualified teacher. ' +
        'Nothing in this report is a religious ruling on any recitation.',
      evidencePolicy: clone(engine.getEvidencePolicy()),
      moduleStatus: engine.getModules().map(function (m) {
        return { name: m.name, version: m.version, status: m.status, validationStatus: m.validationStatus };
      })
    };
  }

  /* ------------------------------------------------------------------ *
   * Engine factory
   * ------------------------------------------------------------------ */

  var moduleCounter = 0;
  var sessionCounter = 0;

  function create(options) {
    options = options || {};
    if (!isPlainObject(options)) {
      throw new STEValidationError('invalid_options', 'create(options) expects an object.');
    }

    var policy = pickPolicy(options.evidencePolicy);
    var clock = typeof options.now === 'function' ? options.now : function () { return Date.now(); };

    var state = {
      modules: {},
      moduleOrder: [],
      listeners: {},
      activeSession: null,
      lastReport: null,
      history: [],
      eventCount: 0,
      createdAt: clock(),
      destroyed: false
    };

    function emit(eventName, payload) {
      state.eventCount += 1;
      var handlers = state.listeners[eventName];
      if (!handlers || handlers.length === 0) return;
      handlers = handlers.slice();
      for (var i = 0; i < handlers.length; i++) {
        try {
          handlers[i](clone(payload));
        } catch (err) {
          // A broken listener must never break the engine. Report it on `error`
          // unless we are already handling `error`.
          if (eventName !== EVENTS.ERROR) {
            emit(EVENTS.ERROR, {
              scope: 'listener',
              event: eventName,
              message: err && err.message ? err.message : String(err)
            });
          }
        }
      }
    }

    function newId(prefix) {
      if (typeof options.idFactory === 'function') return options.idFactory(prefix);
      if (prefix === 'session') {
        sessionCounter += 1;
        return prefix + '-' + state.createdAt.toString(36) + '-' + sessionCounter;
      }
      moduleCounter += 1;
      return prefix + '-' + state.createdAt.toString(36) + '-' + moduleCounter +
        '-' + Math.random().toString(36).slice(2, 8);
    }

    function moduleStatus(entry) {
      if (entry.error) return MODULE_STATUS.ERROR;
      for (var i = 0; i < entry.requires.length; i++) {
        if (!state.modules[entry.requires[i]]) return MODULE_STATUS.BLOCKED;
      }
      return MODULE_STATUS.READY;
    }

    function publicModule(entry) {
      return {
        name: entry.name,
        version: entry.version,
        phase: entry.phase,
        kind: entry.kind,
        status: moduleStatus(entry),
        validationStatus: entry.validationStatus,
        capabilities: entry.capabilities.slice(),
        requires: entry.requires.slice(),
        missingDependencies: entry.requires.filter(function (r) { return !state.modules[r]; }),
        hasApi: !!entry.api,
        registeredAt: entry.registeredAt
      };
    }

    var engine = {
      /* ---------------- identity ---------------- */
      id: ENGINE_ID,
      build: BUILD,
      OBSERVATION_STATUS: OBSERVATION_STATUS,
      OBSERVATION_SOURCE: OBSERVATION_SOURCE,
      MODULE_STATUS: MODULE_STATUS,
      VALIDATION_STATUS: VALIDATION_STATUS,
      EVENTS: EVENTS,
      QURAN_META: QURAN_META,

      /* ---------------- introspection ---------------- */
      getVersion: function () {
        return { engineId: ENGINE_ID, version: VERSION, build: BUILD, schemaVersion: SCHEMA_VERSION };
      },

      getStatus: function () {
        return {
          initialized: true,
          engineId: ENGINE_ID,
          version: VERSION,
          build: BUILD,
          createdAt: state.createdAt,
          moduleCount: state.moduleOrder.length,
          readyModuleCount: state.moduleOrder.filter(function (n) {
            return moduleStatus(state.modules[n]) === MODULE_STATUS.READY;
          }).length,
          activeSessionId: state.activeSession ? state.activeSession.id : null,
          completedSessions: state.history.length,
          eventCount: state.eventCount,
          scoreStatus: 'not_available'
        };
      },

      getEvidencePolicy: function () {
        return policy;
      },

      getAyahCount: getAyahCount,
      isValidAyah: isValidAyah,

      /* ---------------- modules ---------------- */
      registerModule: function (definition) {
        if (!isPlainObject(definition)) {
          throw new STEValidationError('invalid_module', 'Module definition must be an object.');
        }
        if (!isNonEmptyString(definition.name)) {
          throw new STEValidationError('invalid_module', 'Module needs a non-empty string `name`.');
        }
        if (!/^[a-z][a-z0-9._-]*$/i.test(definition.name)) {
          throw new STEValidationError('invalid_module',
            'Module name may contain letters, digits, dot, dash and underscore only.',
            { name: definition.name });
        }
        if (!isNonEmptyString(definition.version)) {
          throw new STEValidationError('invalid_module', 'Module needs a non-empty string `version`.');
        }
        if (definition.api !== undefined && !isPlainObject(definition.api)) {
          throw new STEValidationError('invalid_module', 'Module `api` must be an object.', {
            name: definition.name
          });
        }
        if (definition.requires !== undefined && !Array.isArray(definition.requires)) {
          throw new STEValidationError('invalid_module', 'Module `requires` must be an array.', {
            name: definition.name
          });
        }
        if (definition.capabilities !== undefined && !Array.isArray(definition.capabilities)) {
          throw new STEValidationError('invalid_module', 'Module `capabilities` must be an array.', {
            name: definition.name
          });
        }
        if (definition.validationStatus !== undefined &&
            Object.keys(VALIDATION_STATUS).map(function (k) { return VALIDATION_STATUS[k]; })
              .indexOf(definition.validationStatus) === -1) {
          throw new STEValidationError('invalid_module',
            'Module `validationStatus` is not a recognised value.',
            { value: definition.validationStatus });
        }

        if (state.modules[definition.name]) {
          var dupErr = new STEValidationError('duplicate_module',
            'A module named "' + definition.name + '" is already registered.',
            { name: definition.name });
          emit(EVENTS.MODULE_REJECTED, { name: definition.name, code: dupErr.code, message: dupErr.message });
          throw dupErr;
        }

        if (typeof definition.validate === 'function') {
          var verdict;
          try {
            verdict = definition.validate();
          } catch (err) {
            verdict = (err && err.message) || 'validation threw';
          }
          if (verdict !== true && verdict !== undefined) {
            var vErr = new STEValidationError('module_failed_validation',
              'Module "' + definition.name + '" failed self-validation: ' +
              (typeof verdict === 'string' ? verdict : 'unknown reason'),
              { name: definition.name, reason: verdict });
            emit(EVENTS.MODULE_REJECTED, { name: definition.name, code: vErr.code, message: vErr.message });
            throw vErr;
          }
        }

        var entry = {
          name: definition.name,
          version: definition.version,
          phase: isInteger(definition.phase) ? definition.phase : null,
          kind: isNonEmptyString(definition.kind) ? definition.kind : 'module',
          validationStatus: definition.validationStatus || VALIDATION_STATUS.UNVERIFIED,
          capabilities: (definition.capabilities || []).slice(),
          requires: (definition.requires || []).slice(),
          api: definition.api || {},
          registeredAt: clock(),
          error: null
        };

        state.modules[entry.name] = entry;
        state.moduleOrder.push(entry.name);
        var published = publicModule(entry);
        emit(EVENTS.MODULE_REGISTERED, published);
        return published;
      },

      getModule: function (name) {
        var entry = state.modules[name];
        if (!entry) return null;
        var pub = publicModule(entry);
        pub.api = entry.api;
        return pub;
      },

      getModules: function () {
        return state.moduleOrder.map(function (n) { return publicModule(state.modules[n]); });
      },

      getModuleStatus: function (name) {
        var entry = state.modules[name];
        return entry ? moduleStatus(entry) : null;
      },

      hasModule: function (name) {
        return !!state.modules[name];
      },

      setModuleError: function (name, message) {
        var entry = state.modules[name];
        if (!entry) {
          throw new STEValidationError('module_not_found', 'No module named "' + name + '".', { name: name });
        }
        entry.error = message || 'unknown error';
        emit(EVENTS.ERROR, { scope: 'module', module: name, message: entry.error });
        return publicModule(entry);
      },

      /* ---------------- events ---------------- */
      on: function (eventName, handler) {
        if (!isNonEmptyString(eventName)) {
          throw new STEValidationError('invalid_event', 'Event name must be a non-empty string.');
        }
        if (typeof handler !== 'function') {
          throw new STEValidationError('invalid_handler', 'Event handler must be a function.');
        }
        state.listeners[eventName] = state.listeners[eventName] || [];
        state.listeners[eventName].push(handler);
        var listeners = state.listeners[eventName];
        var unsubscribed = false;
        return function unsubscribe() {
          if (unsubscribed) return false;
          unsubscribed = true;
          var idx = listeners.indexOf(handler);
          if (idx === -1) return false;
          listeners.splice(idx, 1);
          return true;
        };
      },

      off: function (eventName, handler) {
        var handlers = state.listeners[eventName];
        if (!handlers) return false;
        var idx = handlers.indexOf(handler);
        if (idx === -1) return false;
        handlers.splice(idx, 1);
        return true;
      },

      listenerCount: function (eventName) {
        return (state.listeners[eventName] || []).length;
      },

      /* ---------------- sessions ---------------- */
      startSession: function (cfg) {
        cfg = cfg || {};
        if (!isPlainObject(cfg)) {
          throw new STEValidationError('invalid_session', 'startSession(options) expects an object.');
        }
        if (state.activeSession) {
          throw new STEStateError('session_already_active',
            'A session is already active (' + state.activeSession.id +
            '). Finish or reset it before starting another.',
            { activeSessionId: state.activeSession.id });
        }

        var ayahCount = getAyahCount(cfg.surah);
        if (ayahCount === null) {
          throw new STEValidationError('invalid_surah',
            'surah must be an integer between 1 and 114.', { field: 'surah', value: cfg.surah });
        }
        var ayahStart = cfg.ayahStart === undefined ? 1 : cfg.ayahStart;
        var ayahEnd = cfg.ayahEnd === undefined ? ayahStart : cfg.ayahEnd;
        if (!isValidAyah(cfg.surah, ayahStart)) {
          throw new STEValidationError('invalid_ayah',
            'ayahStart must be between 1 and ' + ayahCount + ' for surah ' + cfg.surah + '.',
            { field: 'ayahStart', value: ayahStart });
        }
        if (!isValidAyah(cfg.surah, ayahEnd)) {
          throw new STEValidationError('invalid_ayah',
            'ayahEnd must be between 1 and ' + ayahCount + ' for surah ' + cfg.surah + '.',
            { field: 'ayahEnd', value: ayahEnd });
        }
        if (ayahEnd < ayahStart) {
          throw new STEValidationError('invalid_ayah_range',
            'ayahEnd must be greater than or equal to ayahStart.',
            { ayahStart: ayahStart, ayahEnd: ayahEnd });
        }

        state.activeSession = {
          id: newId('session'),
          label: isNonEmptyString(cfg.label) ? cfg.label : null,
          status: 'active',
          startedAt: clock(),
          endedAt: null,
          target: { surah: cfg.surah, ayahStart: ayahStart, ayahEnd: ayahEnd },
          observations: [],
          report: null
        };

        var view = clone(state.activeSession);
        emit(EVENTS.SESSION_STARTED, view);
        return view;
      },

      getActiveSession: function () {
        return state.activeSession ? clone(state.activeSession) : null;
      },

      validateObservation: function (raw) {
        return validateObservation(raw);
      },

      addObservation: function (raw) {
        if (!state.activeSession) {
          throw new STEStateError('no_active_session',
            'addObservation requires an active session. Call startSession() first.');
        }
        var check = validateObservation(raw);
        if (!check.ok) {
          emit(EVENTS.OBSERVATION_REJECTED, { errors: clone(check.errors) });
          throw new STEValidationError(
            'invalid_observation',
            'Observation rejected: ' + check.errors.map(function (e) { return e.field + ' — ' + e.message; }).join('; '),
            { errors: check.errors }
          );
        }

        var record = normaliseObservation(raw, state.activeSession, engine);
        state.activeSession.observations.push(record);

        if (record.evidence.downgraded) {
          emit(EVENTS.OBSERVATION_DOWNGRADED, {
            observationId: record.observationId,
            rawStatus: record.rawStatus,
            status: record.status,
            reasons: record.evidence.reasons
          });
        }
        var view = clone(record);
        emit(EVENTS.OBSERVATION_ADDED, view);
        return view;
      },

      finishSession: function () {
        if (!state.activeSession) {
          throw new STEStateError('no_active_session',
            'finishSession requires an active session. Call startSession() first.');
        }
        var session = state.activeSession;
        session.endedAt = clock();

        var report = buildSessionReport(session, engine);
        // Let a registered evaluation module take over report assembly, so rule
        // cross-checks and extra limitations can be layered in without touching
        // the core.
        var evalModule = state.modules['evaluation-engine'];
        if (evalModule && evalModule.api && typeof evalModule.api.assembleReport === 'function') {
          try {
            var enriched = evalModule.api.assembleReport(clone(session), report);
            if (isPlainObject(enriched) && enriched.schemaVersion === SCHEMA_VERSION) {
              report = enriched;
            }
          } catch (err) {
            emit(EVENTS.ERROR, {
              scope: 'evaluation-engine',
              message: err && err.message ? err.message : String(err)
            });
          }
        }

        session.report = report;
        session.status = 'completed';
        state.lastReport = report;
        state.history.push({ sessionId: session.id, reportId: report.reportId, at: session.endedAt });
        if (state.history.length > 20) state.history.shift();
        state.activeSession = null;

        var view = clone(report);
        emit(EVENTS.SESSION_FINISHED, view);
        return view;
      },

      getLastReport: function () {
        return state.lastReport ? clone(state.lastReport) : null;
      },

      resetSession: function () {
        var hadSession = !!state.activeSession;
        var hadReport = !!state.lastReport;
        state.activeSession = null;
        state.lastReport = null;
        emit(EVENTS.SESSION_RESET, { hadActiveSession: hadSession, hadReport: hadReport });
        return { hadActiveSession: hadSession, hadReport: hadReport };
      },

      listSessions: function () {
        return clone(state.history);
      }
    };

    // Internals used by helpers above. Prefixed to signal "not public API".
    /**
     * Resolve a tajweed rule for the evidence gate.
     *
     * Strategy, in order:
     *   1. an explicit `ruleResolver` supplied to create() (used by tests and by
     *      embedders that keep their catalog elsewhere);
     *   2. the `tajweed-rules` module's own resolver, if that module is
     *      registered — this is the normal path and is why registering the rules
     *      module materially changes what STE is allowed to claim;
     *   3. null, which the gate treats as "no catalog": an issue claim becomes
     *      `uncertain` with reason `rule_catalog_unavailable`.
     *
     * A resolver that throws is treated as absent rather than being allowed to
     * break observation intake.
     */
    engine._resolveRule = function (ruleId) {
      if (!isNonEmptyString(ruleId)) return null;
      if (typeof options.ruleResolver === 'function') {
        try {
          var explicit = options.ruleResolver(ruleId);
          if (explicit) return explicit;
        } catch (e) { /* fall through to module resolver */ }
      }
      var rulesEntry = state.modules['tajweed-rules'];
      if (rulesEntry && rulesEntry.api && typeof rulesEntry.api.resolve === 'function') {
        try {
          return rulesEntry.api.resolve(ruleId) || null;
        } catch (e) {
          return null;
        }
      }
      return null;
    };

    engine._now = clock;
    engine._newId = newId;
    engine._options = options;
    engine._state = state;

    var readyPayload = {
      engineId: ENGINE_ID,
      version: VERSION,
      build: BUILD,
      evidencePolicyVersion: policy.policyVersion
    };
    emit(EVENTS.ENGINE_READY, readyPayload);

    // Embedders that must react to readiness cannot subscribe before create()
    // returns, so allow a one-shot hook.
    if (typeof options.onReady === 'function') {
      try {
        options.onReady(clone(readyPayload));
      } catch (err) {
        emit(EVENTS.ERROR, {
          scope: 'onReady',
          message: err && err.message ? err.message : String(err)
        });
      }
    }

    return engine;
  }

  /* ------------------------------------------------------------------ *
   * Public surface
   * ------------------------------------------------------------------ */

  return {
    create: create,
    VERSION: VERSION,
    BUILD: BUILD,
    SCHEMA_VERSION: SCHEMA_VERSION,
    ENGINE_ID: ENGINE_ID,
    EVENTS: EVENTS,
    OBSERVATION_STATUS: OBSERVATION_STATUS,
    OBSERVATION_SOURCE: OBSERVATION_SOURCE,
    MODULE_STATUS: MODULE_STATUS,
    VALIDATION_STATUS: VALIDATION_STATUS,
    DOWNGRADE_REASONS: DOWNGRADE_REASONS,
    DEFAULT_EVIDENCE_POLICY: DEFAULT_EVIDENCE_POLICY,
    QURAN_META: QURAN_META,
    KNOWN_LIMITATIONS: KNOWN_LIMITATIONS,
    STEValidationError: STEValidationError,
    STEStateError: STEStateError,
    evidence: {
      evaluate: evaluateEvidence,
      DOWNGRADE_REASONS: DOWNGRADE_REASONS
    },
    quran: {
      getAyahCount: getAyahCount,
      isValidAyah: isValidAyah,
      meta: QURAN_META
    },
    validateObservation: function (raw, policyOverrides) {
      var check = validateObservation(raw);
      if (!check.ok) return { ok: false, errors: check.errors, decision: null };
      var policy = pickPolicy(policyOverrides);
      var decision = evaluateEvidence({
        rawStatus: raw.status,
        source: raw.source,
        aiConfidence: isNumber(raw.aiConfidence) ? raw.aiConfidence : null,
        audioTimeRange: isPlainObject(raw.audioTimeRange) ? raw.audioTimeRange : null,
        ruleId: isNonEmptyString(raw.ruleId) ? raw.ruleId : null,
        corroboration: Array.isArray(raw.corroboration) ? raw.corroboration : [],
        demo: raw.demo === true,
        verifier: raw.verifier || null
      }, policy, {});
      return { ok: true, errors: [], decision: decision };
    }
  };
});
