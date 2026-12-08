const assert = require('assert');
const { validateLlmResponse } = require('../server/eval/modelEvaluator');
const ExternalLLMClient = require('../server/providers/ExternalLLMClient');

async function runTests() {
  console.log('Testing External LLM API Contract & Schema Evaluator...');

  // Test 1: ExternalLLMClient offline health check
  const client = new ExternalLLMClient({ baseUrl: 'http://localhost:5999' });
  const health = await client.healthCheck();
  assert.strictEqual(health.healthy, false);
  console.log('  ✓ ExternalLLMClient healthCheck handles offline service without crashing');

  // Test 2: Model Evaluator rejects missing assessment
  const invalidPayload1 = { foo: 'bar' };
  const eval1 = validateLlmResponse(invalidPayload1);
  assert.strictEqual(eval1.isValid, false);
  assert(eval1.errors.some((e) => e.includes('assessment')));
  console.log('  ✓ validateLlmResponse rejects payloads missing assessment');

  // Test 3: Model Evaluator flags inverted timestamps
  const invalidPayload2 = {
    assessment: {
      overallAccuracyPercentage: 80,
      overallStatus: 'Needs Improvement',
    },
    issues: [
      {
        id: 'iss-1',
        category: 'script_mismatch',
        severity: 'warning',
        startSeconds: 15.0,
        endSeconds: 12.0, // Invalid: end precedes start
      },
    ],
  };
  const eval2 = validateLlmResponse(invalidPayload2);
  assert.strictEqual(eval2.isValid, false);
  assert(eval2.errors.some((e) => e.includes('cannot precede')));
  console.log('  ✓ validateLlmResponse detects chronologically inverted start/end timestamps');

  // Test 4: Model Evaluator detects ungrounded silence hallucinations
  const payloadWithSilence = {
    assessment: {
      overallAccuracyPercentage: 75,
      overallStatus: 'Needs Improvement',
    },
    issues: [
      {
        id: 'iss-1',
        category: 'audio_issue',
        severity: 'warning',
        title: 'Long silence gap',
        startTimestamp: '00:40',
        endTimestamp: '00:45',
        startSeconds: 40.0,
        endSeconds: 45.0,
      },
    ],
  };
  const deterministicEvidence = {
    dspSilences: [
      { startSeconds: 10.0, endSeconds: 14.0 }, // Silence at 10s, but LLM claimed 40s
    ],
  };
  const eval4 = validateLlmResponse(payloadWithSilence, deterministicEvidence);
  assert(eval4.warnings.some((w) => w.includes('corroborated by DSP')));
  console.log('  ✓ validateLlmResponse flags ungrounded audio silence claims not found by DSP');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
