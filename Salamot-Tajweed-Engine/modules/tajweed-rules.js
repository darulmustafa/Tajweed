/*!
 * STE module: tajweed-rules
 * Phase 3 groundwork. Loads the rule catalog, resolves rule ids for the evidence
 * gate, and groups rules by how (or whether) they can be verified.
 *
 * HONESTY CONTRACT
 *  - The catalog's statuses are the single source of truth. STE never upgrades a
 *    rule's status on its own.
 *  - `runtime_determined` rules are resolved against the *loaded model's*
 *    calibration when one is attached; with no model attached they resolve to
 *    `unverified`.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.tajweedRules = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'tajweed-rules';

  var REQUIRED_FIELDS = [
    'rule_id', 'rule_name', 'arabic_name', 'category',
    'description_bn', 'description_en', 'applicable_conditions',
    'reference_examples', 'expected_pronunciation', 'validation_method',
    'supported_ai_features', 'validation_status', 'expert_review_status'
  ];

  var ALLOWED_METHODS = [
    'timing', 'phoneme', 'phoneme_plus_timing', 'acoustic_attribute', 'none'
  ];

  var ALLOWED_STATUSES = [
    'validated', 'experimental', 'unverified', 'not_supported', 'runtime_determined'
  ];

  function createModule(core, dataset) {
    if (!core) throw new Error('tajweed-rules requires the STE core.');

    var catalog = (dataset && dataset.rules) ? dataset.rules : [];
    var byId = Object.create(null);
    var duplicates = [];
    var schemaProblems = [];

    for (var i = 0; i < catalog.length; i++) {
      var rule = catalog[i];
      for (var f = 0; f < REQUIRED_FIELDS.length; f++) {
        if (rule[REQUIRED_FIELDS[f]] === undefined) {
          schemaProblems.push(rule.rule_id + ' is missing ' + REQUIRED_FIELDS[f]);
        }
      }
      if (rule.validation_status && ALLOWED_STATUSES.indexOf(rule.validation_status) === -1) {
        schemaProblems.push(rule.rule_id + ' has unknown validation_status "' + rule.validation_status + '"');
      }
      if (rule.validation_method && ALLOWED_METHODS.indexOf(rule.validation_method) === -1) {
        schemaProblems.push(rule.rule_id + ' has unknown validation_method "' + rule.validation_method + '"');
      }
      if (byId[rule.rule_id]) {
        duplicates.push(rule.rule_id);
      } else {
        byId[rule.rule_id] = rule;
      }
    }

    /** Model calibration, when an AI model is attached. Never hard-coded. */
    var modelCalibration = null;

    /**
     * Resolve the status a `runtime_determined` rule actually has, using the
     * loaded model's calibration.
     *
     * The lookup is by the *capability* the rule depends on, taken from the
     * rule's own `supported_ai_features` — STE never hard-codes a mapping from a
     * rule id to a model head, because the model's statuses change between
     * builds. With no calibration attached the rule stays `unverified`; that is
     * the safe answer, not an unknown one.
     */
    function effectiveStatus(rule) {
      if (!rule) return null;
      if (rule.validation_status !== 'runtime_determined') return rule.validation_status;
      if (!modelCalibration) return 'unverified';

      var features = Array.isArray(rule.supported_ai_features) ? rule.supported_ai_features : [];
      var blocks = [];
      if (modelCalibration.blocks && typeof modelCalibration.blocks === 'object') {
        blocks.push(modelCalibration.blocks);
      }
      blocks.push(modelCalibration);

      for (var b = 0; b < blocks.length; b++) {
        var block = blocks[b];
        if (!block || typeof block !== 'object') continue;
        for (var i = 0; i < features.length; i++) {
          var entry = block[features[i]];
          if (entry && typeof entry.status === 'string') return entry.status;
        }
      }
      return 'unverified';
    }

    function resolve(ruleId) {
      var rule = byId[ruleId];
      if (!rule) return null;
      var copy = {};
      for (var k in rule) if (Object.prototype.hasOwnProperty.call(rule, k)) copy[k] = rule[k];
      copy.declared_validation_status = rule.validation_status;
      copy.validation_status = effectiveStatus(rule);
      return copy;
    }

    function tallyBy(field) {
      var out = {};
      for (var i = 0; i < catalog.length; i++) {
        var key = catalog[i][field];
        out[key] = (out[key] || 0) + 1;
      }
      return out;
    }

    function listByStatus(status) {
      return catalog.filter(function (r) {
        return effectiveStatus(r) === status;
      }).map(function (r) { return r.rule_id; });
    }

    var api = {
      version: '0.1.0',
      phase: 3,

      hasCatalog: function () { return catalog.length > 0; },

      getDatasetInfo: function () {
        if (!dataset) return { attached: false };
        return {
          attached: true,
          id: dataset.dataset ? dataset.dataset.id : null,
          version: dataset.dataset ? dataset.dataset.version : null,
          status: dataset.dataset ? dataset.dataset.status : null,
          statusNote: dataset.dataset ? dataset.dataset.status_note : null,
          provenance: dataset.dataset ? dataset.dataset.provenance : null,
          licence: dataset.dataset ? dataset.dataset.licence : null,
          ruleCount: catalog.length,
          schemaProblems: schemaProblems,
          duplicateIds: duplicates
        };
      },

      /** Resolver handed to the core's evidence gate. */
      resolve: resolve,

      getRule: function (ruleId) { return resolve(ruleId); },

      getAllRules: function () {
        return catalog.map(function (r) { return resolve(r.rule_id); });
      },

      listRuleIds: function () { return catalog.map(function (r) { return r.rule_id; }); },

      getRulesByCategory: function (category) {
        return catalog.filter(function (r) { return r.category === category; })
          .map(function (r) { return resolve(r.rule_id); });
      },

      getCategories: function () {
        var cats = [];
        for (var i = 0; i < catalog.length; i++) {
          if (cats.indexOf(catalog[i].category) === -1) cats.push(catalog[i].category);
        }
        return cats;
      },

      getSummary: function () {
        return {
          ruleCount: catalog.length,
          byValidationStatus: tallyBy('validation_status'),
          byExpertReviewStatus: tallyBy('expert_review_status'),
          byMethod: tallyBy('validation_method'),
          byCategory: tallyBy('category'),
          effectiveStatus: {
            validated: listByStatus('validated'),
            experimental: listByStatus('experimental'),
            unverified: listByStatus('unverified'),
            not_supported: listByStatus('not_supported')
          },
          modelCalibrationAttached: !!modelCalibration
        };
      },

      /**
       * Attach the loaded AI model's calibration so `runtime_determined` rules
       * can be resolved from real data. Passing null detaches it.
       */
      attachModelCalibration: function (calibration) {
        modelCalibration = calibration && typeof calibration === 'object' ? calibration : null;
        return { attached: !!modelCalibration };
      },

      hasModelCalibration: function () { return !!modelCalibration; },

      /** Rules STE is allowed to present as verified. Empty until Phase 10. */
      getVerifiableRuleIds: function () {
        return listByStatus('validated');
      },

      /** Does this rule make any claim STE cannot support? */
      isUnverifiable: function (ruleId) {
        var s = effectiveStatus(byId[ruleId]);
        return s === 'not_supported' || s === 'unverified';
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 3,
      kind: 'rules',
      validationStatus: 'unverified',
      capabilities: ['rule_catalog', 'rule_resolution', 'rule_status'],
      requires: [],
      api: api,
      validate: function () {
        if (!dataset) return 'No tajweed rule dataset supplied.';
        if (!Array.isArray(dataset.rules) || dataset.rules.length === 0) return 'Dataset has no rules.';
        if (duplicates.length > 0) return 'Duplicate rule ids: ' + duplicates.join(', ');
        if (schemaProblems.length > 0) return 'Schema problems: ' + schemaProblems.slice(0, 5).join('; ');
        return true;
      }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME, REQUIRED_FIELDS: REQUIRED_FIELDS };
});
