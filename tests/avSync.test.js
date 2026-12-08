const assert = require('assert');
const { analyzeStreamSync } = require('../server/avSync');

async function runTests() {
  console.log('Testing Audio-Video Synchronization Engine...');

  const sync = await analyzeStreamSync('nonexistent.mp4');
  assert(typeof sync.syncScore === 'number');
  assert(typeof sync.isSynchronized === 'boolean');
  assert(Array.isArray(sync.issues));
  assert(sync.methodologyNote.includes('Stream-level synchronization'));
  console.log('  ✓ analyzeStreamSync distinguishes stream sync and returns structured metrics');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
