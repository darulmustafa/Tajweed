/*!
 * STE module: ai-adapter
 * Phase 5 groundwork. This is a CAPABILITY PROBE + CONTRACT, not an integration.
 *
 * NOTHING HERE GUESSES AN SDK API. Every documented fact below was read from
 * https://sdk.quranlab.ai/docs (fetched 2026-12-14) and is cited in
 * docs/AI-MODEL-RESEARCH.md. The adapter never calls the SDK itself; if the SDK
 * is present on the page it may be surfaced as a provider, but STE does not
 * fabricate a client, a key, or an inference call.
 *
 * The provider contract exists so a future Quran-specific model can be added
 * without touching the core (section 3 of the project brief).
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.aiAdapter = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'ai-adapter';

  /**
   * What the brief asked us to verify about Quran Lab's TajweedFormer V4.
   * `null` means "not tested by us" and is never rendered as a pass.
   */
  function quranLabEvaluation() {
    return {
      providerId: 'quranlab-tajweedformer-v4',
      providerName: 'Quran Lab — TajweedFormer V4',
      documentationUrl: 'https://sdk.quranlab.ai/docs',
      documentedOn: '2026-12-14',
      checked: [
        {
          question: 'Is a Web SDK genuinely available?',
          answer: 'yes',
          detail: 'Documented web SDK: one script from https://web.quranlab.ai/4/loader.js, with a mirror at web2.quranlab.ai. npm package @quran-lab/tajweedformer (4.1.2 at time of reading).'
        },
        {
          question: 'What is the current API surface?',
          answer: 'documented',
          detail: 'QuranLab.TajweedClient.create({ key }) -> client.model() -> model.listen({ endOnSilenceMs }) -> for await (chunk of session.chunks) chunk.decoded.text. Also model.session() + session.push(samples) for supplied audio. Not exercised by STE yet.'
        },
        {
          question: 'Does it run in Android Chrome and Android WebView?',
          answer: 'not_tested',
          detail: 'The SDK runs in a browser page behind a hidden frame and needs a secure context. Android WebView frames and microphone permission behaviour must be measured on a device before STE claims support.'
        },
        {
          question: 'Can it be used through HopWeb?',
          answer: 'not_tested',
          detail: 'HopWeb is a WebView host. The same two risks apply: secure-context/frame support and getUserMedia permission plumbing.'
        },
        {
          question: 'First download size',
          answer: 'documented',
          detail: '55.5 MB over the network, 68.4 MB on disk, for the CPU set at the default context c16_l64. Download starts at the first client.model() or client.prefetch().'
        },
        {
          question: 'RAM / CPU requirement',
          answer: 'partially_documented',
          detail: 'The CPU engine runs on every phone; the docs quote a model open of 692 ms on an entry-level Android phone and chunk responses every 320 ms. No RAM figure is published, so STE must measure it on the target device.'
        },
        {
          question: 'Offline capability',
          answer: 'yes_after_first_run',
          detail: 'After one successful online start the model is kept in the browser\'s storage for the site and works offline. A first run with no network fails with needs_connection.'
        },
        {
          question: 'Licence and commercial terms',
          answer: 'documented_with_constraints',
          detail: 'SDK licences are NPL-1.3. The model may not be charged for, and its output may never be presented as a religious ruling on anyone\'s recitation. STE already never presents output that way.'
        },
        {
          question: 'Key and origin security',
          answer: 'documented',
          detail: 'A web key is public by design and is restricted to exact https origins. Each origin registers as its own app. STE must never embed a key in source; it is supplied at runtime and never logged.'
        },
        {
          question: 'Which tajweed features can actually be detected?',
          answer: 'partially',
          detail: 'Model outputs: 12 heads (log_probs, inter1/inter4, id, timing, gem, attr_tafkheem, attr_ghunna, attr_qalqalah, attr_face, boundary, conf) over a 38-token vocabulary. In this release gemination is marked off, qalqalah experimental, and attr_ghunna / attr_tafkheem have no validated thresholds.'
        },
        {
          question: 'Reliability of model output',
          answer: 'thresholds_ship_as_data',
          detail: 'calibration.json ships with the model and carries per-class thresholds and a status of validated/experimental/unverified/off. STE must read thresholds from the loaded model and never hard-code them.'
        },
        {
          question: 'False positive / false negative rates',
          answer: 'not_measured_by_us',
          detail: 'The docs name four threshold sets fitted to a target false-alarm rate and describe madd-lazim and madd-muttasil as the weakest classes. STE has run no evaluation, so it claims no accuracy figure.'
        }
      ],
      licenceObligations: [
        'Never present model output as a religious ruling on a recitation.',
        'Never charge for the model, access to it, or any feature it powers.',
        'Read thresholds and statuses from the loaded model at runtime.'
      ],
      adoptionDecision: {
        status: 'not_integrated',
        reason: 'Phase 1 deliberately ships no model integration. With no key, no model download and no measured accuracy, claiming AI analysis would be false.',
        prerequisites: [
          'Creator obtains a web key and registers the production origin with Quran Lab.',
          'Device test on target Android hardware over HTTPS for frame support, permission flow and first-load time.',
          'STE measures its own false-alarm rate on correct recitation before any flag is shown to a learner.',
          'Expert review (Phase 10) of every rule STE intends to flag.'
        ]
      }
    };
  }

  function createModule(core) {
    if (!core) throw new Error('ai-adapter requires the STE core.');

    var providers = Object.create(null);
    var activeProviderId = null;

    /**
     * Provider contract. A provider must implement these; anything missing is
     * reported rather than assumed.
     */
    var REQUIRED_PROVIDER_METHODS = ['getCapabilities', 'getModelInfo'];

    function registerProvider(p) {
      if (!p || typeof p !== 'object') throw new Error('Provider must be an object.');
      if (!p.providerId) throw new Error('Provider needs a providerId.');
      var missing = REQUIRED_PROVIDER_METHODS.filter(function (m) { return typeof p[m] !== 'function'; });
      if (missing.length > 0) {
        throw new Error('Provider "' + p.providerId + '" is missing: ' + missing.join(', '));
      }
      providers[p.providerId] = p;
      return { providerId: p.providerId, registered: true, missing: [] };
    }

    var api = {
      version: '0.1.0',
      phase: 5,

      /** Is a real Quran-specific model wired up and ready? Phase 1: no. */
      isModelAvailable: function () {
        if (!activeProviderId) return false;
        var p = providers[activeProviderId];
        return !!(p && typeof p.isReady === 'function' && p.isReady());
      },

      getActiveProvider: function () {
        return activeProviderId ? providers[activeProviderId].providerId : null;
      },

      listProviders: function () { return Object.keys(providers); },

      registerProvider: registerProvider,

      /**
       * Activate a registered provider, or deactivate with null.
       * An unregistered id is refused loudly — a silent no-op here would let a
       * caller believe a model is wired up when it is not.
       */
      setActiveProvider: function (providerId) {
        if (providerId === null || providerId === undefined) {
          activeProviderId = null;
          return { active: null };
        }
        if (!providers[providerId]) {
          var err = new Error('Unknown provider "' + providerId + '". Register it first.');
          err.code = 'unknown_provider';
          throw err;
        }
        activeProviderId = providerId;
        return { active: activeProviderId };
      },

      /** What the page should tell the user about AI status. */
      getStatus: function () {
        return {
          modelIntegrated: false,
          providerActive: activeProviderId,
          headline: 'No Quran-specific AI model is integrated in this build.',
          consequence: 'Every AI-sourced observation must therefore stay "uncertain" — ' +
                       'STE cannot verify it. This is enforced by the evidence gate, not by ' +
                       'trust in the caller.',
          evaluation: quranLabEvaluation()
        };
      },

      getQuranLabEvaluation: quranLabEvaluation,

      /** The same refusal as audio-engine, one layer up. */
      analyze: function () {
        return {
          available: false,
          reason: 'No model provider is active. STE will not simulate inference.'
        };
      },

      /** Model calibration belongs to the rules module; no copying into code. */
      attachCalibrationToRules: function (rulesModule, calibration) {
        if (!rulesModule || !rulesModule.api || typeof rulesModule.api.attachModelCalibration !== 'function') {
          throw new Error('A registered tajweed-rules module is required.');
        }
        return rulesModule.api.attachModelCalibration(calibration);
      }
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 5,
      kind: 'ai',
      validationStatus: 'unverified',
      capabilities: ['provider_registry', 'capability_probe'],
      requires: [],
      api: api,
      validate: function () { return true; }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME, quranLabEvaluation: quranLabEvaluation };
});
