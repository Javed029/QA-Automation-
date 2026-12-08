const path = require('path');
const { generateFixtures } = require('./generateSyntheticMedia');

async function runAllTests() {
  console.log('\n=============================================================');
  console.log('       AutoQA Automated Test Suite & Verification Engine');
  console.log('=============================================================\n');

  // 1. Generate test fixtures
  generateFixtures();
  console.log('');

  const testSuites = [
    { name: 'Media Validation & Security Tests', path: './mediaValidator.test.js' },
    { name: 'Server API Endpoints & Route Handlers', path: './apiEndpoints.test.js' },
    { name: 'Audio DSP Tests', path: './audioDsp.test.js' },
    { name: 'Speech Alignment & Multilingual Tests', path: './alignmentEngine.test.js' },
    { name: 'Video Quality & Computer Vision Tests', path: './videoEngine.test.js' },
    { name: 'Audio-Video Synchronization Tests', path: './avSync.test.js' },
    { name: '5-Dimension Scoring Engine Tests', path: './scoreCalculator.test.js' },
    { name: 'Persistent Job Queue Tests', path: './jobQueue.test.js' },
    { name: 'Professional NLE Marker Export Tests', path: './nleExport.test.js' },
    { name: 'External LLM API Contract & Evaluator Tests', path: './externalLlmContract.test.js' },
    { name: 'AI Resilience, 503/429 Retry & Error Handling Tests', path: './aiRetry.test.js' },
    { name: 'Centralized Gemini Model Resolution & Permanent Error Tests', path: './test_model_resolution.js' },
  ];

  let passed = 0;
  let failed = 0;
  const results = [];

  for (const suite of testSuites) {
    try {
      const module = require(suite.path);
      await module.runTests();
      passed++;
      results.push({ name: suite.name, status: 'PASSED' });
      console.log('');
    } catch (err) {
      failed++;
      results.push({ name: suite.name, status: 'FAILED', error: err.message });
      console.error(`  ❌ FAIL: ${suite.name}`);
      console.error(`     Error: ${err.message}\n`);
    }
  }

  console.log('=============================================================');
  console.log(` Test Execution Summary: ${passed} PASSED, ${failed} FAILED (Total: ${testSuites.length})`);
  console.log('=============================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runAllTests();
}

module.exports = { runAllTests };
