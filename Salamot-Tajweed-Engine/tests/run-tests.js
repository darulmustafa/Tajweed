#!/usr/bin/env node
/**
 * Runner for the STE core + local-engine test suite.
 *
 *   node Salamot-Tajweed-Engine/tests/run-tests.js
 *
 * Exits 0 when every test passes, 1 otherwise. No dependencies required.
 */
'use strict';

const path = require('path');

require(path.join(__dirname, 'ste-core.test.js'));
