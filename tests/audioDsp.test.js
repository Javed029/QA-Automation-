const assert = require('assert');
const { formatTime, analyzeAudioDsp, inspectAudioStream } = require('../server/audioDsp');

async function runTests() {
  console.log('Testing Audio DSP Engine...');

  // Test 1: formatTime utility
  assert.strictEqual(formatTime(0), '00:00');
  assert.strictEqual(formatTime(65), '01:05');
  assert.strictEqual(formatTime(3600), '60:00');
  assert.strictEqual(formatTime(-5), '00:00');
  assert.strictEqual(formatTime(NaN), '00:00');
  console.log('  ✓ formatTime converts seconds accurately');

  // Test 2: Audio DSP with nonexistent media handles error gracefully
  const dspMissing = await analyzeAudioDsp('nonexistent_audio_file.mp3');
  assert.strictEqual(dspMissing.available, false);
  assert.strictEqual(Array.isArray(dspMissing.silences), true);
  assert.strictEqual(Array.isArray(dspMissing.dspIssues), true);
  console.log('  ✓ analyzeAudioDsp handles missing files gracefully');

  // Test 3: Audio stream inspection fallback
  const streamInfo = await inspectAudioStream('nonexistent.mp3');
  assert.strictEqual(typeof streamInfo.sampleRate, 'number');
  assert.strictEqual(typeof streamInfo.channels, 'string');
  console.log('  ✓ inspectAudioStream returns structured fallback');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
