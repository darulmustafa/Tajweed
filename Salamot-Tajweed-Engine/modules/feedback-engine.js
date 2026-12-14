/*!
 * STE module: feedback-engine
 * Phase 9 groundwork. Phase 1 scope: turn a report into respectful, plain
 * Bengali + English guidance — and refuse to speak about anything unproven.
 *
 * HONESTY CONTRACT
 *  - Uncertain results are never worded as mistakes.
 *  - Rules STE cannot verify are listed as "not assessed", never as "passed".
 *  - Every message carries the teacher disclaimer.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.feedbackEngine = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'feedback-engine';

  var DISCLAIMER = {
    bn: 'স্বয়ংক্রিয় তাজবিদ মূল্যায়ন ভুল হতে পারে। এটি যোগ্য শিক্ষকের বিকল্প নয় এবং কোনো তিলাওয়াত সম্পর্কে ধর্মীয় ফতোয়া নয়।',
    en: 'Automatic tajweed feedback can be wrong. It does not replace a qualified teacher ' +
        'and is not a religious ruling on any recitation.'
  };

  function createModule(core, deps) {
    if (!core) throw new Error('feedback-engine requires the STE core.');
    var evaluation = deps && deps.evaluation ? deps.evaluation : null;

    function buildFeedback(report) {
      if (!report) return null;

      var items = report.observations.map(function (o) {
        var described = evaluation ? evaluation.describeObservation(o) : null;
        var rule = o.rule || null;
        var isDemo = !!o.demo;

        var howToPractise = null;
        if (rule && rule.validation_status === 'validated' && o.status === 'possible_issue') {
          howToPractise = {
            bn: 'ধীরে ধীরে শব্দটি আলাদা করে অনুশীলন করুন, তারপর পুরো আয়াতে ফিরে আসুন।',
            en: 'Practise the word slowly in isolation, then return to the full ayah.'
          };
        }

        return {
          observationId: o.observationId,
          status: o.status,
          isDemo: isDemo,
          location: described ? described.location : null,
          ruleName: described ? described.ruleName : null,
          message: described ? { bn: described.bn, en: described.en } : null,
          whyItMatters: rule ? {
            bn: rule.description_bn || null,
            en: rule.description_en || null
          } : null,
          expected: rule ? rule.expected_pronunciation || null : null,
          howToPractise: howToPractise,
          certaintyLabel: certaintyLabel(o.status, isDemo)
        };
      });

      var notAssessed = [];
      if (report.moduleStatus) {
        report.moduleStatus.forEach(function (m) {
          if (m.validationStatus === 'not_supported') {
            notAssessed.push({ module: m.name, reason: 'not_supported in this build' });
          }
        });
      }

      return {
        schemaVersion: 'ste-feedback/v1',
        generatedAt: report.generatedAt,
        sessionId: report.sessionId,
        dataClassification: report.dataClassification,
        isDemoData: report.isDemoData,
        demoWarning: report.isDemoData
          ? { bn: 'এই রিপোর্টের কিছু বা সব ফলাফল ডেমো ডেটা — প্রকৃত তিলাওয়াত মূল্যায়ন নয়।',
              en: 'Some or all results in this report are DEMO data — not a real recitation evaluation.' }
          : null,
        headline: headline(report),
        items: items,
        notAssessed: notAssessed,
        score: null,
        scoreStatus: 'not_available',
        scoreNote: {
          bn: 'কোনো স্কোর দেওয়া হচ্ছে না, কারণ বিশেষজ্ঞ-যাচাইকৃত স্কোরিং পদ্ধতি এখনো নেই।',
          en: 'No score is given because no expert-verified scoring method exists yet.'
        },
        nextSteps: nextSteps(report),
        disclaimer: DISCLAIMER
      };
    }

    function certaintyLabel(status, isDemo) {
      if (isDemo) return { key: 'demo', bn: 'ডেমো ডেটা', en: 'DEMO data' };
      if (status === 'match') return { key: 'match', bn: 'পার্থক্য পাওয়া যায়নি (যাচাইকৃত)', en: 'No difference found (verified)' };
      if (status === 'possible_issue') return { key: 'possible_issue', bn: 'সম্ভাব্য পার্থক্য — প্রমাণ রয়েছে', en: 'Likely difference — evidence present' };
      return { key: 'uncertain', bn: 'অনিশ্চিত — ভুল বলা হচ্ছে না', en: 'Uncertain — not called a mistake' };
    }

    function headline(report) {
      var s = report.summary || {};
      if (s.assessedObservations === 0) {
        return {
          bn: 'এই সেশনে প্রকৃত (ডেমো নয়) পর্যবেক্ষণ নেই, তাই কোনো মূল্যায়ন দেওয়া হচ্ছে না।',
          en: 'This session has no real (non-demo) observations, so no evaluation is offered.'
        };
      }
      return {
        bn: s.byStatus && s.byStatus.possible_issue > 0
          ? 'কিছু স্থানে সম্ভাব্য পার্থক্য পাওয়া গেছে — শিক্ষকের সঙ্গে যাচাই করুন।'
          : 'এই মুহূর্তে কোনো নিশ্চিত তাজবিদ ভুল পাওয়া যায়নি — তবে এর অর্থ এই নয় যে তিলাওয়াত নিখুঁত।',
        en: s.byStatus && s.byStatus.possible_issue > 0
          ? 'Possible differences were found at some points — please confirm with a teacher.'
          : 'No confirmed tajweed error was found — this does not mean the recitation is perfect.'
      };
    }

    function nextSteps(report) {
      var steps = [];
      if (report.isDemoData) {
        steps.push({
          bn: 'ডেমো ডেটা বাদ দিয়ে প্রকৃত মাইক্রোফোন সেশন দিয়ে আবার পরীক্ষা করুন।',
          en: 'Re-test with a real microphone session, excluding demo data.'
        });
      }
      steps.push({
        bn: 'যেকোনো ফলাফল একজন যোগ্য তাজবিদ শিক্ষকের সঙ্গে যাচাই করুন।',
        en: 'Confirm any result with a qualified tajweed teacher.'
      });
      steps.push({
        bn: 'পুনরায় পড়ার পর উন্নতির তুলনা করুন — STE বর্তমানে স্কোর দেয় না, শুধু প্রমাণ দেখায়।',
        en: 'Compare after re-reciting — STE currently shows evidence, not a score.'
      });
      return steps;
    }

    var api = {
      version: '0.1.0',
      phase: 9,
      getDisclaimer: function () { return { bn: DISCLAIMER.bn, en: DISCLAIMER.en }; },
      buildFeedback: buildFeedback,
      /** Convenience for the test page: refuse politely if there is no report. */
      buildFromEngine: function (engine) {
        var report = engine && engine.getLastReport ? engine.getLastReport() : null;
        if (!report) return { available: false, reason: 'No finished session. Call finishSession() first.' };
        return { available: true, feedback: buildFeedback(report) };
      },
      analyze: function () {
        return { available: false, reason: 'Feedback generation requires a finished session report.' };
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 9,
      kind: 'presentation',
      validationStatus: 'unverified',
      capabilities: ['feedback_text'],
      requires: ['evaluation-engine'],
      api: api,
      validate: function () { return true; }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME, DISCLAIMER: DISCLAIMER };
});
