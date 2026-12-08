const assert = require('assert');
const {
  alignScriptWithSpokenAudio,
  normalizeWord,
  tokenize,
  stringSimilarity,
} = require('../server/alignmentEngine');

async function runTests() {
  console.log('Testing Speech Alignment & Multilingual Engine...');

  // Test 1: normalizeWord
  assert.strictEqual(normalizeWord('Hello!'), 'hello');
  assert.strictEqual(normalizeWord("Don't"), "don't");
  assert.strictEqual(normalizeWord('नमस्ते'), 'नमस्ते');
  assert.strictEqual(normalizeWord('Dosto,'), 'dosto');
  console.log('  ✓ normalizeWord handles English, punctuation, and Devanagari Hindi');

  // Test 2: stringSimilarity
  assert.strictEqual(stringSimilarity('worldwide', 'worldwide'), 1.0);
  assert(stringSimilarity('worldwide', 'everywhere') < 0.4);
  assert(stringSimilarity('platform', 'platfom') > 0.8);
  console.log('  ✓ stringSimilarity computes accurate Levenshtein distance ratio');

  // Test 3: Exact match produces zero discrepancies
  const script1 = 'Welcome to our platform today.';
  const spoken1 = [
    { text: 'Welcome to our platform today.', startSeconds: 0, endSeconds: 3.0 },
  ];
  const issues1 = alignScriptWithSpokenAudio(script1, spoken1, 'strict');
  assert.strictEqual(issues1.length, 0);
  console.log('  ✓ alignScriptWithSpokenAudio produces 0 issues on perfect match');

  // Test 4: Missing dialogue detection
  const script2 = 'Welcome to our platform. Today we will explore automation.';
  const spoken2 = [
    { text: 'Today we will explore automation.', startSeconds: 2.0, endSeconds: 5.0 },
  ];
  const issues2 = alignScriptWithSpokenAudio(script2, spoken2, 'balanced');
  assert(issues2.length >= 1);
  const missingIssue = issues2.find((i) => i.category === 'missing_dialogue');
  assert(missingIssue, 'Should detect missing dialogue');
  assert(missingIssue.expectedContent.includes('Welcome to our platform'));
  assert.strictEqual(missingIssue.confidence, 'confirmed');
  assert(missingIssue.timestampProvenance, 'Must have explicit timestamp provenance');
  console.log('  ✓ alignScriptWithSpokenAudio flags missing dialogue with evidence');

  // Test 5: Script mismatch substitution
  const script3 = 'Our services are available worldwide with ninety-nine percent uptime.';
  const spoken3 = [
    { text: 'Our services are available everywhere with ninety-nine percent uptime.', startSeconds: 10.0, endSeconds: 15.0 },
  ];
  const issues3 = alignScriptWithSpokenAudio(script3, spoken3, 'strict');
  assert(issues3.length >= 1);
  const mismatchIssue = issues3.find((i) => i.category === 'script_mismatch');
  assert(mismatchIssue, 'Should detect script mismatch');
  assert(mismatchIssue.expectedContent.includes('worldwide'));
  assert(mismatchIssue.actualContent.includes('everywhere'));
  console.log('  ✓ alignScriptWithSpokenAudio pinpoints substituted dialogue words');

  // Test 6: Hinglish and Contraction equivalence in balanced mode
  const script4 = "It is great to see you. Namaste dosto.";
  const spoken4 = [
    { text: "It's great to see you. Namaskar friends.", startSeconds: 0, endSeconds: 4.0 },
  ];
  const issues4Strict = alignScriptWithSpokenAudio(script4, spoken4, 'strict');
  const issues4Balanced = alignScriptWithSpokenAudio(script4, spoken4, 'balanced');
  assert(issues4Strict.length > issues4Balanced.length, 'Balanced mode should recognize contractions & Hinglish');
  console.log('  ✓ alignScriptWithSpokenAudio recognizes contractions and Hinglish equivalents in balanced mode');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
