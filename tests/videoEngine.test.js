const assert = require('assert');
const { inspectVideoMetadata, detectBlackAndFrozenFrames } = require('../server/videoEngine');

async function runTests() {
  console.log('Testing Video Quality & Computer Vision Engine...');

  // Test 1: inspectVideoMetadata fallback
  const meta = await inspectVideoMetadata('nonexistent.mp4');
  assert.strictEqual(typeof meta.width, 'number');
  assert.strictEqual(typeof meta.height, 'number');
  assert.strictEqual(typeof meta.fps, 'number');
  assert.strictEqual(typeof meta.resolution, 'string');
  console.log('  ✓ inspectVideoMetadata returns structured fallback dimensions');

  // Test 2: detectBlackAndFrozenFrames handles missing file gracefully
  const cv = await detectBlackAndFrozenFrames('nonexistent.mp4');
  assert(Array.isArray(cv.blackFrames));
  assert(Array.isArray(cv.frozenFrames));
  assert(Array.isArray(cv.issues));
  console.log('  ✓ detectBlackAndFrozenFrames returns structured outputs safely');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
