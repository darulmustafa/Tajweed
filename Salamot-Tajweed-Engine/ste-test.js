/*!
 * STE Phase 1 test console.
 *
 * The console includes a single-reader, in-browser reference comparison demo.
 * It reports acoustic deviation only, not a tajweed verdict or numeric accuracy score.
 */
(function () {
  'use strict';

  var Core = window.SalamotTajweedEngine;
  var S = window.STE && window.STE.modules ? window.STE.modules : {};

  if (!Core) {
    document.body.innerHTML =
      '<p style="padding:2rem;font-family:system-ui">' +
      'STE core failed to load. Check that ste-core.js sits beside this page.</p>';
    return;
  }

  var engine = null;
  var data = { quran: null, rules: null };
  var micLease = null;
  var meterTimer = null;
  var lastReport = null;
  var readerRecorder = null;
  var readerLeaseId = null;
  var readerRecordingRole = null;
  var readerReferenceBlobs = [];
  var readerChunks = [];
  var discardReaderRecording = false;
  var readerTestBlob = null;
  var readerPreviewUrl = null;
  var readerComparisonBusy = false;

  var $ = function (id) { return document.getElementById(id); };

  /* ---------------- error surface ---------------- */

  function logError(label, err) {
    var list = $('errList');
    var empty = list.querySelector('.muted');
    if (empty) list.innerHTML = '';
    var li = document.createElement('li');
    li.className = 'err-item';
    var code = err && err.code ? err.code : 'error';
    var msg = err && err.message ? err.message : String(err);
    li.innerHTML = '<span class="err-code"></span> <span class="err-label"></span> <span class="err-msg"></span>';
    li.querySelector('.err-code').textContent = code;
    li.querySelector('.err-label').textContent = label;
    li.querySelector('.err-msg').textContent = msg;
    list.appendChild(li);
  }

  function clearErrors() {
    $('errList').innerHTML = '<li class="muted">No errors yet.</li>';
  }

  function guard(label, fn) {
    try {
      return fn();
    } catch (err) {
      logError(label, err);
      return null;
    }
  }

  /* ---------------- data loading ---------------- */

  function loadData() {
    return Promise.all([
      fetch('data/quran-reference.json').then(function (r) { return r.json(); }),
      fetch('data/tajweed-rules.json').then(function (r) { return r.json(); })
    ]).then(function (res) {
      data.quran = res[0];
      data.rules = res[1];
    }).catch(function (err) {
      logError('data load', err);
      throw err;
    });
  }

  /* ---------------- engine setup ---------------- */

  function createEngine() {
    engine = Core.create({ onReady: function () { /* no-op */ } });
    $('footVer').textContent = engine.version;
    renderStatus();
    renderModules();
    renderLocalEngine();
    updateSessionButtons();
  }

  /** Called once at module scope, before any data has loaded. */
  function initShell() {
    createEngine();
    bind();
    renderStatus();
    renderSession();
  }

  function registerModules() {
    if (!data.quran || !data.rules) {
      logError('register', new Error('Data files not loaded yet.'));
      return;
    }
    if (engine.hasModule('tajweed-rules')) {
      renderModules();
      return;
    }

    guard('quran-reference', function () {
      engine.registerModule(S.quranReference.createModule(engine, data.quran));
    });
    guard('tajweed-rules', function () {
      engine.registerModule(S.tajweedRules.createModule(engine, data.rules));
    });
    guard('audio-engine', function () {
      engine.registerModule(S.audioEngine.createModule(engine));
    });
    guard('local-recitation-engine', function () {
      var rulesMod = engine.getModule('tajweed-rules');
      engine.registerModule(S.localRecitationEngine.createModule(engine, {
        rules: rulesMod ? rulesMod.api : null
      }));
    });
    guard('timing-engine', function () {
      engine.registerModule(S.timingEngine.createModule(engine));
    });
    guard('evaluation-engine', function () {
      var rulesMod = engine.getModule('tajweed-rules');
      engine.registerModule(S.evaluationEngine.createModule(engine, {
        rules: rulesMod ? rulesMod.api : null
      }));
    });
    guard('feedback-engine', function () {
      var evalMod = engine.getModule('evaluation-engine');
      engine.registerModule(S.feedbackEngine.createModule(engine, {
        evaluation: evalMod ? evalMod.api : null
      }));
    });

    var rulesMod = engine.getModule('tajweed-rules');
    if (rulesMod) renderRules(rulesMod.api);
    renderStatus();
    renderModules();
    renderLocalEngine();
  }

  /* ---------------- rendering ---------------- */

  function kv(list, pairs) {
    list.innerHTML = pairs.map(function (p) {
      return '<div class="kv-row"><dt>' + p[0] + '</dt><dd>' + p[1] + '</dd></div>';
    }).join('');
  }

  function renderStatus() {
    var st = engine.getStatus();
    kv($('statusList'), [
      ['Engine', st.engineId],
      ['Version', st.version + ' (' + st.build + ')'],
      ['Modules registered', st.moduleCount],
      ['Modules ready', st.readyModuleCount],
      ['Active session', st.activeSessionId || '<span class="muted">none</span>'],
      ['Completed sessions', st.completedSessions],
      ['Score status', '<span class="badge badge-off">' + st.scoreStatus + '</span>']
    ]);
  }

  function renderModules() {
    var mods = engine.getModules();
    var list = $('moduleList');
    if (mods.length === 0) {
      list.innerHTML = '<li class="muted">No modules registered. STE can accept inputs but cannot verify anything.</li>';
      return;
    }
    list.innerHTML = mods.map(function (m) {
      var statusClass = m.status === 'ready' ? 'ok' : (m.status === 'blocked' ? 'warn' : 'bad');
      var valClass = /validated|experimental/.test(m.validationStatus) ? 'warn' : 'off';
      return '<li class="module-item">' +
        '<div class="module-head">' +
          '<code>' + m.name + '</code>' +
          '<span class="badge badge-' + statusClass + '">' + m.status + '</span>' +
        '</div>' +
        '<div class="module-meta small muted">' +
          'v' + m.version + ' · phase ' + (m.phase || '—') + ' · ' +
          '<span class="badge badge-' + valClass + '">' + m.validationStatus + '</span>' +
          (m.capabilities.length ? ' · ' + m.capabilities.join(', ') : '') +
          (m.missingDependencies.length ? ' · <strong>missing: ' + m.missingDependencies.join(', ') + '</strong>' : '') +
        '</div>' +
      '</li>';
    }).join('');
  }

  function renderLocalEngine() {
    var mod = engine.getModule('local-recitation-engine');
    var box = $('localEngineStatus');
    if (!mod) {
      box.innerHTML = '<p class="muted">Local engine module is not registered.</p>';
      return;
    }
    var status = mod.api.getStatus();
    var capabilities = mod.api.getCapabilities();
    var model = status.modelLoaded
      ? status.model.modelId + ' · v' + status.model.version
      : 'এখনো প্রশিক্ষিত মডেল সংযুক্ত নেই';
    var oneAyahStatus = S.oneAyahTemplateModel
      ? S.oneAyahTemplateModel.createModel().getStatus() : null;
    var oneAyahLabel = oneAyahStatus
      ? 'সূরা ফাতিহা ১:২ · ' + (oneAyahStatus.trained
          ? oneAyahStatus.trainingExampleCount + 'টি labeled sample'
          : 'প্রোটোটাইপ আছে; labeled sample দিয়ে এখনো train করা হয়নি')
      : 'এক-আয়াতের model file load হয়নি';
    box.innerHTML =
      '<p class="lead-warn"><strong>' + status.note + '</strong></p>' +
      '<dl class="kv">' +
        '<div class="kv-row"><dt>ইঞ্জিন</dt><dd>Salamot — প্রজেক্টের নিজস্ব</dd></div>' +
        '<div class="kv-row"><dt>চালানোর ধরন</dt><dd>' + status.execution + ' · একই অ্যাপের ভেতরে</dd></div>' +
        '<div class="kv-row"><dt>বাইরের inference সেবা</dt><dd>' +
          (status.externalNetworkAccess ? 'ব্যবহৃত' : 'ব্যবহৃত নয়') + '</dd></div>' +
        '<div class="kv-row"><dt>লোকাল audio features</dt><dd>' +
          (capabilities.localFeatureExtraction ? 'MFCC, শক্তি ও zero-crossing প্রস্তুত' : 'নেই') + '</dd></div>' +
        '<div class="kv-row"><dt>নিজস্ব মডেল</dt><dd>' + model + '</dd></div>' +
        '<div class="kv-row"><dt>এক-আয়াত মডেল</dt><dd>' + oneAyahLabel + '</dd></div>' +
        '<div class="kv-row"><dt>এক-পাঠকের ডেমো</dt><dd>নিজের reference-এর সাথে acoustic comparison; ভুলের প্রমাণ নয়</dd></div>' +
        '<div class="kv-row"><dt>নিয়মভিত্তিক ভুল শনাক্তকরণ</dt><dd>' +
          (status.analysisAvailable ? 'মডেল যুক্ত' : 'এখনো trained model নেই') + '</dd></div>' +
      '</dl>' +
      '<p class="small muted">শুধু threshold-পেরোনো অঞ্চল “যাচাই-প্রার্থী” হিসেবে দেখানো হবে; শিক্ষক-যাচাই ও evidence gate ছাড়া একে নিশ্চিত ভুল বলা হবে না।</p>';
  }

  function renderRules(api) {
    var summary = api.getSummary();
    $('rulesSummary').textContent =
      summary.ruleCount + ' rules · validated: ' + summary.effectiveStatus.validated.length +
      ' · not supported: ' + summary.effectiveStatus.not_supported.length +
      ' · unverified: ' + summary.effectiveStatus.unverified.length;

    $('rulesBody').innerHTML = api.getAllRules().map(function (r) {
      var cls = r.validation_status === 'validated' ? 'ok'
        : (r.validation_status === 'not_supported' ? 'bad' : 'off');
      return '<tr>' +
        '<td><strong>' + r.rule_name + '</strong><br><span class="small muted">' + r.rule_id + '</span></td>' +
        '<td class="small">' + r.category + '</td>' +
        '<td class="small">' + r.validation_method + '</td>' +
        '<td><span class="badge badge-' + cls + '">' + r.validation_status + '</span></td>' +
      '</tr>';
    }).join('');
  }

  function renderSession() {
    var s = engine.getActiveSession();
    if (!s) {
      kv($('sessionInfo'), [['Session', '<span class="muted">none</span>']]);
    } else {
      kv($('sessionInfo'), [
        ['Session id', s.id],
        ['Target', 'Surah ' + s.target.surah + ', ayah ' + s.target.ayahStart +
          (s.target.ayahEnd !== s.target.ayahStart ? '–' + s.target.ayahEnd : '')],
        ['Observations', s.observations.length]
      ]);
    }
    renderObservations();
    updateSessionButtons();
  }

  function renderObservations() {
    var s = engine.getActiveSession();
    var list = $('obsList');
    if (!s || s.observations.length === 0) {
      list.innerHTML = '<li class="muted">No observations yet.</li>';
      return;
    }
    list.innerHTML = s.observations.map(function (o) {
      var cls = o.status === 'possible_issue' ? 'bad'
        : (o.status === 'match' ? 'ok' : 'warn');
      var reasons = o.evidence && o.evidence.reasons.length
        ? '<div class="small muted">downgraded: ' + o.evidence.reasons.join(', ') + '</div>' : '';
      return '<li class="obs-item">' +
        '<div class="obs-head">' +
          '<span class="badge badge-' + cls + '">' + o.status + '</span>' +
          (o.demo ? ' <span class="badge badge-demo">DEMO</span>' : '') +
          '<span class="small muted"> ' + o.surah + ':' + o.ayah +
            (o.wordIndex ? ' w' + o.wordIndex : '') +
            ' · ' + (o.ruleId || 'no rule') +
            ' · ' + o.source +
            (o.aiConfidence !== null ? ' · conf ' + o.aiConfidence : '') +
          '</span>' +
        '</div>' + reasons +
      '</li>';
    }).join('');
  }

  function updateSessionButtons() {
    var has = !!engine.getActiveSession();
    $('btnFinish').disabled = !has;
    $('btnStart').disabled = has;
  }

  /* ---------------- session actions ---------------- */

  function readSessionTarget() {
    return {
      surah: Number($('inpSurah').value),
      ayahStart: Number($('inpAyahStart').value),
      ayahEnd: Number($('inpAyahEnd').value)
    };
  }

  function startSession() {
    clearErrors();
    var t = readSessionTarget();
    guard('startSession', function () {
      engine.startSession({ surah: t.surah, ayahStart: t.ayahStart, ayahEnd: t.ayahEnd });
      renderSession();
    });
  }

  function finishSession() {
    var report = guard('finishSession', function () { return engine.finishSession(); });
    if (!report) return;
    lastReport = report;
    $('reportJson').textContent = JSON.stringify(report, null, 2);
    $('reportMeta').textContent = report.reportId + ' · ' + report.dataClassification +
      ' · ' + report.summary.assessedObservations + ' assessed / ' +
      report.summary.demoObservations + ' demo';
    $('btnCopy').disabled = false;
    $('btnDownload').disabled = false;
    renderFeedback();
    renderSession();
  }

  function renderFeedback() {
    var mod = engine.getModule('feedback-engine');
    var box = $('feedbackOut');
    if (!mod) {
      box.innerHTML = '<p class="muted">Feedback module not registered.</p>';
      return;
    }
    var res = mod.api.buildFromEngine(engine);
    if (!res.available) {
      box.innerHTML = '<p class="muted">' + res.reason + '</p>';
      return;
    }
    var fb = res.feedback;
    var html = '';
    if (fb.demoWarning) {
      html += '<p class="demo-warning">' + fb.demoWarning.bn + '<br><span class="small">' +
        fb.demoWarning.en + '</span></p>';
    }
    html += '<p class="fb-headline">' + fb.headline.bn + '<br><span class="small muted">' +
      fb.headline.en + '</span></p>';
    html += '<ul class="fb-list">' + fb.items.map(function (it) {
      return '<li class="fb-item">' +
        '<div class="fb-top"><span class="badge badge-' +
          (it.certaintyLabel.key === 'possible_issue' ? 'bad' :
           it.certaintyLabel.key === 'match' ? 'ok' : 'warn') + '">' +
          it.certaintyLabel.bn + '</span>' +
          '<span class="small muted">' + (it.location || '') + '</span></div>' +
        (it.message ? '<p class="fb-msg">' + it.message.bn + '<br><span class="small muted">' +
          it.message.en + '</span></p>' : '') +
        (it.whyItMatters && it.whyItMatters.bn ? '<p class="small muted">' + it.whyItMatters.bn + '</p>' : '') +
      '</li>';
    }).join('') + '</ul>';
    html += '<p class="score-note"><strong>স্কোর নেই।</strong> ' + fb.scoreNote.bn +
      '<br><span class="small muted">' + fb.scoreNote.en + '</span></p>';
    html += '<p class="small muted fb-disclaimer">' + fb.disclaimer.bn + '</p>';
    box.innerHTML = html;
  }

  /* ---------------- observations ---------------- */

  function addSample(kind) {
    clearErrors();
    var s = engine.getActiveSession();
    if (!s) { logError('addObservation', { code: 'no_active_session', message: 'Start a session first.' }); return; }
    var base = {
      source: 'rule_engine',
      surah: s.target.surah,
      ayah: s.target.ayahStart,
      wordIndex: 2,
      ruleId: 'TJW-NT-001',
      audioTimeRange: { startMs: 1000, endMs: 1400 },
      aiConfidence: 0.94,
      demo: true,
      explanation: { bn: 'ডেমো নমুনা', en: 'Demo sample' }
    };

    if (kind === 'match') base.status = 'match';
    else if (kind === 'uncertain') base.status = 'uncertain';
    else if (kind === 'issue') { base.status = 'possible_issue'; base.source = 'ai_model'; }
    else if (kind === 'invalid') { base.status = 'definitely_wrong'; }

    var added = guard('addObservation', function () { return engine.addObservation(base); });
    if (added) {
      if (kind === 'issue') {
        proofOut('added as "' + added.status + '" despite status "possible_issue" — reasons: ' +
          added.evidence.reasons.join(', '));
      }
      renderSession();
    }
  }

  function proofOut(msg) {
    $('proofOut').textContent = msg;
  }

  function runProof(kind) {
    clearErrors();
    var s = engine.getActiveSession();
    if (!s) { proofOut('Start a session first.'); return; }

    var o = {
      status: 'possible_issue',
      source: 'ai_model',
      surah: s.target.surah,
      ayah: s.target.ayahStart,
      wordIndex: 2,
      ruleId: 'TJW-GH-001',
      aiConfidence: 0.99,
      audioTimeRange: { startMs: 800, endMs: 1200 },
      demo: true,
      explanation: { bn: 'প্রমাণ-গেট পরীক্ষা', en: 'Evidence gate test' }
    };

    if (kind === 'corroborated') o.corroboration = ['rule_engine'];
    if (kind === 'unsupported-rule') o.ruleId = 'TJW-MK-001';
    if (kind === 'unknown-rule') o.ruleId = 'TJW-DOES-NOT-EXIST';

    var added = guard('proof', function () { return engine.addObservation(o); });
    if (!added) return;

    var verb = added.status === 'possible_issue' ? 'ACCEPTED as an issue' : 'DOWNGRADED to "' + added.status + '"';
    proofOut('Demo claim: possible_issue with local-model confidence ' + o.aiConfidence + ' → ' + verb +
      '. Reasons: ' + (added.evidence.reasons.length ? added.evidence.reasons.join(', ') : 'none needed') + '.');
    renderSession();
  }

  /* ---------------- one-reader audio comparison demo ---------------- */

  function selectedFiles(id) {
    var field = $(id);
    return field && field.files ? Array.prototype.slice.call(field.files) : [];
  }

  function readerDemoError(code, message) {
    var err = new Error(message);
    err.code = code;
    return err;
  }

  function setReaderDemoResult(message, state) {
    var output = $('readerDemoResult');
    output.textContent = message;
    output.dataset.state = state || '';
  }

  function updateReaderDemoControls() {
    var references = selectedFiles('referenceAudioFiles').length + readerReferenceBlobs.length;
    var testFiles = selectedFiles('testAudioFile');
    var hasTest = !!readerTestBlob || testFiles.length > 0;
    var recording = !!readerRecorder || !!readerLeaseId;
    $('btnReaderCompare').disabled = readerComparisonBusy || recording || references === 0 || !hasTest;
    $('btnReaderRecordReference').disabled = recording || readerComparisonBusy || references >= 8;
    $('btnReaderRecordStart').disabled = recording || readerComparisonBusy;
    $('btnReaderRecordStop').disabled = !readerRecorder;
    $('referenceAudioFiles').disabled = recording || readerComparisonBusy;
    $('testAudioFile').disabled = recording || readerComparisonBusy;

    if (readerRecorder) {
      $('readerAudioStatus').textContent = readerRecordingRole === 'reference'
        ? 'সঠিক বলে চিহ্নিত reference take রেকর্ড হচ্ছে—শেষ হলে ব্রাউজার ট্যাবে থাকবে।'
        : 'টেস্ট তিলাওয়াত রেকর্ড হচ্ছে—শেষ হলে ব্রাউজার ট্যাবে থাকবে।';
    } else if (references || hasTest) {
      $('readerAudioStatus').textContent = references + 'টি reference · ' +
        (hasTest ? 'test audio প্রস্তুত' : 'এখন test audio দিন বা রেকর্ড করুন') +
        (references === 1 ? ' · ব্যক্তিগত variation calibrate করতে আরেকটি সঠিক reference দরকার' : '');
    } else {
      $('readerAudioStatus').textContent = 'অডিও এখনো বাছা হয়নি।';
    }
  }

  function readArrayBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      if (typeof FileReader === 'undefined') {
        reject(readerDemoError('file_read_unsupported', 'এই ব্রাউজারে অডিও ফাইল পড়া যায়নি।'));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(readerDemoError('file_read_failed', 'অডিও ফাইল পড়া যায়নি।')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function decodeAudioData(context, arrayBuffer) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      function success(value) {
        if (settled) return;
        settled = true;
        resolve(value);
      }
      function failure(error) {
        if (settled) return;
        settled = true;
        reject(readerDemoError('audio_decode_failed',
          error && error.message ? error.message : 'এই অডিও format browser-এ decode করা যায়নি।'));
      }
      try {
        var pending = context.decodeAudioData(arrayBuffer.slice(0), success, failure);
        if (pending && typeof pending.then === 'function') pending.then(success, failure);
      } catch (err) {
        failure(err);
      }
    });
  }

  function closeAudioContext(context) {
    if (!context || typeof context.close !== 'function') return;
    try {
      var closed = context.close();
      if (closed && typeof closed.catch === 'function') closed.catch(function () {});
    } catch (err) { /* Context is best-effort cleanup after local decoding. */ }
  }

  function extractFeaturesFromFile(file) {
    if (!file) return Promise.reject(readerDemoError('missing_audio_file', 'অডিও ফাইল বাছুন।'));
    if (file.size > 30 * 1024 * 1024) {
      return Promise.reject(readerDemoError('audio_file_too_large', 'একটি অডিও ফাইল ৩০ MB-এর কম হতে হবে।'));
    }
    var Context = window.AudioContext || window.webkitAudioContext;
    if (typeof Context !== 'function') {
      return Promise.reject(readerDemoError('audio_decode_unsupported', 'এই browser-এ Web Audio সমর্থিত নয়।'));
    }
    if (!S.localRecitationEngine || typeof S.localRecitationEngine.extractFeatures !== 'function') {
      return Promise.reject(readerDemoError('local_extractor_missing', 'নিজস্ব local audio extractor load হয়নি।'));
    }

    return readArrayBuffer(file).then(function (arrayBuffer) {
      var context;
      try { context = new Context(); }
      catch (err) { throw readerDemoError('audio_context_failed', err.message); }
      return decodeAudioData(context, arrayBuffer).then(function (decoded) {
        try {
          if (decoded.duration > 120) {
            throw readerDemoError('audio_too_long', 'একটি আয়াতের অডিও ১২০ সেকেন্ডের কম হতে হবে।');
          }
          var channels = Math.max(1, decoded.numberOfChannels || 1);
          var mono = new Float32Array(decoded.length);
          for (var channel = 0; channel < channels; channel++) {
            var channelData = decoded.getChannelData(channel);
            for (var i = 0; i < mono.length; i++) mono[i] += channelData[i] / channels;
          }
          return {
            features: S.localRecitationEngine.extractFeatures(mono, decoded.sampleRate),
            durationMs: decoded.duration * 1000
          };
        } finally {
          closeAudioContext(context);
        }
      }, function (err) {
        closeAudioContext(context);
        throw err;
      });
    });
  }

  function extractReferenceFeaturesSequentially(files, index, features) {
    if (index >= files.length) return Promise.resolve(features);
    return extractFeaturesFromFile(files[index]).then(function (decoded) {
      features.push(decoded.features);
      return extractReferenceFeaturesSequentially(files, index + 1, features);
    });
  }

  function formatDistance(value) {
    return typeof value === 'number' && isFinite(value) ? value.toFixed(4) : 'n/a';
  }

  function renderReaderComparison(result) {
    if (!result || !result.available) {
      setReaderDemoResult('তুলনা করা যায়নি: ' + (result && result.reason ? result.reason : 'অজানা সমস্যা।'), 'unavailable');
      return;
    }
    var distanceLine = 'নিকটতম reference distance: ' + formatDistance(result.nearestReferenceDistance) +
      ' · reference: ' + result.referenceCount;
    if (result.deviationStatus === 'possible_deviation') {
      setReaderDemoResult('সম্ভাব্য acoustic পার্থক্য: test take-টি আপনার reference-গুলোর observed variation-এর বাইরে। ' +
        'এটি তাজবিদের ভুলের প্রমাণ নয়। ' + distanceLine + ' · reference range: ' +
        formatDistance(result.maxReferenceDistance), 'possible_deviation');
    } else if (result.deviationStatus === 'within_reference_variation') {
      setReaderDemoResult('এই test take-টি reference-গুলোর observed acoustic variation-এর মধ্যে। ' +
        'এটি সঠিক তিলাওয়াতের নিশ্চয়তা নয়। ' + distanceLine + ' · reference range: ' +
        formatDistance(result.maxReferenceDistance), 'within_reference_variation');
    } else {
      setReaderDemoResult('দূরত্ব মাপা হয়েছে, কিন্তু একটি reference দিয়ে নিজের স্বাভাবিক variation calibrate করা যায় না। ' +
        'আরও একটি সঠিক reference যোগ করুন। ' + distanceLine, 'not_calibrated');
    }
  }

  function compareReaderAudio() {
    if (readerComparisonBusy) return;
    var referenceFiles = selectedFiles('referenceAudioFiles');
    var referenceSources = referenceFiles.concat(readerReferenceBlobs);
    var testFiles = selectedFiles('testAudioFile');
    var testFile = testFiles.length ? testFiles[0] : readerTestBlob;
    if (referenceSources.length < 1 || !testFile) {
      setReaderDemoResult('অন্তত একটি reference এবং একটি test recording দিন।', 'unavailable');
      updateReaderDemoControls();
      return;
    }
    if (referenceSources.length > 8) {
      setReaderDemoResult('সর্বোচ্চ ৮টি reference audio বাছুন।', 'unavailable');
      return;
    }

    readerComparisonBusy = true;
    updateReaderDemoControls();
    setReaderDemoResult('অডিও এই browser-এ decode ও তুলনা করা হচ্ছে…', 'working');
    extractReferenceFeaturesSequentially(referenceSources, 0, []).then(function (references) {
      return extractFeaturesFromFile(testFile).then(function (test) {
        var comparison = S.oneAyahTemplateModel.compareWithReferences(
          references, test.features, { surah: 1, ayah: 2, reading: "Hafs 'an Asim" }
        );
        renderReaderComparison(comparison);
      });
    }).catch(function (err) {
      logError('one-reader local audio comparison', err);
      setReaderDemoResult('অডিও process করা যায়নি: ' + (err.message || String(err)), 'unavailable');
    }).then(function () {
      readerComparisonBusy = false;
      updateReaderDemoControls();
    });
  }

  function revokeReaderPreview() {
    if (readerPreviewUrl) {
      try { URL.revokeObjectURL(readerPreviewUrl); } catch (err) { /* ignore */ }
      readerPreviewUrl = null;
    }
  }

  function previewReaderBlob(blob) {
    revokeReaderPreview();
    if (!blob || typeof URL.createObjectURL !== 'function') return;
    readerPreviewUrl = URL.createObjectURL(blob);
    $('readerTestPreview').src = readerPreviewUrl;
    $('readerTestPreview').hidden = false;
  }

  function releaseReaderLease() {
    if (!readerLeaseId) return;
    var audioModule = engine.getModule('audio-engine');
    if (audioModule) {
      try { audioModule.api.releaseLease(readerLeaseId); }
      catch (err) { logError('release one-reader recording lease', err); }
    }
    readerLeaseId = null;
  }

  function finishReaderRecording() {
    var recorder = readerRecorder;
    var role = readerRecordingRole;
    readerRecorder = null;
    readerRecordingRole = null;
    if (readerChunks.length && !discardReaderRecording) {
      var blob = new Blob(readerChunks, { type: recorder && recorder.mimeType ? recorder.mimeType : 'audio/webm' });
      if (role === 'reference') {
        readerReferenceBlobs.push(blob);
        setReaderDemoResult('Reference take যোগ হয়েছে। সঠিক take আরেকবার রেকর্ড করুন বা test take দিন।', 'ready');
      } else {
        readerTestBlob = blob;
        $('testAudioFile').value = '';
        previewReaderBlob(readerTestBlob);
        setReaderDemoResult('টেস্ট রেকর্ড শেষ। এখন রেফারেন্সের সাথে তুলনা চালান।', 'ready');
      }
    }
    readerChunks = [];
    discardReaderRecording = false;
    releaseReaderLease();
    updateReaderDemoControls();
  }

  function startReaderRecording(role) {
    role = role === 'reference' ? 'reference' : 'test';
    if (readerRecorder || readerLeaseId) return;
    var audioModule = engine.getModule('audio-engine');
    var Recorder = window.MediaRecorder;
    if (!audioModule || typeof Recorder !== 'function') {
      var unsupported = readerDemoError('recording_unsupported', 'এই browser-এ microphone recording সমর্থিত নয়; audio file upload করুন।');
      logError('one-reader recording', unsupported);
      setReaderDemoResult(unsupported.message, 'unavailable');
      return;
    }
    audioModule.api.acquireLease('one-reader-audio-demo').then(function (grant) {
      readerLeaseId = grant.leaseId;
      readerChunks = [];
      discardReaderRecording = false;
      readerRecordingRole = role;
      if (role === 'test') {
        readerTestBlob = null;
        $('testAudioFile').value = '';
        revokeReaderPreview();
      }
      try {
        readerRecorder = new Recorder(grant.stream);
        readerRecorder.ondataavailable = function (event) {
          if (event.data && event.data.size) readerChunks.push(event.data);
        };
        readerRecorder.onerror = function (event) {
          var err = event && event.error ? event.error : readerDemoError('recording_failed', 'রেকর্ডিং ব্যর্থ হয়েছে।');
          logError('one-reader recording', err);
          setReaderDemoResult(err.message || 'রেকর্ডিং ব্যর্থ হয়েছে।', 'unavailable');
          try {
            if (readerRecorder && readerRecorder.state !== 'inactive') readerRecorder.stop();
          } catch (stopError) {
            finishReaderRecording();
          }
        };
        readerRecorder.onstop = finishReaderRecording;
        readerRecorder.start();
        setReaderDemoResult(role === 'reference'
          ? 'সঠিক বলে চিহ্নিত reference take রেকর্ড চলছে। শেষ হলে “রেকর্ড থামান” চাপুন।'
          : 'টেস্ট রেকর্ড চলছে। আয়াত শেষ হলে “রেকর্ড থামান” চাপুন।', 'recording');
        updateReaderDemoControls();
      } catch (err) {
        readerRecorder = null;
        readerRecordingRole = null;
        releaseReaderLease();
        logError('one-reader recording', err);
        setReaderDemoResult('রেকর্ডিং শুরু করা যায়নি: ' + err.message, 'unavailable');
        updateReaderDemoControls();
      }
    }).catch(function (err) {
      logError('one-reader microphone', err);
      setReaderDemoResult(err.message || 'মাইক্রোফোন চালু করা যায়নি।', 'unavailable');
      updateReaderDemoControls();
    });
  }

  function stopReaderRecording() {
    if (!readerRecorder) return;
    try {
      if (readerRecorder.state !== 'inactive') readerRecorder.stop();
    } catch (err) {
      logError('stop one-reader recording', err);
      finishReaderRecording();
    }
  }

  function clearReaderAudio() {
    if (readerRecorder && readerRecorder.state !== 'inactive') {
      discardReaderRecording = true;
      try { readerRecorder.stop(); } catch (err) { /* release below */ }
    }
    readerRecorder = null;
    readerRecordingRole = null;
    readerChunks = [];
    readerReferenceBlobs = [];
    releaseReaderLease();
    readerTestBlob = null;
    revokeReaderPreview();
    $('referenceAudioFiles').value = '';
    $('testAudioFile').value = '';
    $('readerTestPreview').src = '';
    $('readerTestPreview').hidden = true;
    setReaderDemoResult('অন্তত একটি রেফারেন্স ও একটি টেস্ট রেকর্ডিং বেছে নিন।', '');
    updateReaderDemoControls();
  }

  /* ---------------- microphone lease ---------------- */

  function acquireMic() {
    var mod = engine.getModule('audio-engine');
    if (!mod) { logError('microphone', { code: 'no_module', message: 'Audio module not registered.' }); return; }
    clearErrors();
    mod.api.acquireLease('ste-test-console').then(function (res) {
      micLease = res.leaseId;
      $('btnMicOn').disabled = true;
      $('btnMicOff').disabled = false;
      $('micStatus').textContent = 'Lease ' + res.leaseId + ' held by "' + res.holder +
        '". Nothing is being recorded.';
      mod.api.startLevelMeter(micLease);
      meterTimer = setInterval(function () {
        var lvl = mod.api.getLevel();
        if (!lvl) return;
        var pct = Math.max(0, Math.min(100, ((lvl.dbfs + 60) / 60) * 100));
        $('meterFill').style.width = pct.toFixed(1) + '%';
      }, 100);
    }).catch(function (err) {
      logError('microphone', err);
      $('micStatus').textContent = err.code === 'unsupported'
        ? 'Microphone unavailable here (needs HTTPS or localhost). This is expected on this page.'
        : 'Microphone permission not granted. STE recorded nothing.';
    });
  }

  function releaseMic() {
    var mod = engine.getModule('audio-engine');
    if (!mod) return;
    if (meterTimer) { clearInterval(meterTimer); meterTimer = null; }
    mod.api.stopLevelMeter();
    mod.api.releaseLease(micLease);
    micLease = null;
    $('meterFill').style.width = '0%';
    $('btnMicOn').disabled = false;
    $('btnMicOff').disabled = true;
    $('micStatus').textContent = 'Lease released. Microphone is free for the existing tracker.';
  }

  /* ---------------- misc UI ---------------- */

  function updateAyahHint() {
    var surah = Number($('inpSurah').value);
    var count = Core.quran.getAyahCount(surah);
    if (count === null) {
      $('ayahHint').textContent = 'Surah must be 1–114.';
      return;
    }
    $('ayahHint').textContent = 'Surah ' + surah + ' has ' + count + ' ayahs.';
    $('inpAyahStart').max = count;
    $('inpAyahEnd').max = count;
  }

  function bind() {
    $('btnRefreshStatus').onclick = renderStatus;
    $('btnRegister').onclick = registerModules;
    $('btnDup').onclick = function () {
      clearErrors();
      guard('duplicate test', function () {
        engine.registerModule({ name: 'tajweed-rules', version: '0.1.0' });
      });
    };
    $('btnStart').onclick = startSession;
    $('btnFinish').onclick = finishSession;
    $('btnReset').onclick = function () {
      guard('reset', function () {
        engine.resetSession();
        lastReport = null;
        $('reportJson').textContent = '{ }';
        $('reportMeta').textContent = '';
        $('btnCopy').disabled = true;
        $('btnDownload').disabled = true;
        $('feedbackOut').innerHTML = '<p class="muted">Finish a session to see feedback.</p>';
        proofOut('');
        renderSession();
      });
    };

    $('btnObsMatch').onclick = function () { addSample('match'); };
    $('btnObsUncertain').onclick = function () { addSample('uncertain'); };
    $('btnObsIssue').onclick = function () { addSample('issue'); };
    $('btnObsInvalid').onclick = function () { addSample('invalid'); };

    Array.prototype.forEach.call($('proofButtons').children, function (btn) {
      btn.onclick = function () { runProof(btn.getAttribute('data-proof')); };
    });

    $('btnMicOn').onclick = acquireMic;
    $('btnMicOff').onclick = releaseMic;

    $('referenceAudioFiles').onchange = function () {
      setReaderDemoResult('Reference ফাইল বাছা হয়েছে। Test take দিন বা রেকর্ড করুন।', 'ready');
      updateReaderDemoControls();
    };
    $('testAudioFile').onchange = function () {
      var files = selectedFiles('testAudioFile');
      readerTestBlob = null;
      if (files.length) {
        previewReaderBlob(files[0]);
        setReaderDemoResult('Test ফাইল বাছা হয়েছে। লোকালি তুলনা চালাতে পারেন।', 'ready');
      } else {
        revokeReaderPreview();
        $('readerTestPreview').src = '';
        $('readerTestPreview').hidden = true;
      }
      updateReaderDemoControls();
    };
    $('btnReaderRecordReference').onclick = function () { startReaderRecording('reference'); };
    $('btnReaderRecordStart').onclick = function () { startReaderRecording('test'); };
    $('btnReaderRecordStop').onclick = stopReaderRecording;
    $('btnReaderCompare').onclick = compareReaderAudio;
    $('btnReaderClear').onclick = clearReaderAudio;
    setReaderDemoResult('অন্তত একটি রেফারেন্স ও একটি টেস্ট রেকর্ডিং বেছে নিন।', '');
    updateReaderDemoControls();

    $('btnCopy').onclick = function () {
      if (!lastReport) return;
      var txt = JSON.stringify(lastReport, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () {
          $('reportMeta').textContent = 'Copied to clipboard.';
        });
      }
    };
    $('btnDownload').onclick = function () {
      if (!lastReport) return;
      var blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'ste-report-' + lastReport.sessionId + '.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    };

    $('inpSurah').oninput = updateAyahHint;
    window.addEventListener('beforeunload', function () {
      if (readerRecorder && readerRecorder.state !== 'inactive') {
        try { readerRecorder.stop(); } catch (e) { /* release below */ }
      }
      releaseReaderLease();
      revokeReaderPreview();
      if (engine.getModule('audio-engine')) {
        try { engine.getModule('audio-engine').api.dispose(); } catch (e) { /* ignore */ }
      }
    });
  }

  /* ---------------- boot ---------------- */

  // Load data first, then build the engine. Registering before the datasets
  // arrive would log a spurious "data not loaded" error on every page open.
  function boot() {
    registerModules();
    renderStatus();
    renderSession();
    renderLocalEngine();
    updateAyahHint();
  }

  initShell();
  $('moduleList').innerHTML = '<li class="muted">Loading datasets…</li>';

  loadData().then(function () {
    boot();
  }).catch(function (err) {
    $('moduleList').innerHTML =
      '<li class="muted">Could not load data files. Open this page over HTTP ' +
      '(not file://), then reload.</li>';
    logError('boot', err);
  });
})();
