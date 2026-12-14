/*!
 * STE module: evaluation-engine
 * Phase 8 groundwork. Phase 1 scope: classify observations, attach rule context
 * from the catalog, and *hold the score at null*.
 *
 * HONESTY CONTRACT
 *  - There is no scoring. `computeScore()` returns null and a reason, always.
 *  - This module may only *downgrade* certainty relative to the core's decision,
 *    never upgrade it.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.evaluationEngine = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'evaluation-engine';

  function createModule(core, deps) {
    if (!core) throw new Error('evaluation-engine requires the STE core.');
    var rules = deps && deps.rules ? deps.rules : null;

    function ruleLookup(ruleId) {
      if (!rules || !ruleId) return null;
      try {
        return rules.getRule(ruleId) || null;
      } catch (e) {
        return null;
      }
    }

    var api = {
      version: '0.1.0',
      phase: 8,

      /** Never returns a number in Phase 1. */
      computeScore: function () {
        return {
          score: null,
          scoreStatus: 'not_available',
          reason: 'No expert-verified scoring method exists. STE reports evidence ' +
                  'and rule context, not a grade.',
          whatWouldBeNeeded: [
            'A defined, published scoring formula with weights per rule category.',
            'Expert sign-off on the weights (Phase 10).',
            'A measured false-alarm rate per rule on correct recitation.',
            'A decision on whether demo data can ever contribute (currently: no).'
          ]
        };
      },

      /**
       * Enrich a report assembled by the core. Called by core.finishSession().
       * Must return a report with the same schemaVersion or the core discards it.
       */
      assembleReport: function (session, report) {
        var expectedSchema = (core.getVersion && core.getVersion().schemaVersion) || 'ste-report/v1';
        if (!report || report.schemaVersion !== expectedSchema) return report;
        var observations = report.observations || [];

        var withRuleContext = observations.map(function (o) {
          var rule = ruleLookup(o.ruleId);
          var copy = {};
          for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) copy[k] = o[k];
          copy.rule = rule ? {
            rule_id: rule.rule_id,
            rule_name: rule.rule_name,
            arabic_name: rule.arabic_name,
            category: rule.category,
            validation_status: rule.validation_status,
            declared_validation_status: rule.declared_validation_status,
            expert_review_status: rule.expert_review_status,
            validation_method: rule.validation_method
          } : null;
          if (!o.demo && copy.status === 'possible_issue' && !rule) {
            // Defence in depth: the core already blocks this, but if a report
            // arrives here with an unattributed issue we refuse to keep it.
            copy.status = 'uncertain';
            copy.evidence = copy.evidence || {};
            copy.evidence.reasons = (copy.evidence.reasons || []).concat(['unknown_rule_id']);
            copy.evidence.downgraded = true;
          }
          return copy;
        });

        var issueCount = withRuleContext.filter(function (o) {
          return !o.demo && o.status === 'possible_issue';
        }).length;

        var byRule = {};
        withRuleContext.forEach(function (o) {
          if (!o.ruleId || o.demo) return;
          byRule[o.ruleId] = byRule[o.ruleId] || { ruleId: o.ruleId, match: 0, uncertain: 0, possible_issue: 0 };
          byRule[o.ruleId][o.status] += 1;
        });

        report.observations = withRuleContext;
        report.demoObservations = withRuleContext.filter(function (o) { return o.demo; });
        report.score = null;
        report.scoreStatus = 'not_available';
        report.scoreDetail = api.computeScore();
        report.summary.ruleBreakdown = byRule;
        report.summary.verifiedIssues = issueCount;
        report.summary.verifiedIssueNote = issueCount === 0
          ? 'Zero observations reached "possible_issue". This is expected in Phase 1: no rule is expert-validated yet.'
          : 'Observations reached "possible_issue" against validated rules.';
        return report;
      },

      /** Human-readable, respectful wording for one observation. */
      describeObservation: function (observation) {
        if (!observation) return null;
        var rule = observation.rule || ruleLookup(observation.ruleId);
        var ruleName = rule ? (rule.rule_name || rule.rule_id) : (observation.ruleId || 'unspecified rule');
        var base = {
          location: 'Surah ' + observation.surah + ', ayah ' + observation.ayah +
            (observation.wordIndex ? ', word ' + observation.wordIndex : ''),
          ruleName: rule ? (rule.rule_name || rule.rule_id) : null,
          ruleId: observation.ruleId || null,
          bn: null,
          en: null,
          certainty: observation.status
        };

        if (observation.status === 'match') {
          base.bn = ruleName + ' — এই অংশে কোনো পার্থক্য পাওয়া যায়নি (ডেমো নয়, প্রমাণ-যাচাইকৃত)।';
          base.en = ruleName + ' — no difference detected at this point.';
        } else if (observation.status === 'possible_issue') {
          base.bn = ruleName + ' — একটি সম্ভাব্য পার্থক্য পাওয়া গেছে এবং প্রমাণ যথেষ্ট। একজন শিক্ষকের সঙ্গে যাচাই করুন।';
          base.en = ruleName + ' — a likely difference was found with sufficient evidence. Please confirm with a teacher.';
        } else {
          // Deliberately avoids "mistake" and "error" entirely: an uncertain
          // result must not even echo the vocabulary of a verdict.
          base.bn = ruleName + ' — ফলাফল অনিশ্চিত, তাই কোনো সিদ্ধান্ত দেওয়া হচ্ছে না। আরও প্রমাণ প্রয়োজন।';
          base.en = ruleName + ' — the result is uncertain, so no verdict is given. More evidence is needed.';
        }
        return base;
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 8,
      kind: 'analysis',
      validationStatus: 'unverified',
      capabilities: ['report_enrichment', 'rule_context'],
      requires: ['tajweed-rules'],
      api: api,
      validate: function () { return true; }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME };
});
