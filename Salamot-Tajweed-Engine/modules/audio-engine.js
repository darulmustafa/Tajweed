/*!
 * STE module: audio-engine
 * Phase 4 groundwork. Phase 1 scope: a single-owner microphone LEASE plus a
 * level meter for the test page.
 *
 * WHY A LEASE AND NOT JUST getUserMedia()
 * The existing AL QURAN KAREEM app already has a microphone tracker. Two
 * independent getUserMedia() consumers fight over the device and can leave a
 * hot mic behind. This module therefore owns ONE stream and hands it out as
 * exclusive leases: at most one lease at a time, and everyone else is told who
 * holds it and when it is free.
 *
 * HONESTY CONTRACT
 *  - This module never uploads or persists audio. The test console may use the
 *    leased stream for an explicit temporary one-reader demo recording.
 *  - No phoneme analysis happens here. Audio feature extraction is handled by
 *    the separate project-owned local-recitation-engine once PCM is supplied.
 */
(function (root, factory) {
  'use strict';
  var lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  if (root && root.STE) root.STE.modules = root.STE.modules || {}, root.STE.modules.audioEngine = lib;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MODULE_NAME = 'audio-engine';

  function createModule(core, opts) {
    if (!core) throw new Error('audio-engine requires the STE core.');
    opts = opts || {};

    var stream = null;
    var lease = null;
    var leaseCounter = 0;
    var audioContext = null;
    var analyser = null;
    var meterTimer = null;
    var meterLevel = null;
    var lastError = null;
    var captured = false;

    function env() {
      var g = typeof globalThis !== 'undefined' ? globalThis : {};
      return {
        supported: !!(g.navigator && g.navigator.mediaDevices &&
                      typeof g.navigator.mediaDevices.getUserMedia === 'function' &&
                      typeof g.AudioContext !== 'undefined'),
        secureContext: typeof g.isSecureContext === 'boolean' ? g.isSecureContext : null
      };
    }

    function releaseStream() {
      if (meterTimer) { clearInterval(meterTimer); meterTimer = null; }
      meterLevel = null;
      if (analyser) { analyser = null; }
      if (stream) {
        try {
          stream.getTracks().forEach(function (t) { t.stop(); });
        } catch (e) { /* ignore */ }
        stream = null;
      }
      if (audioContext) {
        try { audioContext.close(); } catch (e) { /* ignore */ }
        audioContext = null;
      }
    }

    function stopMeter() {
      if (meterTimer) { clearInterval(meterTimer); meterTimer = null; }
      meterLevel = null;
      analyser = null;
    }

    var api = {
      version: '0.1.0',
      phase: 4,

      getCapabilities: function () {
        var e = env();
        return {
          supported: e.supported,
          secureContext: e.secureContext,
          recording: false,
          phonemeAnalysis: false,
          note: e.supported
            ? 'Exclusive microphone lease + level meter. The caller may make an explicit temporary recording from the granted stream.'
            : 'Microphone API unavailable. This is expected outside a browser or on a non-HTTPS origin.'
        };
      },

      isLeaseActive: function () { return !!lease; },

      getLeaseInfo: function () {
        return lease ? { id: lease.id, holder: lease.holder, acquiredAt: lease.acquiredAt } : null;
      },

      /**
       * Acquire the exclusive microphone lease.
       * @returns {Promise<{leaseId, holder, stream}>}
       * @throws  Error with .code = 'lease_busy' | 'unsupported' | 'permission_denied'
       */
      acquireLease: function (holder) {
        holder = holder || 'anonymous';
        if (lease) {
          var busy = new Error(
            'Microphone is already in use by "' + lease.holder + '" (lease ' + lease.id + '). ' +
            'Only one audio session may hold the microphone at a time.'
          );
          busy.code = 'lease_busy';
          busy.holder = lease.holder;
          return Promise.reject(busy);
        }
        var e = env();
        if (!e.supported) {
          var unsupported = new Error(
            'Microphone API unavailable. Requires a browser with getUserMedia over HTTPS (or localhost in development).'
          );
          unsupported.code = 'unsupported';
          return Promise.reject(unsupported);
        }

        return Promise.resolve()
          .then(function () {
            return navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
            });
          })
          .then(function (s) {
            stream = s;
            leaseCounter += 1;
            lease = {
              id: 'mic-lease-' + leaseCounter,
              holder: holder,
              acquiredAt: Date.now()
            };
            lastError = null;
            return { leaseId: lease.id, holder: holder, stream: s };
          })
          .catch(function (err) {
            lastError = { code: err && err.name ? err.name : 'error', message: err && err.message ? err.message : String(err) };
            var denied = new Error(
              'Microphone permission not granted (' + lastError.code + '). Nothing is recorded by STE.'
            );
            denied.code = 'permission_denied';
            denied.cause = lastError;
            throw denied;
          });
      },

      /** Release a lease. Passing a mismatched id is refused, so one holder
       *  cannot steal another's microphone. */
      releaseLease: function (leaseId) {
        if (!lease) return { released: false, reason: 'no_active_lease' };
        if (leaseId && lease.id !== leaseId) {
          var err = new Error('Lease id mismatch: "' + leaseId + '" does not own the microphone.');
          err.code = 'lease_mismatch';
          throw err;
        }
        stopMeter();
        releaseStream();
        var info = { id: lease.id, holder: lease.holder };
        lease = null;
        return { released: true, lease: info };
      },

      /** Live level in dBFS, sampled from an AnalyserNode. No audio is stored. */
      startLevelMeter: function (leaseId) {
        if (!lease) {
          var e1 = new Error('No microphone lease. Call acquireLease() first.');
          e1.code = 'no_lease';
          throw e1;
        }
        if (leaseId && lease.id !== leaseId) {
          var e2 = new Error('Lease id mismatch.');
          e2.code = 'lease_mismatch';
          throw e2;
        }
        if (meterTimer) return { running: true, alreadyRunning: true };

        var Ctx = (typeof AudioContext !== 'undefined') ? AudioContext
          : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
        if (!Ctx) {
          var e3 = new Error('AudioContext unavailable; cannot meter.');
          e3.code = 'unsupported';
          throw e3;
        }
        audioContext = new Ctx();
        var source = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser);
        var buffer = new Float32Array(analyser.fftSize);

        meterTimer = setInterval(function () {
          if (!analyser) return;
          analyser.getFloatTimeDomainData(buffer);
          var sum = 0;
          for (var i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
          var rms = Math.sqrt(sum / buffer.length);
          var db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
          meterLevel = { dbfs: db, at: Date.now() };
        }, 100);

        return { running: true, alreadyRunning: false };
      },

      stopLevelMeter: function () {
        stopMeter();
        return { running: false };
      },

      getLevel: function () { return meterLevel; },

      /** Explicit refusal: the audio engine does not analyse. */
      analyze: function () {
        return {
          available: false,
          reason: 'The microphone module currently provides a lease and level meter only. ' +
                  'Live capture is not connected to the project-owned local-recitation-engine yet.'
        };
      },

      /** Whether any microphone was ever acquired in this engine instance. */
      wasCaptured: function () { return captured; },

      getLastError: function () { return lastError; },

      /** Called on engine teardown. Never leaves a hot mic behind. */
      dispose: function () {
        stopMeter();
        releaseStream();
        lease = null;
        return { disposed: true };
      }
    };

    // Wrap acquire to record the fact for diagnostics (no permission bypass).
    var originalAcquire = api.acquireLease;
    api.acquireLease = function (holder) {
      return originalAcquire.call(api, holder).then(function (res) {
        captured = true;
        return res;
      });
    };

    return {
      name: MODULE_NAME,
      version: '0.1.0',
      phase: 4,
      kind: 'capture',
      validationStatus: 'experimental',
      capabilities: ['microphone_lease', 'level_meter'],
      requires: [],
      api: api,
      validate: function () { return true; }
    };
  }

  return { createModule: createModule, MODULE_NAME: MODULE_NAME };
});
