/**
 * STE core + project-owned local-engine automated test suite.
 *
 * Run:  node Salmon.../tests/run-tests.js
 * No dependencies, no network, no browser.
 *
 * Every test below maps to a requirement in the project brief (section 14) or to
 * one of STE's honesty guarantees. A test that cannot pass honestly is left
 * failing and reported — never deleted.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const Core = require(path.join(ROOT, 'ste-core.js'));
const quranRefModule = require(path.join(ROOT, 'modules', 'quran-reference.js'));
const rulesModule = require(path.join(ROOT, 'modules', 'tajweed-rules.js'));
const audioModule = require(path.join(ROOT, 'modules', 'audio-engine.js'));
const localRecitationModule = require(path.join(ROOT, 'modules', 'local-recitation-engine.js'));
const oneAyahTemplateModule = require(path.join(ROOT, 'modules', 'one-ayah-template-model.js'));
const timingModule = require(path.join(ROOT, 'modules', 'timing-engine.js'));
const evaluationModule = require(path.join(ROOT, 'modules', 'evaluation-engine.js'));
const feedbackModule = require(path.join(ROOT, 'modules', 'feedback-engine.js'));

const quranData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'quran-reference.json'), 'utf8'));
const rulesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'tajweed-rules.json'), 'utf8'));

/* ------------------------------------------------------------------ *
 * Tiny harness
 * ------------------------------------------------------------------ */

const results = [];
const pendingTests = [];
let currentGroup = 'general';

function group(name) { currentGroup = name; }

function test(name, fn) {
  const record = { group: currentGroup, name, passed: false, error: null, durationMs: 0 };
  const started = Date.now();
  results.push(record);
  try {
    const value = fn();
    if (value && typeof value.then === 'function') {
      pendingTests.push(Promise.resolve(value).then(() => {
        record.passed = true;
      }, (err) => {
        record.error = err && err.message ? String(err.message) : String(err);
      }).then(() => {
        record.durationMs = Date.now() - started;
      }));
    } else {
      record.passed = true;
      record.durationMs = Date.now() - started;
    }
  } catch (err) {
    record.error = err && err.message ? String(err.message) : String(err);
    record.durationMs = Date.now() - started;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}
function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg || 'not equal'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
function assertThrows(fn, codeOrPredicate, msg) {
  let threw = null;
  try { fn(); } catch (e) { threw = e; }
  if (!threw) throw new Error(`${msg || 'expected a throw'} — nothing was thrown`);
  if (typeof codeOrPredicate === 'string') {
    if (threw.code !== codeOrPredicate) {
      throw new Error(`${msg || 'wrong error code'}: expected "${codeOrPredicate}", got "${threw.code}" (${threw.message})`);
    }
  } else if (typeof codeOrPredicate === 'function') {
    if (!codeOrPredicate(threw)) throw new Error(`${msg || 'error did not match predicate'}: ${threw.message}`);
  }
  return threw;
}

/* ------------------------------------------------------------------ *
 * A complete, honestly-wired engine used by most tests
 * ------------------------------------------------------------------ */

function buildEngine(options) {
  const engine = Core.create(options);
  engine.registerModule(rulesModule.createModule(engine, rulesData));
  engine.registerModule(quranRefModule.createModule(engine, quranData));
  engine.registerModule(audioModule.createModule(engine));
  const rulesApi = engine.getModule('tajweed-rules').api;
  engine.registerModule(localRecitationModule.createModule(engine, { rules: rulesApi }));
  engine.registerModule(timingModule.createModule(engine));
  engine.registerModule(evaluationModule.createModule(engine, { rules: rulesApi }));
  engine.registerModule(feedbackModule.createModule(engine, {
    evaluation: engine.getModule('evaluation-engine').api
  }));
  return engine;
}

function validObservation(overrides) {
  return Object.assign({
    status: 'match',
    source: 'rule_engine',
    surah: 1,
    ayah: 2,
    wordIndex: 3,
    ruleId: 'TJW-NT-001',
    audioTimeRange: { startMs: 1200, endMs: 1500 },
    aiConfidence: 0.97,
    explanation: { bn: 'পরীক্ষামূলক', en: 'test' }
  }, overrides || {});
}

/* ================================================================== *
 * 1. Engine initialisation
 * ================================================================== */

group('Engine initialisation');

test('create() returns an engine with the expected identity', () => {
  const engine = Core.create();
  const v = engine.getVersion();
  assertEqual(v.engineId, 'salamot-tajweed-engine');
  assertEqual(v.version, '0.1.0');
  assertEqual(v.build, 'phase-1');
  assertEqual(v.schemaVersion, 'ste-report/v1');
});

test('a fresh engine reports no modules and no active session', () => {
  const engine = Core.create();
  const s = engine.getStatus();
  assertEqual(s.initialized, true);
  assertEqual(s.moduleCount, 0);
  assertEqual(s.activeSessionId, null);
  assertEqual(s.scoreStatus, 'not_available');
});

test('create() throws on a non-object argument', () => {
  assertThrows(() => Core.create('nope'), 'invalid_options');
});

test('an unknown evidence-policy key is rejected rather than ignored', () => {
  assertThrows(() => Core.create({ evidencePolicy: { nonsense: 1 } }), 'unknown_policy_key');
});

test('a bad minAiConfidenceForIssue is rejected', () => {
  assertThrows(() => Core.create({ evidencePolicy: { minAiConfidenceForIssue: 2 } }), 'invalid_policy');
});

test('engine:ready reaches embedders through the onReady hook', () => {
  // create() emits engine:ready before it returns, so a caller cannot subscribe
  // in time. The onReady option is the documented way to catch it.
  let payload = null;
  const engine = Core.create({ onReady: (p) => { payload = p; } });
  assert(payload, 'onReady was not called');
  assertEqual(payload.engineId, 'salamot-tajweed-engine');
  assertEqual(payload.evidencePolicyVersion, 'evidence-policy-v1');
  assertEqual(engine.getStatus().initialized, true);
});

test('a listener attached after create() does not retro-fire', () => {
  let fired = false;
  const engine = Core.create();
  engine.on(Core.EVENTS.ENGINE_READY, () => { fired = true; });
  assertEqual(fired, false);
});

/* ================================================================== *
 * 2. Module registration / duplicate handling / dependencies
 * ================================================================== */

group('Module registration');

test('registerModule() publishes a ready module with capabilities', () => {
  const engine = Core.create();
  const pub = engine.registerModule({
    name: 'demo-module', version: '1.0.0', capabilities: ['a', 'b'], api: {}
  });
  assertEqual(pub.name, 'demo-module');
  assertEqual(pub.status, 'ready');
  assertEqual(pub.capabilities.length, 2);
});

test('duplicate module registration is refused and emitted as module:rejected', () => {
  const engine = Core.create();
  const rejected = [];
  engine.on(Core.EVENTS.MODULE_REJECTED, (e) => rejected.push(e.name));
  engine.registerModule({ name: 'dup', version: '1.0.0' });
  assertThrows(() => engine.registerModule({ name: 'dup', version: '1.0.0' }), 'duplicate_module');
  assertEqual(rejected.length, 1);
  assertEqual(rejected[0], 'dup');
});

test('module without a version is refused', () => {
  const engine = Core.create();
  assertThrows(() => engine.registerModule({ name: 'x' }), 'invalid_module');
});

test('module with an illegal name is refused', () => {
  const engine = Core.create();
  assertThrows(() => engine.registerModule({ name: 'has space', version: '1' }), 'invalid_module');
});

test('module that fails its own validation is refused', () => {
  const engine = Core.create();
  assertThrows(() => engine.registerModule({
    name: 'broken', version: '1.0.0', validate: () => 'deliberately broken'
  }), 'module_failed_validation');
});

test('an unmet dependency marks the module blocked, not ready', () => {
  const engine = Core.create();
  const pub = engine.registerModule({ name: 'needy', version: '1.0.0', requires: ['ghost-module'] });
  assertEqual(pub.status, 'blocked');
  assertEqual(pub.missingDependencies[0], 'ghost-module');
});

test('getModule() returns null for an unknown name', () => {
  const engine = Core.create();
  assertEqual(engine.getModule('nope'), null);
});

/* ================================================================== *
 * 3. The seven real modules register and self-validate
 * ================================================================== */

group('Real module set');

test('all seven STE modules register successfully', () => {
  const engine = buildEngine();
  const names = engine.getModules().map(m => m.name).sort();
  assertEqual(names.length, 7, 'module count');
  ['audio-engine', 'evaluation-engine', 'feedback-engine', 'local-recitation-engine',
    'quran-reference', 'tajweed-rules', 'timing-engine'].forEach((n) => {
    assert(names.includes(n), `missing module ${n}`);
  });
});

test('quran-reference verifies its dataset against the core table (114 / 6236)', () => {
  const engine = buildEngine();
  const check = engine.getModule('quran-reference').api.verifyAgainstCore();
  assertEqual(check.ok, true, 'dataset/core mismatch: ' + JSON.stringify(check.problems));
  assertEqual(check.totals.surahs, 114);
  assertEqual(check.totals.ayahs, 6236);
});

test('quran-reference refuses to hand out Quran text', () => {
  const engine = buildEngine();
  const res = engine.getModule('quran-reference').api.lookupText(1, 1);
  assertEqual(res.available, false);
  assertEqual(res.text, null);
  assert(res.reason.includes('Phase 1'), 'refusal must explain why');
});

test('tajweed-rules loads the catalog with no schema problems and no duplicate ids', () => {
  const engine = buildEngine();
  const info = engine.getModule('tajweed-rules').api.getDatasetInfo();
  assertEqual(info.schemaProblems.length, 0, 'schema problems: ' + info.schemaProblems.join('; '));
  assertEqual(info.duplicateIds.length, 0);
  assert(info.ruleCount >= 20, 'expected a real-sized catalog, got ' + info.ruleCount);
});

test('NO rule claims "validated" in Phase 1', () => {
  const engine = buildEngine();
  const summary = engine.getModule('tajweed-rules').api.getSummary();
  assertEqual(summary.effectiveStatus.validated.length, 0,
    'a rule claims validated status before expert review: ' +
    summary.effectiveStatus.validated.join(', '));
  assertEqual(engine.getModule('tajweed-rules').api.getVerifiableRuleIds().length, 0);
});

test('runtime_determined rules stay unverified while no model is attached', () => {
  const engine = buildEngine();
  const ghunnah = engine.getModule('tajweed-rules').api.getRule('TJW-GH-001');
  assertEqual(ghunnah.declared_validation_status, 'runtime_determined');
  assertEqual(ghunnah.validation_status, 'unverified',
    'STE must not upgrade a runtime-determined rule without a loaded model');
});

test('attaching model calibration resolves runtime_determined status from data, not code', () => {
  const engine = buildEngine();
  const rules = engine.getModule('tajweed-rules').api;
  // Shaped like a real calibration block: keyed by model head, carrying a status.
  rules.attachModelCalibration({ blocks: { attr_ghunna: { status: 'experimental' } } });
  const ghunnah = rules.getRule('TJW-GH-001');
  assertEqual(ghunnah.declared_validation_status, 'runtime_determined');
  assertEqual(ghunnah.validation_status, 'experimental');
  rules.attachModelCalibration(null);
  assertEqual(rules.getRule('TJW-GH-001').validation_status, 'unverified',
    'detaching calibration must fall back to the safe answer');
});

test('every rule declares why it is not yet validated', () => {
  rulesData.rules.forEach((r) => {
    if (r.validation_status !== 'validated') {
      assert(typeof r.why_not_validated === 'string' && r.why_not_validated.length > 10,
        `${r.rule_id} does not explain why it is unverified`);
    }
  });
});

/* ================================================================== *
 * 4. Event subscription / unsubscription
 * ================================================================== */

group('Events');

test('on() returns an unsubscribe function that actually detaches', () => {
  const engine = Core.create();
  let count = 0;
  const off = engine.on('custom:event', () => { count += 1; });
  engine._state.listeners['custom:event'].slice().forEach(h => h());
  off();
  assertEqual(engine.listenerCount('custom:event'), 0);
  assertEqual(off(), false, 'second unsubscribe must report it did nothing');
});

test('off() detaches a named handler', () => {
  const engine = Core.create();
  const handler = () => {};
  engine.on('x', handler);
  assertEqual(engine.off('x', handler), true);
  assertEqual(engine.off('x', handler), false);
});

test('on() rejects a non-function handler', () => {
  const engine = Core.create();
  assertThrows(() => engine.on('x', 'not a function'), 'invalid_handler');
});

test('a throwing listener cannot break the engine and is reported on the error event', () => {
  const engine = Core.create();
  const errors = [];
  engine.registerModule({ name: 's', version: '1' });
  engine.on(Core.EVENTS.MODULE_REGISTERED, () => { throw new Error('listener exploded'); });
  engine.on(Core.EVENTS.ERROR, (e) => errors.push(e));
  engine.registerModule({ name: 't', version: '1' });
  assertEqual(errors.length, 1);
  assertEqual(errors[0].scope, 'listener');
});

/* ================================================================== *
 * 5. Session lifecycle
 * ================================================================== */

group('Sessions');

test('startSession() builds a session with the right target', () => {
  const engine = Core.create();
  const s = engine.startSession({ surah: 2, ayahStart: 255, ayahEnd: 257, label: 'Ayat al-Kursi' });
  assertEqual(s.target.surah, 2);
  assertEqual(s.target.ayahStart, 255);
  assertEqual(s.target.ayahEnd, 257);
  assertEqual(s.status, 'active');
  assertEqual(engine.getActiveSession().id, s.id);
});

test('a second startSession() while one is active is a state error', () => {
  const engine = Core.create();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.startSession({ surah: 2 }), 'session_already_active');
});

test('surah 0, 115 and a non-integer are rejected', () => {
  const engine = Core.create();
  [0, 115, -1, 1.5, '2', null, undefined].forEach((bad) => {
    assertThrows(() => engine.startSession({ surah: bad }), 'invalid_surah', `surah ${String(bad)}`);
    engine.resetSession();
  });
});

test('an ayah beyond the surah length is rejected', () => {
  const engine = Core.create();
  assertThrows(() => engine.startSession({ surah: 1, ayahStart: 8 }), 'invalid_ayah');
  assertThrows(() => engine.startSession({ surah: 114, ayahEnd: 7 }), 'invalid_ayah');
});

test('ayahEnd before ayahStart is rejected', () => {
  const engine = Core.create();
  assertThrows(() => engine.startSession({ surah: 2, ayahStart: 10, ayahEnd: 5 }), 'invalid_ayah_range');
});

test('boundary ayahs are accepted (1:1, 1:7, 114:6, 2:286)', () => {
  const engine = Core.create();
  [[1, 1, 1], [1, 7, 7], [114, 6, 6], [2, 286, 286], [2, 1, 286]].forEach(([s, a1, a2]) => {
    const sess = engine.startSession({ surah: s, ayahStart: a1, ayahEnd: a2 });
    assertEqual(sess.target.ayahStart, a1);
    engine.resetSession();
  });
});

test('getActiveSession() is a snapshot: mutating it does not corrupt the engine', () => {
  const engine = Core.create();
  engine.startSession({ surah: 1 });
  const snap = engine.getActiveSession();
  snap.observations.push({ fake: true });
  assertEqual(engine.getActiveSession().observations.length, 0);
});

/* ================================================================== *
 * 6. Observation validation
 * ================================================================== */

group('Observation validation');

test('addObservation() without a session is a state error', () => {
  const engine = Core.create();
  assertThrows(() => engine.addObservation(validObservation()), 'no_active_session');
});

test('a minimal valid observation is accepted and normalised', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1, ayahStart: 2, ayahEnd: 2 });
  const obs = engine.addObservation(validObservation());
  assert(obs.observationId.startsWith('obs-'), 'observation id');
  assertEqual(obs.sessionId, engine.getActiveSession().id);
  assertEqual(obs.status, 'match');
  assertEqual(obs.ruleValidationStatus, 'unverified');
  assertEqual(obs.analysisStatus, 'evidence_checked');
});

test('invalid status is rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({ status: 'wrong' })), 'invalid_observation');
});

test('invalid source is rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({ source: 'psychic' })), 'invalid_observation');
});

test('invalid surah and ayah are rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({ surah: 200 })), 'invalid_observation');
  assertThrows(() => engine.addObservation(validObservation({ ayah: 99 })), 'invalid_observation');
});

test('out-of-range confidence is rejected (below 0, above 1, NaN)', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  [-0.1, 1.0001, NaN, Infinity].forEach((bad) => {
    assertThrows(() => engine.addObservation(validObservation({ aiConfidence: bad })),
      'invalid_observation', `confidence ${bad}`);
  });
});

test('non-numeric confidence is rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({ aiConfidence: '0.9' })), 'invalid_observation');
});

test('null confidence is allowed and preserved as null', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const obs = engine.addObservation(validObservation({ aiConfidence: null }));
  assertEqual(obs.aiConfidence, null);
});

test('an inverted audio range is rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({
    audioTimeRange: { startMs: 900, endMs: 500 }
  })), 'invalid_observation');
});

test('a negative word index is rejected', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  assertThrows(() => engine.addObservation(validObservation({ wordIndex: 0 })), 'invalid_observation');
});

test('validateObservation() reports field-level errors without throwing', () => {
  const engine = buildEngine();
  const res = engine.validateObservation({ status: 'possible_issue', source: 'ai_model', surah: 0, ayah: 0 });
  assertEqual(res.ok, false);
  const fields = res.errors.map(e => e.field);
  assert(fields.includes('surah'), 'expected a surah error');
  assert(fields.includes('ayah'), 'expected an ayah error');
});

/* ================================================================== *
 * 7. THE CENTRAL GUARANTEE — evidence gate
 * ================================================================== */

group('Evidence policy (core guarantee)');

test('a bare AI claim with no corroboration is downgraded to uncertain', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 36, ayahStart: 1, ayahEnd: 1 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue', source: 'ai_model', aiConfidence: 0.99
  }));
  assertEqual(obs.rawStatus, 'possible_issue');
  assertEqual(obs.status, 'uncertain');
  assertEqual(obs.evidence.downgraded, true);
  assert(obs.evidence.reasons.includes('insufficient_independent_sources'));
});

test('high AI confidence alone can NEVER produce a possible_issue', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 36 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue', source: 'ai_model', aiConfidence: 1
  }));
  assertEqual(obs.status, 'uncertain');
});

test('two independent sources still fail: the rule itself is unvalidated', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 36 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue',
    source: 'ai_model',
    aiConfidence: 0.98,
    corroboration: ['rule_engine']
  }));
  assertEqual(obs.status, 'uncertain');
  assert(obs.evidence.reasons.includes('rule_not_validated'),
    'expected rule_not_validated, got ' + obs.evidence.reasons.join(','));
});

test('a not_supported rule is refused even with every other condition satisfied', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue',
    source: 'ai_model',
    aiConfidence: 0.99,
    corroboration: ['rule_engine'],
    ruleId: 'TJW-MK-001'
  }));
  assertEqual(obs.status, 'uncertain');
  assert(obs.evidence.reasons.includes('rule_not_supported'));
});

test('an unknown rule id is refused', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue', ruleId: 'TJW-FAKE-999'
  }));
  assertEqual(obs.status, 'uncertain');
  assert(obs.evidence.reasons.includes('unknown_rule_id'));
});

test('downgrades are announced on observation:downgraded, not hidden', () => {
  const engine = buildEngine();
  const events = [];
  engine.on(Core.EVENTS.OBSERVATION_DOWNGRADED, (e) => events.push(e));
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ status: 'possible_issue', source: 'ai_model', aiConfidence: 0.95 }));
  assertEqual(events.length, 1);
  assertEqual(events[0].status, 'uncertain');
  assert(events[0].reasons.length > 0);
});

test('the gate CAN pass when a rule is validated (proves the gate is not a hard block)', () => {
  // Unit-level check of the pure gate: simulate a validated rule.
  const decision = Core.evidence.evaluate({
    rawStatus: 'possible_issue',
    source: 'ai_model',
    aiConfidence: 0.97,
    audioTimeRange: { startMs: 0, endMs: 400 },
    ruleId: 'TEST-VALIDATED',
    corroboration: ['rule_engine']
  }, undefined, {
    ruleResolver: () => ({ rule_id: 'TEST-VALIDATED', validation_status: 'validated' })
  });
  assertEqual(decision.status, 'possible_issue');
  assertEqual(decision.downgraded, false);
});

test('the gate refuses an AI claim with no audio range', () => {
  const decision = Core.evidence.evaluate({
    rawStatus: 'possible_issue',
    source: 'ai_model',
    aiConfidence: 0.99,
    ruleId: 'TEST-VALIDATED',
    corroboration: ['rule_engine']
  }, undefined, {
    ruleResolver: () => ({ rule_id: 'TEST-VALIDATED', validation_status: 'validated' })
  });
  assert(decision.reasons.includes('missing_audio_time_range'));
  assertEqual(decision.status, 'uncertain');
});

test('the gate refuses an audio range shorter than the minimum', () => {
  const decision = Core.evidence.evaluate({
    rawStatus: 'possible_issue',
    source: 'ai_model',
    aiConfidence: 0.99,
    audioTimeRange: { startMs: 0, endMs: 10 },
    ruleId: 'TEST-VALIDATED',
    corroboration: ['rule_engine']
  }, undefined, {
    ruleResolver: () => ({ rule_id: 'TEST-VALIDATED', validation_status: 'validated' })
  });
  assert(decision.reasons.includes('audio_time_range_too_short'));
});

test('a manual observation without a verifier is refused', () => {
  const decision = Core.evidence.evaluate({
    rawStatus: 'possible_issue',
    source: 'manual',
    ruleId: 'TEST-VALIDATED',
    audioTimeRange: { startMs: 0, endMs: 400 }
  }, undefined, {
    ruleResolver: () => ({ rule_id: 'TEST-VALIDATED', validation_status: 'validated' })
  });
  assert(decision.reasons.includes('manual_observation_without_verifier'));
});

test('a manual observation by a named verifier passes (teacher authority)', () => {
  const decision = Core.evidence.evaluate({
    rawStatus: 'possible_issue',
    source: 'manual',
    verifier: 'Ustadh Example',
    ruleId: 'TEST-VALIDATED',
    audioTimeRange: { startMs: 0, endMs: 400 },
    corroboration: ['ai_model'],
    aiConfidence: 0.95
  }, undefined, {
    ruleResolver: () => ({ rule_id: 'TEST-VALIDATED', validation_status: 'validated' })
  });
  assertEqual(decision.status, 'possible_issue');
});

test('a "match" on a not_supported rule is downgraded to uncertain (cannot claim a pass)', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const obs = engine.addObservation(validObservation({ status: 'match', ruleId: 'TJW-MK-001' }));
  assertEqual(obs.status, 'uncertain');
  assert(obs.evidence.reasons.includes('rule_not_supported'));
});

test('match and uncertain pass through untouched for normal rules', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const m = engine.addObservation(validObservation({ status: 'match' }));
  assertEqual(m.status, 'match');
  assertEqual(m.evidence.downgraded, false);
  const u = engine.addObservation(validObservation({ status: 'uncertain' }));
  assertEqual(u.status, 'uncertain');
  assertEqual(u.evidence.downgraded, false);
});

/* ================================================================== *
 * 8. Demo data quarantine
 * ================================================================== */

group('Demo data quarantine');

test('demo observations are flagged and cannot become possible_issue', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const obs = engine.addObservation(validObservation({
    status: 'possible_issue', demo: true, source: 'ai_model', aiConfidence: 0.99, corroboration: ['rule_engine']
  }));
  assertEqual(obs.demo, true);
  assertEqual(obs.status, 'uncertain');
  assertEqual(obs.analysisStatus, 'demo');
  assert(obs.evidence.reasons.includes('demo_observation'));
});

test('a demo-only report is marked as demo and excluded from assessed totals', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ demo: true }));
  engine.addObservation(validObservation({ demo: true, status: 'uncertain' }));
  const report = engine.finishSession();
  assertEqual(report.dataClassification, 'demo_only');
  assertEqual(report.isDemoData, true);
  assertEqual(report.summary.totalObservations, 2);
  assertEqual(report.summary.assessedObservations, 0);
  assertEqual(report.summary.demoObservations, 2);
  assertEqual(report.summary.byStatus.match, 0, 'demo data must not enter assessed totals');
  assertEqual(report.summary.byStatusIncludingDemo.match, 1);
  assert(report.demoNotice && report.demoNotice.includes('DEMO'), 'demo notice must be present');
});

test('a mixed report is labelled mixed and demo entries stay out of assessed counts', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ demo: true }));
  engine.addObservation(validObservation({ source: 'rule_engine' }));
  const report = engine.finishSession();
  assertEqual(report.dataClassification, 'mixed');
  assertEqual(report.summary.assessedObservations, 1);
  assertEqual(report.summary.demoObservations, 1);
  assertEqual(report.demoObservations.length, 1);
});

/* ================================================================== *
 * 9. Session completion / report generation
 * ================================================================== */

group('Reports');

test('finishSession() produces a schema v1 report with score null', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 112, ayahStart: 1, ayahEnd: 4 });
  engine.addObservation(validObservation({ surah: 112, ayah: 1 }));
  const report = engine.finishSession();
  assertEqual(report.schemaVersion, 'ste-report/v1');
  assertEqual(report.score, null);
  assertEqual(report.scoreStatus, 'not_available');
  assert(report.scoreNote.length > 20, 'score note must explain the absence');
  assertEqual(report.summary.assessedObservations, 1);
  assertEqual(report.summary.verifiedIssues, 0);
});

test('finishSession() without a session is a state error', () => {
  const engine = buildEngine();
  assertThrows(() => engine.finishSession(), 'no_active_session');
});

test('an empty session reports insufficient_data rather than a pass', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const report = engine.finishSession();
  assertEqual(report.summary.assessmentStatus, 'insufficient_data');
  assertEqual(report.dataClassification, 'empty');
  assertEqual(report.score, null);
});

test('the report carries a teacher disclaimer and known limitations', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation());
  const report = engine.finishSession();
  assert(report.disclaimer.includes('does not replace a qualified teacher'));
  assert(report.limitations.length >= 5, 'limitations must be listed');
  assert(report.limitations.join(' ').includes('no trained model or calibrated dataset'));
});

test('the report records the evidence policy that produced it', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  const report = engine.finishSession();
  assertEqual(report.evidencePolicy.policyVersion, 'evidence-policy-v1');
  assertEqual(report.evidencePolicy.requiredEvidenceSources, 2);
});

test('evaluation module enriches observations with rule context', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ ruleId: 'TJW-NT-001' }));
  const report = engine.finishSession();
  const o = report.observations[0];
  assert(o.rule, 'rule context missing');
  assertEqual(o.rule.rule_id, 'TJW-NT-001');
  assertEqual(o.rule.validation_status, 'unverified');
  assert(report.summary.ruleBreakdown['TJW-NT-001'], 'rule breakdown missing');
  assertEqual(report.scoreDetail.score, null);
});

test('the report is JSON-serialisable and round-trips', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 2, ayahStart: 1, ayahEnd: 5 });
  engine.addObservation(validObservation({ surah: 2, ayah: 1, wordIndex: 2 }));
  const report = engine.finishSession();
  const json = JSON.stringify(report);
  const back = JSON.parse(json);
  assertEqual(back.sessionId, report.sessionId);
  assertEqual(back.observations.length, 1);
});

test('getLastReport() returns a copy, not the live object', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.finishSession();
  const a = engine.getLastReport();
  a.score = 99;
  assertEqual(engine.getLastReport().score, null);
});

/* ================================================================== *
 * 10. Session reset
 * ================================================================== */

group('Session reset');

test('resetSession() clears the active session and the last report', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation());
  engine.finishSession();
  const res = engine.resetSession();
  assertEqual(res.hadActiveSession, false);
  assertEqual(res.hadReport, true);
  assertEqual(engine.getLastReport(), null);
  assertEqual(engine.getActiveSession(), null);
});

test('resetSession() mid-session discards it without emitting a report', () => {
  const engine = buildEngine();
  const finished = [];
  engine.on(Core.EVENTS.SESSION_FINISHED, (r) => finished.push(r));
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation());
  const res = engine.resetSession();
  assertEqual(res.hadActiveSession, true);
  assertEqual(finished.length, 0);
  assertEqual(engine.getLastReport(), null);
});

test('a new session can start after a reset', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.resetSession();
  const s = engine.startSession({ surah: 2 });
  assertEqual(s.target.surah, 2);
});

test('completed sessions are listed in history', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.finishSession();
  engine.startSession({ surah: 2 });
  engine.finishSession();
  assertEqual(engine.listSessions().length, 2);
});

/* ================================================================== *
 * 11. Error handling / module faults
 * ================================================================== */

group('Error handling');

test('setModuleError() marks a module as errored', () => {
  const engine = buildEngine();
  engine.setModuleError('audio-engine', 'microphone unavailable');
  assertEqual(engine.getModuleStatus('audio-engine'), 'error');
  assertEqual(engine.getModule('audio-engine').status, 'error');
});

test('setModuleError() on an unknown module throws', () => {
  const engine = Core.create();
  assertThrows(() => engine.setModuleError('ghost', 'x'), 'module_not_found');
});

test('a throwing evaluation module does not prevent report generation', () => {
  const engine = Core.create();
  engine.registerModule({
    name: 'evaluation-engine', version: '1',
    api: { assembleReport: () => { throw new Error('evaluation exploded'); } }
  });
  const errors = [];
  engine.on(Core.EVENTS.ERROR, (e) => errors.push(e));
  engine.startSession({ surah: 1 });
  const report = engine.finishSession();
  assert(report.schemaVersion === 'ste-report/v1', 'core report must survive');
  assertEqual(errors.length, 1);
  assertEqual(errors[0].scope, 'evaluation-engine');
});

test('a bogus schema from the evaluation module is discarded', () => {
  const engine = Core.create();
  engine.registerModule({
    name: 'evaluation-engine', version: '1',
    api: { assembleReport: (s, r) => Object.assign({}, r, { schemaVersion: 'evil/v9', score: 100 }) }
  });
  engine.startSession({ surah: 1 });
  const report = engine.finishSession();
  assertEqual(report.schemaVersion, 'ste-report/v1');
  assertEqual(report.score, null, 'a bogus module must not be able to inject a score');
});

/* ================================================================== *
 * 12. Quran metadata integrity
 * ================================================================== */

group('Quran metadata');

test('the Kufi ayah counts total exactly 6236 across 114 surahs', () => {
  assertEqual(Core.quran.meta.ayahCounts.length, 114);
  const total = Core.quran.meta.ayahCounts.reduce((a, b) => a + b, 0);
  assertEqual(total, 6236);
});

test('known verse counts are correct', () => {
  const expectations = { 1: 7, 2: 286, 18: 110, 36: 83, 55: 78, 112: 4, 114: 6 };
  Object.keys(expectations).forEach((s) => {
    assertEqual(Core.quran.getAyahCount(Number(s)), expectations[s], `surah ${s}`);
  });
});

test('isValidAyah() guards the boundaries', () => {
  assertEqual(Core.quran.isValidAyah(1, 1), true);
  assertEqual(Core.quran.isValidAyah(1, 8), false);
  assertEqual(Core.quran.isValidAyah(2, 287), false);
  assertEqual(Core.quran.isValidAyah(0, 1), false);
  assertEqual(Core.quran.isValidAyah(115, 1), false);
});

test('an isolated edge case: surah 9 has no basmalah but still 129 ayahs', () => {
  assertEqual(Core.quran.getAyahCount(9), 129);
});

/* ================================================================== *
 * 13. Audio engine — lease semantics
 * ================================================================== */

group('Audio engine');

test('the audio engine refuses to analyse and says so', () => {
  const engine = buildEngine();
  const res = engine.getModule('audio-engine').api.analyze();
  assertEqual(res.available, false);
  assert(res.reason.includes('not connected to the project-owned local-recitation-engine'));
});

test('the audio engine records that nothing was captured', () => {
  const engine = buildEngine();
  assertEqual(engine.getModule('audio-engine').api.wasCaptured(), false);
});

test('no lease is active on a fresh engine', () => {
  const engine = buildEngine();
  const a = engine.getModule('audio-engine').api;
  assertEqual(a.isLeaseActive(), false);
  const rel = a.releaseLease();
  assertEqual(rel.released, false);
  assertEqual(rel.reason, 'no_active_lease');
});

test('lease acquisition fails cleanly (not silently) when no microphone API exists', async () => {
  const engine = buildEngine();
  const a = engine.getModule('audio-engine').api;
  const caps = a.getCapabilities();
  if (caps.supported) return; // skip in a browser-like environment
  let caught = null;
  await a.acquireLease('test').catch((e) => { caught = e; });
  assert(caught, 'acquireLease must reject, not hang or resolve');
  assertEqual(caught.code, 'unsupported');
});

/* ================================================================== *
 * 14. Project-owned local recitation engine
 * ================================================================== */

group('Local recitation engine');

function localTestModel(infer, calibration) {
  return {
    manifest: {
      schemaVersion: localRecitationModule.MODEL_SCHEMA,
      modelId: 'ste-test-local-model',
      version: 'test.1',
      origin: 'project',
      execution: 'in_process',
      networkAccess: false
    },
    calibration: calibration || {
      rules: {
        'TJW-NT-001': { status: 'experimental', threshold: 0.8 }
      }
    },
    infer: infer || (() => ({ candidates: [] }))
  };
}

test('the engine is project-local and refuses inference until our model is attached', async () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  const status = local.getStatus();
  assertEqual(status.externalNetworkAccess, false);
  assertEqual(status.execution, 'in_process');
  assertEqual(status.modelLoaded, false);
  assertEqual(status.analysisAvailable, false);
  const result = await local.analyze({ pcm: new Float32Array(3200), sampleRate: 16000, target: { surah: 1, ayah: 2 } });
  assertEqual(result.available, false);
  assertEqual(result.candidates.length, 0);
  assert(result.reason.includes('will not call a remote service'));
});

test('the in-house feature extractor produces finite MFCC and audio-quality features', () => {
  const sampleRate = 16000;
  const samples = new Float32Array(4000);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.3 * Math.sin(2 * Math.PI * 440 * i / sampleRate);
  const features = localRecitationModule.extractFeatures(samples, sampleRate);
  assertEqual(features.schemaVersion, localRecitationModule.FEATURE_SCHEMA);
  assertEqual(features.sampleRate, sampleRate);
  assertEqual(features.durationMs, 250);
  assert(features.frameCount > 1);
  assertEqual(features.frames[0].mfcc.length, 13);
  assert(features.frames[0].mfcc.every(Number.isFinite), 'MFCC values must be finite');
  assert(features.frames[0].rms > 0, 'sine-wave test should have non-zero energy');
  assert(features.quality.clippedSampleShare === 0, 'quiet sine wave should not clip');
  assert(features.note.includes('not a tajweed judgement'));
});

test('audio feature extraction rejects empty, non-finite and unsupported-rate input', () => {
  assertThrows(() => localRecitationModule.extractFeatures([], 16000), 'invalid_audio');
  assertThrows(() => localRecitationModule.extractFeatures([0, NaN, 0], 16000), 'invalid_audio');
  assertThrows(() => localRecitationModule.extractFeatures([0, 0], 4000), 'invalid_sample_rate');
});

test('remote, third-party and network-enabled model manifests are refused', () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  const remote = localTestModel();
  remote.manifest.origin = 'third_party';
  remote.manifest.execution = 'remote';
  remote.manifest.networkAccess = true;
  assertThrows(() => local.attachLocalModel(remote), 'remote_model_refused');
  assertEqual(local.getStatus().modelLoaded, false);
});

test('only above-threshold, supported, time-localized candidates are selected for teacher review', () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  local.attachLocalModel(localTestModel());
  const result = local.selectCandidates([
    { ruleId: 'TJW-NT-001', confidence: 0.95, wordIndex: 2, audioTimeRange: { startMs: 100, endMs: 240 } },
    { ruleId: 'TJW-NT-001', confidence: 0.70, audioTimeRange: { startMs: 250, endMs: 380 } },
    { ruleId: 'TJW-MK-001', confidence: 0.99, audioTimeRange: { startMs: 400, endMs: 540 } },
    { ruleId: 'TJW-DOES-NOT-EXIST', confidence: 0.99, audioTimeRange: { startMs: 600, endMs: 740 } },
    { ruleId: 'TJW-NT-001', confidence: 0.99, audioTimeRange: { startMs: 700, endMs: 740 } },
    { ruleId: 'TJW-NT-002', confidence: 0.99, audioTimeRange: { startMs: 750, endMs: 890 } }
  ], { surah: 1, ayah: 2 }, 1000);
  assertEqual(result.candidates.length, 1);
  assertEqual(result.candidates[0].candidateStatus, 'review_candidate');
  assertEqual(result.candidates[0].assessmentStatus, 'uncertain');
  assertEqual(result.candidates[0].ruleValidationStatus, 'unverified');
  assertEqual(result.candidates[0].wordIndex, 2);
  assert(result.candidates[0].explanation.bn.includes('নিশ্চিত ভুল বলছে না'));
  assertEqual(result.rejected.length, 5);
  assert(result.rejected.some(r => r.reason === 'below_local_threshold'));
  assert(result.rejected.some(r => r.reason === 'no_active_rule_calibration'));
  assert(result.rejected.some(r => r.reason === 'rule_not_supported'));
  assert(result.rejected.some(r => r.reason === 'unknown_rule_id'));
  assert(result.rejected.some(r => r.reason === 'invalid_audio_range'));
});

test('local model inference receives features, not a remote endpoint or retained raw audio', async () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  let sawFeatures = false;
  local.attachLocalModel(localTestModel((input) => {
    sawFeatures = input.features.schemaVersion === localRecitationModule.FEATURE_SCHEMA &&
      input.features.frames.length > 0;
    return { candidates: [
      { ruleId: 'TJW-NT-001', confidence: 0.96, wordIndex: 1, audioTimeRange: { startMs: 20, endMs: 180 } }
    ] };
  }));
  const samples = new Float32Array(3200);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.2 * Math.sin(2 * Math.PI * 330 * i / 16000);
  const result = await local.analyze({ pcm: samples, sampleRate: 16000, target: { surah: 1, ayah: 2 } });
  assertEqual(sawFeatures, true);
  assertEqual(result.available, true);
  assertEqual(result.candidates.length, 1);
  assertEqual(result.candidates[0].assessmentStatus, 'uncertain');
  assertEqual(result.audioSummary.durationMs, 200);
  assertEqual(Object.prototype.hasOwnProperty.call(result, 'pcm'), false);
  assertEqual(Object.prototype.hasOwnProperty.call(result, 'features'), false);
});

test('attached local calibration is snapshotted and cannot be lowered by later source mutation', () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  const model = localTestModel();
  local.attachLocalModel(model);
  model.calibration.rules['TJW-NT-001'].threshold = 0;
  const result = local.selectCandidates([
    { ruleId: 'TJW-NT-001', confidence: 0.7, audioTimeRange: { startMs: 100, endMs: 240 } }
  ], { surah: 1, ayah: 2 }, 1000);
  assertEqual(result.candidates.length, 0);
  assertEqual(result.rejected[0].reason, 'below_local_threshold');
});

test('a validated local threshold requires a reviewer and held-out evaluation details', () => {
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  const model = localTestModel(null, {
    rules: {
      'TJW-NT-001': { status: 'validated', threshold: 0.9 }
    }
  });
  assertThrows(() => local.attachLocalModel(model), 'invalid_local_model');
  model.calibration.rules['TJW-NT-001'] = {
    status: 'validated', threshold: 0.9, reviewer: 'Qualified teacher',
    evaluationDataset: 'heldout-v1', falseAlarmRate: 0.02, sampleCount: 500
  };
  assertEqual(local.attachLocalModel(model).attached, true);
});

/* ================================================================== *
 * 15. One-ayah experimental DTW template model
 * ================================================================== */

group('One-ayah template model');

function syntheticAyahFeatures(kind, noise) {
  const frames = [];
  const frameCount = 24;
  const dimensions = 13;
  noise = noise || 0;
  for (let i = 0; i < frameCount; i++) {
    const mfcc = [];
    const t = i / (frameCount - 1);
    for (let d = 0; d < dimensions; d++) {
      const value = kind === 'error'
        ? Math.cos(2 * Math.PI * t * (1 + (d % 4)) * 1.3 + d * 0.21)
        : kind === 'other-error'
          ? Math.sin(2 * Math.PI * t * (1 + (d % 5)) * 1.15 + d * 0.31)
          : Math.sin(2 * Math.PI * t * (1 + (d % 3)) * 0.7 + d * 0.13);
      mfcc.push(value + noise * Math.sin((i + 1) * (d + 2)));
    }
    frames.push({ mfcc });
  }
  return { schemaVersion: oneAyahTemplateModule.FEATURE_SCHEMA, durationMs: 1000, frames };
}

function ayahTemplateExample(kind, speakerId, noise, options) {
  options = options || {};
  const label = options.label || (kind === 'error' ? 'error' : 'correct');
  return {
    target: options.target || { surah: 1, ayah: 2, reading: "Hafs 'an Asim" },
    speakerId,
    label,
    ruleId: label === 'error' ? (options.ruleId || 'TJW-MD-001') : undefined,
    teacherReviewed: options.teacherReviewed === undefined ? true : options.teacherReviewed,
    features: syntheticAyahFeatures(kind, noise)
  };
}

function fitOneAyahTemplate(model) {
  return model.fit([
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('correct', 'train-correct-b', 0.02),
    ayahTemplateExample('error', 'train-error-a', 0.01),
    ayahTemplateExample('error', 'train-error-b', 0.02)
  ], [
    ayahTemplateExample('correct', 'cal-correct-a', 0.01),
    ayahTemplateExample('correct', 'cal-correct-b', 0.02),
    ayahTemplateExample('error', 'cal-error-a', 0.01),
    ayahTemplateExample('error', 'cal-error-b', 0.02)
  ]);
}

test('the prototype is scoped to Al-Fatihah 1:2 and refuses untrained inference', () => {
  const model = oneAyahTemplateModule.createModel();
  const status = model.getStatus();
  assertEqual(status.target.surah, 1);
  assertEqual(status.target.ayah, 2);
  assertEqual(status.trained, false);
  assertEqual(model.predict(syntheticAyahFeatures('correct'), { surah: 1, ayah: 2 }).available, false);
});

test('one-reader audio comparison can flag only acoustic deviation from known-correct references', () => {
  const references = [
    syntheticAyahFeatures('correct', 0.01),
    syntheticAyahFeatures('correct', 0.02)
  ];
  const target = { surah: 1, ayah: 2, reading: "Hafs 'an Asim" };
  const similar = oneAyahTemplateModule.compareWithReferences(
    references, syntheticAyahFeatures('correct', 0.015), target
  );
  assertEqual(similar.available, true);
  assertEqual(similar.deviationStatus, 'within_reference_variation');
  assertEqual(similar.scoreType, 'dtw_distance_not_probability');
  assert(similar.note.includes('not proof of a tajweed error'));

  const different = oneAyahTemplateModule.compareWithReferences(
    references, syntheticAyahFeatures('error', 0.015), target
  );
  assertEqual(different.deviationStatus, 'possible_deviation');
  assertEqual(different.coverage, 'whole_ayah');
  const oneReference = oneAyahTemplateModule.compareWithReferences(
    [references[0]], syntheticAyahFeatures('error', 0.015), target
  );
  assertEqual(oneReference.deviationStatus, 'not_calibrated');
  assertEqual(oneReference.maxReferenceDistance, null);
});

test('training data must declare the target riwayah and the model enforces its MFCC feature shape', () => {
  const model = oneAyahTemplateModule.createModel();
  const wrongReading = [
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('correct', 'train-correct-b', 0.02),
    ayahTemplateExample('error', 'train-error-a', 0.01),
    ayahTemplateExample('error', 'train-error-b', 0.02)
  ];
  wrongReading[0].target.reading = 'Warsh \'an Nafi';
  assertThrows(() => model.fit(wrongReading), 'wrong_reading');

  fitOneAyahTemplate(model);
  const wrongTarget = model.predict(syntheticAyahFeatures('error'), {
    surah: 1, ayah: 2, reading: 'Warsh \'an Nafi'
  });
  assertEqual(wrongTarget.available, false);
  const incompatibleFeatures = syntheticAyahFeatures('error');
  incompatibleFeatures.frames[0].mfcc.pop();
  const badFeatures = model.predict(incompatibleFeatures, { surah: 1, ayah: 2 });
  assertEqual(badFeatures.available, false);
  assertEqual(badFeatures.code, 'invalid_features');
});

test('the DTW model learns a rule-specific experimental threshold from separate reader splits', () => {
  const model = oneAyahTemplateModule.createModel();
  const fit = fitOneAyahTemplate(model);
  assertEqual(fit.trained, true);
  assertEqual(fit.trainingExampleCount, 4);
  assertEqual(fit.trainingSpeakerCount, 4);
  assertEqual(fit.ruleCalibration['TJW-MD-001'].status, 'experimental');
  assert(fit.ruleCalibration['TJW-MD-001'].threshold > 0 && fit.ruleCalibration['TJW-MD-001'].threshold < 1);

  const correct = model.predict(syntheticAyahFeatures('correct', 0.015), { surah: 1, ayah: 2 });
  const error = model.predict(syntheticAyahFeatures('error', 0.015), { surah: 1, ayah: 2 });
  assertEqual(correct.available, true);
  assertEqual(correct.candidates.length, 0);
  assertEqual(error.candidates.length, 1);
  assertEqual(error.candidates[0].ruleId, 'TJW-MD-001');
  assertEqual(error.candidates[0].scoreType, 'dtw_distance_margin_not_probability');
  assertEqual(error.candidates[0].coverage, 'whole_ayah');
  assert(error.note.includes('not a confirmed tajweed verdict'));
});

test('held-out examples of another labelled error type are negatives for each rule', () => {
  const model = oneAyahTemplateModule.createModel();
  model.fit([
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('correct', 'train-correct-b', 0.02),
    ayahTemplateExample('error', 'train-md-a', 0.01, { ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('error', 'train-md-b', 0.02, { ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('other-error', 'train-gh-a', 0.01, { label: 'error', ruleId: 'TJW-MD-002' }),
    ayahTemplateExample('other-error', 'train-gh-b', 0.02, { label: 'error', ruleId: 'TJW-MD-002' })
  ], [
    ayahTemplateExample('correct', 'cal-correct-a', 0.01),
    ayahTemplateExample('correct', 'cal-correct-b', 0.02),
    ayahTemplateExample('error', 'cal-md-a', 0.01, { ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('error', 'cal-md-b', 0.02, { ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('other-error', 'cal-gh-a', 0.01, { label: 'error', ruleId: 'TJW-MD-002' }),
    ayahTemplateExample('other-error', 'cal-gh-b', 0.02, { label: 'error', ruleId: 'TJW-MD-002' })
  ]);
  const prediction = model.predict(syntheticAyahFeatures('other-error', 0.015), { surah: 1, ayah: 2 });
  assertEqual(prediction.candidates.length, 1);
  assertEqual(prediction.candidates[0].ruleId, 'TJW-MD-002');
  assertEqual(prediction.candidates.some(candidate => candidate.ruleId === 'TJW-MD-001'), false);
});

test('the one-ayah model refuses speaker leakage and unreviewed training labels', () => {
  const model = oneAyahTemplateModule.createModel();
  const training = [
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('correct', 'train-correct-b', 0.02),
    ayahTemplateExample('error', 'train-error-a', 0.01),
    ayahTemplateExample('error', 'train-error-b', 0.02)
  ];
  assertThrows(() => model.fit(training, [
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('error', 'cal-error', 0.01)
  ]), 'speaker_leakage');
  assertThrows(() => model.fit([
    ayahTemplateExample('correct', 'reader-a', 0.01, { teacherReviewed: false }),
    ayahTemplateExample('error', 'reader-b', 0.01)
  ]), 'unreviewed_example');
});

test('one-ayah prototype can attach to the local engine but remains an uncertain whole-ayah candidate', () => {
  const model = oneAyahTemplateModule.createModel();
  fitOneAyahTemplate(model);
  const engine = buildEngine();
  const local = engine.getModule('local-recitation-engine').api;
  const attachedModel = model.asLocalModel();
  local.attachLocalModel(attachedModel);
  const prediction = model.predict(syntheticAyahFeatures('error', 0.015), { surah: 1, ayah: 2 });
  const selected = local.selectCandidates(prediction.candidates, { surah: 1, ayah: 2 }, 1000);
  assertEqual(selected.candidates.length, 1);
  assertEqual(selected.candidates[0].candidateStatus, 'review_candidate');
  assertEqual(selected.candidates[0].assessmentStatus, 'uncertain');
  assertEqual(selected.candidates[0].coverage, 'whole_ayah');
  assertEqual(selected.candidates[0].ruleId, 'TJW-MD-001');
  assertEqual(selected.candidates[0].scoreType, 'dtw_distance_margin_not_probability');

  model.reset();
  const staleInference = attachedModel.infer({
    target: { surah: 1, ayah: 2 },
    features: syntheticAyahFeatures('error', 0.015)
  });
  assertEqual(staleInference.unavailable, true);
  assertEqual(staleInference.candidates.length, 0);
});

test('an uncalibrated or unseparable one-ayah rule never emits candidates', () => {
  const uncalibrated = oneAyahTemplateModule.createModel();
  uncalibrated.fit([
    ayahTemplateExample('correct', 'train-correct-a', 0.01),
    ayahTemplateExample('correct', 'train-correct-b', 0.02),
    ayahTemplateExample('error', 'train-error-a', 0.01),
    ayahTemplateExample('error', 'train-error-b', 0.02)
  ]);
  assertEqual(uncalibrated.getStatus().inferenceAvailable, false);
  assertEqual(uncalibrated.predict(syntheticAyahFeatures('error'), { surah: 1, ayah: 2 }).available, false);
  assertEqual(uncalibrated.predict(syntheticAyahFeatures('error'), { surah: 1, ayah: 2 }).candidates.length, 0);
  assertThrows(() => oneAyahTemplateModule.createModel().asLocalModel(), 'model_not_trained');
  assertThrows(() => uncalibrated.asLocalModel(), 'uncalibrated_model');

  const overlap = oneAyahTemplateModule.createModel();
  overlap.fit([
    ayahTemplateExample('correct', 'train-correct-a', 0),
    ayahTemplateExample('correct', 'train-correct-b', 0),
    ayahTemplateExample('correct', 'train-error-a', 0, { label: 'error', ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('correct', 'train-error-b', 0, { label: 'error', ruleId: 'TJW-MD-001' })
  ], [
    ayahTemplateExample('correct', 'cal-correct-a', 0),
    ayahTemplateExample('correct', 'cal-correct-b', 0),
    ayahTemplateExample('correct', 'cal-error-a', 0, { label: 'error', ruleId: 'TJW-MD-001' }),
    ayahTemplateExample('correct', 'cal-error-b', 0, { label: 'error', ruleId: 'TJW-MD-001' })
  ]);
  assertEqual(overlap.getStatus().ruleCalibration['TJW-MD-001'].status, 'unseparable');
  assertEqual(overlap.predict(syntheticAyahFeatures('correct'), { surah: 1, ayah: 2 }).candidates.length, 0);
});

/* ================================================================== *
 * 16. Feedback engine
 * ================================================================== */

group('Feedback engine');

test('feedback refuses to build without a finished report', () => {
  const engine = buildEngine();
  const fb = engine.getModule('feedback-engine').api.buildFromEngine(engine);
  assertEqual(fb.available, false);
});

test('feedback never calls an uncertain result a mistake', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ status: 'uncertain' }));
  engine.finishSession();
  const fb = engine.getModule('feedback-engine').api.buildFromEngine(engine).feedback;
  const item = fb.items[0];
  assertEqual(item.status, 'uncertain');
  assertEqual(item.certaintyLabel.key, 'uncertain');
  assert(!item.message.en.toLowerCase().includes('mistake'), 'uncertain must not be worded as a mistake');
  assert(!item.message.en.toLowerCase().includes('error'));
});

test('feedback on demo data shows a demo warning and gives no score', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation({ demo: true }));
  engine.finishSession();
  const fb = engine.getModule('feedback-engine').api.buildFromEngine(engine).feedback;
  assertEqual(fb.isDemoData, true);
  assert(fb.demoWarning, 'demo warning missing');
  assertEqual(fb.score, null);
  assertEqual(fb.scoreStatus, 'not_available');
  assert(fb.disclaimer.en.includes('does not replace a qualified teacher'));
});

test('feedback lists rules that were not assessed instead of implying they passed', () => {
  const engine = buildEngine();
  engine.startSession({ surah: 1 });
  engine.addObservation(validObservation());
  engine.finishSession();
  const fb = engine.getModule('feedback-engine').api.buildFromEngine(engine).feedback;
  assert(Array.isArray(fb.notAssessed));
});

/* ================================================================== *
 * 17. Timing engine
 * ================================================================== */

group('Timing engine');

test('madd analysis is unavailable and stays unavailable', () => {
  const engine = buildEngine();
  const t = engine.getModule('timing-engine').api;
  assertEqual(t.analyzeMadd().available, false);
  assertEqual(t.getCapabilities().maddMeasurement, false);
});

test('duration arithmetic is correct', () => {
  const engine = buildEngine();
  const t = engine.getModule('timing-engine').api;
  assertEqual(t.durationOf({ startMs: 100, endMs: 450 }), 350);
  assertEqual(t.durationOf({ startMs: 450, endMs: 100 }), null);
  assertEqual(t.durationOf(null), null);
});

test('speech rate description is explicitly not a judgement', () => {
  const engine = buildEngine();
  const t = engine.getModule('timing-engine').api;
  const d = t.describeUtteranceRate([{ audioTimeRange: { startMs: 0, endMs: 200 } }], 1000);
  assertEqual(d.available, true);
  assertEqual(d.descriptiveOnly, true);
  assertEqual(d.meanSpanMs, 200);
  assert(d.note.includes('Not a tajweed judgement'));
});

/* ================================================================== *
 * 18. Data file integrity
 * ================================================================== */

group('Data integrity');

test('every rule has all required schema fields', () => {
  const required = ['rule_id', 'rule_name', 'arabic_name', 'category', 'description_bn',
    'description_en', 'applicable_conditions', 'reference_examples', 'expected_pronunciation',
    'validation_method', 'supported_ai_features', 'validation_status', 'expert_review_status'];
  rulesData.rules.forEach((r) => {
    required.forEach((f) => {
      assert(r[f] !== undefined, `${r.rule_id} missing ${f}`);
    });
  });
});

test('every rule has a non-empty Arabic name and both descriptions', () => {
  rulesData.rules.forEach((r) => {
    assert(r.arabic_name.trim().length > 0, `${r.rule_id} has no Arabic name`);
    assert(r.description_bn.length > 10, `${r.rule_id} Bengali description too short`);
    assert(r.description_en.length > 10, `${r.rule_id} English description too short`);
  });
});

test('no rule claims expert review that did not happen', () => {
  rulesData.rules.forEach((r) => {
    assertEqual(r.expert_review_status, 'not_reviewed', `${r.rule_id} claims review status`);
  });
});

test('the quran dataset declares that it contains no Quran text', () => {
  assertEqual(quranData.dataset.contains.quran_text, false);
  assertEqual(quranData.dataset.contains.word_segmentation, false);
  assertEqual(quranData.dataset.contains.phoneme_mapping, false);
});

test('the quran dataset declares provenance and licence', () => {
  assert(quranData.dataset.provenance.verse_counts, 'provenance missing');
  assert(quranData.dataset.provenance.licence, 'licence missing');
  assert(quranData.dataset.provenance.warning.includes('MUST NOT'), 'Phase 2 guard missing');
});

test('no mojibake: no rule text contains replacement characters', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'data', 'tajweed-rules.json'), 'utf8');
  assert(!raw.includes('\uFFFD'), 'replacement character found in rules data');
  rulesData.rules.forEach((r) => {
    if (r.arabic_name) assert(!r.arabic_name.includes('\uFFFD'), `${r.rule_id} Arabic name corrupted`);
  });
});

/* ================================================================== *
 * 19. Full end-to-end flow
 * ================================================================== */

group('End-to-end');

test('a realistic session produces a coherent report and feedback', () => {
  const engine = buildEngine();
  const eventLog = [];
  ['session:started', 'observation:added', 'session:finished'].forEach((e) => {
    engine.on(e, (payload) => eventLog.push(e));
  });

  engine.startSession({ surah: 67, ayahStart: 1, ayahEnd: 3, label: 'Al-Mulk 1-3' });

  engine.addObservation(validObservation({
    surah: 67, ayah: 1, wordIndex: 1, ruleId: 'TJW-MD-001', status: 'match', aiConfidence: 0.93
  }));
  engine.addObservation(validObservation({
    surah: 67, ayah: 1, wordIndex: 2, ruleId: 'TJW-GH-001', status: 'possible_issue',
    source: 'ai_model', aiConfidence: 0.95
  }));
  engine.addObservation(validObservation({
    surah: 67, ayah: 2, wordIndex: 4, ruleId: 'TJW-QL-001', status: 'uncertain', demo: true
  }));

  const report = engine.finishSession();
  const feedback = engine.getModule('feedback-engine').api.buildFromEngine(engine).feedback;
  // eslint-disable-next-line no-unused-vars

  assertEqual(report.summary.totalObservations, 3);
  assertEqual(report.summary.assessedObservations, 2);
  assertEqual(report.summary.demoObservations, 1);
  assertEqual(report.summary.verifiedIssues, 0, 'no issue may be verified in Phase 1');
  assertEqual(report.score, null);
  assertEqual(feedback.isDemoData, true);
  assertEqual(feedback.items.length, 3);
  // 1 session:started + 3 observation:added + 1 session:finished
  assertEqual(eventLog.length, 5, 'event log: ' + eventLog.join(','));
  assertEqual(eventLog.filter(e => e === 'observation:added').length, 3);
  assertEqual(eventLog.filter(e => e === 'session:finished').length, 1);
  // The AI claim was downgraded, the demo stayed demo, and both are visible.
  const statuses = report.observations.map(o => o.status).sort();
  assertEqual(JSON.stringify(statuses), JSON.stringify(['match', 'uncertain', 'uncertain']));
});

/* ================================================================== *
 * Run
 * ================================================================== */

(async function run() {
  await Promise.all(pendingTests);

  const byGroup = {};
  results.forEach((r) => {
    byGroup[r.group] = byGroup[r.group] || { passed: 0, failed: 0, tests: [] };
    byGroup[r.group].tests.push(r);
    if (r.passed) byGroup[r.group].passed += 1; else byGroup[r.group].failed += 1;
  });

  console.log('');
  console.log('SALAMOT TAJWEED ENGINE — core + local-engine test suite');
  console.log('='.repeat(66));
  Object.keys(byGroup).forEach((g) => {
    const stats = byGroup[g];
    console.log(`\n${g}  (${stats.passed}/${stats.tests.length})`);
    stats.tests.forEach((t) => {
      const mark = t.passed ? 'PASS' : 'FAIL';
      console.log(`  [${mark}] ${t.name}`);
      if (!t.passed) console.log(`         -> ${t.error}`);
    });
  });

  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = total - passed;

  console.log('\n' + '='.repeat(66));
  console.log(`TOTAL: ${total}   PASSED: ${passed}   FAILED: ${failed}`);
  console.log('='.repeat(66));

  const outPath = path.join(__dirname, '..', 'docs', 'test-results.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({
    engineVersion: Core.VERSION,
    build: Core.BUILD,
    generatedAt: new Date().toISOString(),
    node: process.version,
    totals: { total, passed, failed },
    groups: Object.keys(byGroup).map((g) => ({
      group: g,
      passed: byGroup[g].passed,
      failed: byGroup[g].failed,
      tests: byGroup[g].tests.map((t) => ({
        name: t.name, passed: t.passed, error: t.error, durationMs: t.durationMs
      }))
    }))
  }, null, 2));
  console.log(`\nMachine-readable results: docs/test-results.json`);

  process.exitCode = failed === 0 ? 0 : 1;
})();
