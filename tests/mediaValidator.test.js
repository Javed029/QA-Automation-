const assert = require('assert');
const path = require('path');
const fs = require('fs');
const {
  isAllowedExtension,
  verifyMagicBytes,
  sanitizeFilename,
  isSafeBasename,
} = require('../server/mediaValidator');

async function runTests() {
  console.log('Testing Media & Header Validation Engine...');

  // Test 1: isAllowedExtension
  assert.strictEqual(isAllowedExtension('video.mp4', 'video'), true);
  assert.strictEqual(isAllowedExtension('audio.wav', 'audio'), true);
  assert.strictEqual(isAllowedExtension('script.pdf', 'document'), true);
  assert.strictEqual(isAllowedExtension('subtitles.srt', 'document'), true);
  assert.strictEqual(isAllowedExtension('malicious.exe', 'any'), false);
  assert.strictEqual(isAllowedExtension('script.sh', 'document'), false);
  console.log('  ✓ isAllowedExtension correctly enforces format whitelists');

  // Test 2: sanitizeFilename
  assert.strictEqual(sanitizeFilename('../../etc/passwd.mp4'), 'passwd.mp4');
  assert.strictEqual(sanitizeFilename('test\0null.mp4'), 'testnull.mp4');
  assert.strictEqual(sanitizeFilename('my video (final) v2!.mp4'), 'my_video__final__v2_.mp4');
  console.log('  ✓ sanitizeFilename prevents path traversal and strips unsafe characters');

  // Test 3: isSafeBasename
  const uploadsDir = path.resolve(__dirname, '../server/uploads');
  assert.strictEqual(isSafeBasename('video.mp4', uploadsDir), true);
  assert.strictEqual(isSafeBasename('../server.js', uploadsDir), false);
  assert.strictEqual(isSafeBasename('sub/file.mp4', uploadsDir), false);
  console.log('  ✓ isSafeBasename guards against directory traversal');

  // Test 4: verifyMagicBytes with synthetic WAV fixture
  const fixturePath = path.join(__dirname, 'fixtures/sample_valid.wav');
  if (fs.existsSync(fixturePath)) {
    const wavCheck = verifyMagicBytes(fixturePath, '.wav');
    assert.strictEqual(wavCheck.valid, true);
    console.log('  ✓ verifyMagicBytes validates authentic RIFF WAVE audio header');
  }

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
