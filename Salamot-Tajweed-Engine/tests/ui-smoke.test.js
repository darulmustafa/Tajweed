/**
 * Browser-free UI smoke test for ste-test.html.
 *
 * The console page is the primary deliverable of Phase 1, so it gets a real
 * automated check: this harness builds a minimal DOM, executes the page's
 * scripts in the same order as the HTML, then drives the buttons and asserts the
 * rendered output.
 *
 * It is not a substitute for a device test (real DOM, real microphone, real
 * Android WebView), and it does not claim to be. It does catch script errors,
 * missing element ids, broken load order and regressions in what the page shows.
 *
 * Run: node Salamot-Tajweed-Engine/tests/ui-smoke.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

/* ------------------------------------------------------------------ *
 * Minimal DOM
 * ------------------------------------------------------------------ */

function makeEl(tag) {
  const el = {
    tagName: tag,
    children: [],
    style: {},
    dataset: {},
    attrs: {},
    _text: '',
    _html: '',
    _clsMap: null,
    disabled: false,
    max: '',
    value: '',
    onclick: null,
    oninput: null,
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); this._html = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) {
      this._html = String(v);
      // Populate pseudo-children so querySelector('.class') resolves, the way a
      // real parser would create those nodes.
      this._clsMap = {};
      for (const m of String(v).matchAll(/class="([^"]+)"/g)) {
        for (const c of m[1].split(/\s+/)) {
          if (c && !this._clsMap[c]) this._clsMap[c] = makeEl('span');
        }
      }
      for (const _ of String(v).matchAll(/<li[^>]*>/g)) this.children.push(makeEl('li'));
    },
    appendChild(c) { this.children.push(c); return c; },
    querySelector(sel) {
      if (sel && sel[0] === '.') {
        const c = sel.slice(1);
        return (this._clsMap && this._clsMap[c]) || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    click() { if (this.onclick) this.onclick(); },
    addEventListener() {},
    removeEventListener() {},
    focus() {},
    blur() {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }
  };
  return el;
}

function deepText(el, out) {
  out = out || [];
  if (el._text) out.push(el._text);
  for (const c of (el.children || [])) deepText(c, out);
  if (el._clsMap) for (const k in el._clsMap) deepText(el._clsMap[k], out);
  return out.join(' ');
}

/* ------------------------------------------------------------------ *
 * Assertions + recording
 * ------------------------------------------------------------------ */

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, passed: true, error: null });
  } catch (err) {
    results.push({ name, passed: false, error: err.message });
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

/* ------------------------------------------------------------------ *
 * Boot the page
 * ------------------------------------------------------------------ */

const REQUIRED_IDS = [
  'demoBanner', 'statusList', 'moduleList', 'btnRegister', 'btnDup', 'inpSurah',
  'inpAyahStart', 'inpAyahEnd', 'ayahHint', 'btnStart', 'btnFinish', 'btnReset',
  'sessionInfo', 'proofButtons', 'proofOut', 'btnObsMatch', 'btnObsUncertain',
  'btnObsIssue', 'btnObsInvalid', 'obsList', 'rulesSummary', 'rulesBody',
  'btnReaderRecordReference', 'btnReaderRecordStart', 'btnReaderRecordStop', 'btnReaderCompare', 'btnReaderClear',
  'referenceAudioFiles', 'testAudioFile', 'readerTestPreview', 'readerAudioStatus', 'readerDemoResult',
  'btnMicOn', 'btnMicOff', 'meterFill', 'micStatus', 'localEngineStatus', 'errList',
  'btnCopy', 'btnDownload', 'reportMeta', 'reportJson', 'feedbackOut', 'footVer',
  'btnRefreshStatus'
];

function buildHarness() {
  const store = {};
  REQUIRED_IDS.forEach((id) => { store[id] = makeEl('div'); });
  store.inpSurah.value = '1';
  store.inpAyahStart.value = '1';
  store.inpAyahEnd.value = '1';
  store.btnFinish.disabled = true;
  store.btnMicOff.disabled = true;
  store.errList.innerHTML = '<li class="muted">No errors yet.</li>';
  store.proofButtons.children = ['high-confidence', 'corroborated', 'unsupported-rule', 'unknown-rule']
    .map((k) => { const b = makeEl('button'); b.attrs['data-proof'] = k; return b; });

  const sandbox = {
    console,
    document: {
      getElementById: (id) => store[id] || null,
      createElement: (t) => makeEl(t),
      querySelector: () => null,
      body: makeEl('body')
    },
    Blob: function () {},
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    fetch: (p) => {
      const file = path.join(ROOT, String(p).replace(/^\.?\//, ''));
      if (!fs.existsSync(file)) return Promise.reject(new Error('404 ' + p));
      return Promise.resolve({ json: () => Promise.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))) });
    },
    setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval() {},
    navigator: { mediaDevices: undefined, clipboard: null },
    addEventListener() {},
    isSecureContext: true,
    AudioContext: function TestAudioContext() {
      this.decodeAudioData = (arrayBuffer, onSuccess, onError) => {
        const kind = new Uint8Array(arrayBuffer)[0] || 1;
        const sampleRate = 16000;
        const length = 3200;
        const pcm = new Float32Array(length);
        for (let i = 0; i < length; i++) {
          const frequency = i < length / 2 ? 220 : (kind === 1 ? 440 : 880);
          pcm[i] = 0.25 * Math.sin(2 * Math.PI * frequency * i / sampleRate);
        }
        const decoded = {
          sampleRate,
          length,
          numberOfChannels: 1,
          duration: length / sampleRate,
          getChannelData: () => pcm
        };
        const pending = Promise.resolve(decoded);
        if (onSuccess) pending.then(onSuccess, onError);
        return pending;
      };
      this.close = () => Promise.resolve();
    },
    MediaRecorder: undefined
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  const files = [
    'ste-core.js',
    'modules/quran-reference.js',
    'modules/tajweed-rules.js',
    'modules/audio-engine.js',
    'modules/local-recitation-engine.js',
    'modules/one-ayah-template-model.js',
    'modules/timing-engine.js',
    'modules/evaluation-engine.js',
    'modules/feedback-engine.js',
    'ste-test.js'
  ];

  const scriptErrors = [];
  for (const f of files) {
    try {
      vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    } catch (err) {
      scriptErrors.push(`${f}: ${err.message}`);
    }
  }
  return { store, scriptErrors };
}

/* ------------------------------------------------------------------ *
 * Structural checks on the HTML itself
 * ------------------------------------------------------------------ */

check('every script tag points at a file that exists', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert(srcs.length >= 9, `expected >= 9 script tags, found ${srcs.length}`);
  srcs.forEach((src) => {
    assert(fs.existsSync(path.join(ROOT, src)), `missing script file: ${src}`);
  });
});

check('the page loads core before the modules', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  const coreIdx = html.indexOf('src="ste-core.js"');
  const modIdx = html.indexOf('src="modules/');
  const testIdx = html.indexOf('src="ste-test.js"');
  assert(coreIdx > -1 && modIdx > -1 && testIdx > -1, 'missing script reference');
  assert(coreIdx < modIdx, 'core must load before modules');
  assert(modIdx < testIdx, 'modules must load before the page controller');
});

check('the repository root has a homepage that links to the one-reader demo', () => {
  const homepage = fs.readFileSync(path.join(ROOT, '..', 'index.html'), 'utf8');
  assert(homepage.includes('<html lang="bn">'), 'root homepage must declare Bengali');
  assert(homepage.includes('এক-পাঠক ডেমো খুলুন'), 'homepage needs a clear demo action');
  assert(homepage.includes('href="Salamot-Tajweed-Engine/ste-test.html#one-reader-demo"'),
    'homepage demo action must point directly to the audio panel');
  const demo = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  assert(demo.includes('id="one-reader-demo"'), 'the linked audio panel needs an anchor id');
  const server = fs.readFileSync(path.join(ROOT, 'dev-server.js'), 'utf8');
  assert(server.includes("urlPath = '/index.html'"), 'dev server root must serve the homepage');
});

check('the page declares itself a no-index test page with a DEMO banner', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  assert(html.includes('noindex'), 'test page must not be indexed');
  assert(/DEMO/.test(html), 'DEMO banner text missing');
  assert(html.includes('lang="bn"'), 'page language missing');
});

check('the page stylesheet exists and has no external network dependencies', () => {
  const css = fs.readFileSync(path.join(ROOT, 'ste-styles.css'), 'utf8');
  assert(!/@import\s+url\(\s*["']?https?:/.test(css), 'stylesheet must not import remote CSS');
  assert(!/url\(\s*["']?https?:/.test(css), 'stylesheet must not reference remote assets');
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  assert(!/<link[^>]+href="https?:/.test(html), 'page must not load remote stylesheets');
  assert(!/<script[^>]+src="https?:/.test(html), 'page must not load remote scripts');
  assert(/connect-src 'self'/.test(html), 'CSP must block cross-origin network connections');
  assert(/script-src 'self'/.test(html), 'CSP must allow only same-origin scripts');
});

check('the local engine has no network client and the dev server sends a same-origin CSP', () => {
  const localEngine = fs.readFileSync(path.join(ROOT, 'modules', 'local-recitation-engine.js'), 'utf8');
  assert(!/\b(fetch|XMLHttpRequest|WebSocket)\b/.test(localEngine), 'local engine must not make network requests');
  const server = fs.readFileSync(path.join(ROOT, 'dev-server.js'), 'utf8');
  assert(server.includes("'Content-Security-Policy'"), 'dev server CSP response header missing');
  assert(server.includes("connect-src 'self'"), 'dev server must disallow cross-origin connections');
});

check('one-reader demo offers local reference and test-audio controls with an honest disclaimer', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  assert(/id="referenceAudioFiles" type="file" accept="audio\/\*" multiple/.test(html),
    'reference audio input must allow multiple local recordings');
  assert(/id="testAudioFile" type="file" accept="audio\/\*"/.test(html),
    'test audio upload input missing');
  assert(html.includes('btnReaderRecordReference') && html.includes('btnReaderRecordStart') &&
    html.includes('btnReaderRecordStop'), 'reference/test recording controls missing');
  assert(html.includes('does not identify a tajweed rule or prove an error'),
    'the comparison must not claim a tajweed verdict');
});

check('every element id used by the controller exists in the HTML', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ste-test.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'ste-test.js'), 'utf8');
  const used = new Set();
  for (const m of js.matchAll(/\$\('([A-Za-z0-9_]+)'\)/g)) used.add(m[1]);
  const missing = [...used].filter((id) => !html.includes(`id="${id}"`));
  assert(missing.length === 0, 'ids used in JS but absent from HTML: ' + missing.join(', '));
});

/* ------------------------------------------------------------------ *
 * Runtime checks
 * ------------------------------------------------------------------ */

const { store, scriptErrors } = buildHarness();

check('all page scripts execute without throwing', () => {
  assert(scriptErrors.length === 0, scriptErrors.join('; '));
});

function afterBoot(fn) {
  setTimeout(() => {
    try { fn(); } catch (err) {
      results.push({ name: 'fatal during UI drive', passed: false, error: err.message });
      report();
    }
  }, 300);
}

function report() {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  console.log('\nSTE UI smoke test (ste-test.html)');
  console.log('='.repeat(58));
  results.forEach((r) => {
    console.log(`  [${r.passed ? 'PASS' : 'FAIL'}] ${r.name}`);
    if (!r.passed) console.log(`         -> ${r.error}`);
  });
  console.log('='.repeat(58));
  console.log(`TOTAL: ${results.length}   PASSED: ${passed}   FAILED: ${failed}`);
  process.exitCode = failed === 0 ? 0 : 1;
}

afterBoot(() => {
  const html = (id) => store[id].innerHTML || store[id].textContent || '';

  check('engine status renders the engine id and version', () => {
    assert(html('statusList').includes('salamot-tajweed-engine'), 'engine id missing');
    assert(html('statusList').includes('0.1.0'), 'version missing');
    assert(html('statusList').includes('not_available'), 'score status must be shown as unavailable');
  });

  check('all seven modules render', () => {
    const list = html('moduleList');
    ['quran-reference', 'tajweed-rules', 'audio-engine', 'local-recitation-engine',
      'timing-engine', 'evaluation-engine', 'feedback-engine'].forEach((n) => {
      assert(list.includes(n), `module not rendered: ${n}`);
    });
  });

  check('the rule table renders real rules with honest statuses', () => {
    const body = html('rulesBody');
    assert(body.includes('Izhar Halqi'), 'expected a known rule name');
    assert(!body.includes('badge-ok">validated'), 'no rule may display as validated');
  });

  check('the local engine panel states no external service is used and no trained model is attached', () => {
    const panel = html('localEngineStatus');
    assert(panel.includes('প্রজেক্টের নিজস্ব'), 'in-house engine label missing');
    assert(panel.includes('ব্যবহৃত নয়'), 'remote-service policy missing');
    assert(panel.includes('প্রশিক্ষিত মডেল সংযুক্ত নেই'), 'missing-model status must be explicit');
    assert(panel.includes('সূরা ফাতিহা ১:২'), 'one-ayah prototype target must be visible');
    assert(panel.includes('labeled sample দিয়ে এখনো train করা হয়নি'), 'untrained prototype status must be explicit');
    assert(panel.includes('নিজের reference-এর সাথে acoustic comparison'), 'one-reader comparison capability must be explicit');
    assert(panel.includes('এখনো trained model নেই'), 'rule-specific detection must remain marked untrained');
  });

  check('one-reader demo waits for local reference and test audio before comparison', () => {
    assert(store.btnReaderCompare.disabled === true, 'compare must stay disabled until audio is selected');
    assert(store.readerAudioStatus.textContent.includes('অডিও এখনো বাছা হয়নি'));
    assert(store.readerDemoResult.textContent.includes('টেস্ট রেকর্ডিং'));
  });

  check('one-reader recording gracefully falls back to audio file upload when MediaRecorder is absent', () => {
    store.btnReaderRecordReference.onclick();
    assert(store.readerDemoResult.textContent.includes('audio file upload'));
  });

  check('the ayah hint reflects the real Kufi verse count', () => {
    assert(html('ayahHint').includes('7 ayahs'), 'surah 1 hint wrong: ' + html('ayahHint'));
  });

  check('starting a session renders the target', () => {
    store.btnStart.onclick();
    assert(html('sessionInfo').includes('Surah 1'), 'session target not rendered');
  });

  check('a sample observation is labelled DEMO and downgraded', () => {
    store.btnObsIssue.onclick();
    const obs = html('obsList');
    assert(obs.includes('DEMO'), 'DEMO badge missing');
    assert(obs.includes('downgraded'), 'issue must be shown as downgraded');
  });

  check('the high-confidence local-model proof shows a refusal, not a detection', () => {
    store.proofButtons.children[0].onclick();
    assert(/DOWNGRADED/.test(store.proofOut.textContent),
      'expected a downgrade message, got: ' + store.proofOut.textContent);
  });

  check('an unknown rule id is refused with a reason', () => {
    store.proofButtons.children[3].onclick();
    assert(/unknown_rule_id/.test(store.proofOut.textContent),
      'expected unknown_rule_id, got: ' + store.proofOut.textContent);
  });

  check('finishing a session renders a report with score null and a demo classification', () => {
    store.btnFinish.onclick();
    const rep = store.reportJson.textContent;
    assert(rep.includes('"score": null'), 'report must carry score: null');
    assert(rep.includes('"scoreStatus": "not_available"'), 'scoreStatus missing');
    assert(rep.includes('demo_only'), 'demo classification missing: ');
    assert(rep.includes('"schemaVersion": "ste-report/v1"'), 'schema version missing');
  });

  check('feedback on demo data shows the demo warning and refuses a score', () => {
    const fb = html('feedbackOut');
    assert(fb.includes('ডেমো'), 'Bengali demo warning missing');
    assert(fb.includes('স্কোর নেই'), 'Bengali no-score note missing');
    assert(!/\bscore:\s*\d/.test(fb), 'feedback must not print a numeric score');
  });

  check('a duplicate module registration surfaces its error code', () => {
    store.btnDup.onclick();
    const errs = store.errList.children.map((c) => deepText(c)).join(' | ');
    assert(errs.includes('duplicate_module'), 'duplicate error not surfaced: ' + errs);
  });

  // The microphone path rejects asynchronously, so it needs its own tick before
  // we can assert on the rendered result.
  check('a microphone attempt fails cleanly and says nothing was recorded', () => { /* see below */ });

  check('reset clears the report viewer and the feedback panel', () => {
    store.btnReset.onclick();
    assert(store.reportJson.textContent.trim() === '{ }', 'report viewer not cleared');
    assert(html('feedbackOut').includes('Finish a session'), 'feedback not reset');
  });

  // Run the complete browser-side pipeline with a tiny fake decoder: local
  // reference files plus a different synthetic test take must be compared.
  function mockAudioFile(kind, name) {
    return {
      name,
      size: 1,
      type: 'audio/wav',
      arrayBuffer: () => Promise.resolve(new Uint8Array([kind]).buffer)
    };
  }
  store.referenceAudioFiles.files = [mockAudioFile(1, 'reference-a.wav'), mockAudioFile(1, 'reference-b.wav')];
  store.testAudioFile.files = [mockAudioFile(2, 'test.wav')];
  store.referenceAudioFiles.onchange();
  store.testAudioFile.onchange();
  store.btnReaderCompare.onclick();

  // Microphone: async rejection must surface a code and an explanation.
  store.btnMicOn.onclick();
  setTimeout(() => {
    const comparisonText = store.readerDemoResult.textContent;
    const comparisonPassed = comparisonText.includes('সম্ভাব্য acoustic পার্থক্য') &&
      comparisonText.includes('তাজবিদের ভুলের প্রমাণ নয়');
    results.push({
      name: 'uploaded reference and test audio are compared locally without claiming a Tajweed error',
      passed: comparisonPassed,
      error: comparisonPassed ? null : comparisonText
    });

    const idx = results.findIndex((r) => r.name === 'a microphone attempt fails cleanly and says nothing was recorded');
    try {
      const lastError = store.errList.children[store.errList.children.length - 1];
      assert(lastError && lastError._clsMap && lastError._clsMap['err-code'].textContent === 'unsupported',
        'microphone error code not surfaced');
      assert(lastError._clsMap['err-label'].textContent === 'microphone', 'expected microphone error label');
      assert(/not granted|unavailable/.test(html('micStatus')), 'mic status not explained');
      results[idx] = { name: results[idx].name, passed: true, error: null };
    } catch (err) {
      results[idx] = { name: results[idx].name, passed: false, error: err.message };
    }
    report();
  }, 50);
});
