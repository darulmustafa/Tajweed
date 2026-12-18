#!/usr/bin/env node
/**
 * Run every STE core + local-engine test.
 *
 *   node Salamot-Tajweed-Engine/tests/run-all.js
 *
 * 1. ste-core.test.js  — 102 unit/integration tests (writes docs/test-results.json)
 * 2. ui-smoke.test.js  — drives ste-test.html in a minimal DOM
 *
 * Exit code 0 only when both suites pass.
 */
'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const suites = [
  { name: 'core + modules', file: path.join(__dirname, 'run-tests.js') },
  { name: 'test page (DOM)', file: path.join(__dirname, 'ui-smoke.test.js') }
];

let failed = 0;
for (const s of suites) {
  const res = spawnSync(process.execPath, [s.file], { stdio: 'inherit' });
  if (res.status !== 0) {
    failed += 1;
    console.log(`\n>>> suite "${s.name}" FAILED (exit ${res.status})`);
  }
}

console.log('\n' + '='.repeat(58));
console.log(failed === 0 ? 'ALL SUITES PASSED' : `${failed} SUITE(S) FAILED`);
console.log('='.repeat(58));
process.exitCode = failed === 0 ? 0 : 1;
