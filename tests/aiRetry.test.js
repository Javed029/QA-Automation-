const assert = require('assert');
const {
  isTransientError,
  isPermanentError,
  parseRetryAfter,
  calculateBackoff,
  sanitizeErrorMessage,
  sanitizeError,
  withTimeout,
  withRetry,
} = require('../server/providers/aiRetryHelper');
const { JobQueue } = require('../server/jobQueue');
const path = require('path');
const fs = require('fs');

async function runTests() {
  console.log('Testing AI Provider Resilience, Retries, Backoff & Error Handling...');

  // 1. Transient Error Identification
  const err503 = { status: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.' };
  assert.strictEqual(isTransientError(err503), true, 'Must identify 503 as transient error');

  const errUnavailable = { status: 'UNAVAILABLE', message: 'The service is unavailable' };
  assert.strictEqual(isTransientError(errUnavailable), true, 'Must identify UNAVAILABLE as transient');

  const err429 = { status: 429, message: 'Resource has been exhausted (e.g. check quota).' };
  assert.strictEqual(isTransientError(err429), true, 'Must identify 429 as transient error');

  const errTimeout = { message: 'connect ETIMEDOUT 142.250.190.42:443' };
  assert.strictEqual(isTransientError(errTimeout), true, 'Must identify ETIMEDOUT as transient');

  console.log('  ✓ Correctly identifies transient errors (503, 429, UNAVAILABLE, ETIMEDOUT)');

  // 2. Permanent Error Non-Retry Enforcement
  const err401 = { status: 401, message: 'API_KEY_INVALID: API key not valid. Please pass a valid API key.' };
  assert.strictEqual(isPermanentError(err401), true, 'Must identify 401 as permanent error');
  assert.strictEqual(isTransientError(err401), false, 'Permanent 401 must NOT be considered transient');

  const err403 = { status: 403, message: 'PERMISSION_DENIED' };
  assert.strictEqual(isPermanentError(err403), true, 'Must identify 403 as permanent error');

  const err400 = { status: 400, message: 'INVALID_ARGUMENT: unsupported mime type' };
  assert.strictEqual(isPermanentError(err400), true, 'Must identify 400 as permanent error');

  console.log('  ✓ Correctly identifies permanent errors (400, 401, 403, INVALID_ARGUMENT) and forbids retrying');

  // 3. Retry-After Header & Delay Parsing
  const headerErrSec = { response: { headers: { 'retry-after': '12' } } };
  assert.strictEqual(parseRetryAfter(headerErrSec), 12000, 'Must parse numeric Retry-After in seconds');

  const msgErr = { message: 'Quota exceeded. Please try again in 5.5s.' };
  assert.strictEqual(parseRetryAfter(msgErr), 5500, 'Must extract seconds from error message text');

  const dateFuture = new Date(Date.now() + 8000).toUTCString();
  const headerErrDate = { response: { headers: { 'retry-after': dateFuture } } };
  const parsedDateDiff = parseRetryAfter(headerErrDate);
  assert(parsedDateDiff > 6000 && parsedDateDiff <= 8500, 'Must parse HTTP Date Retry-After header');

  console.log('  ✓ Accurately extracts and parses Retry-After headers and error delay hints');

  // 4. Exponential Backoff with Jitter Calculation
  const delay1 = calculateBackoff(1, { baseDelayMs: 1000, maxDelayMs: 10000, jitterMs: 200 });
  const delay2 = calculateBackoff(2, { baseDelayMs: 1000, maxDelayMs: 10000, jitterMs: 200 });
  const delay3 = calculateBackoff(3, { baseDelayMs: 1000, maxDelayMs: 10000, jitterMs: 200 });

  assert(delay1 >= 1000 && delay1 <= 1200, `Delay 1 (${delay1}) must be in base + jitter range`);
  assert(delay2 >= 2000 && delay2 <= 2200, `Delay 2 (${delay2}) must follow 2^1 growth`);
  assert(delay3 >= 4000 && delay3 <= 4200, `Delay 3 (${delay3}) must follow 2^2 growth`);

  // Cap test
  const delayCapped = calculateBackoff(10, { baseDelayMs: 1000, maxDelayMs: 5000, jitterMs: 100 });
  assert(delayCapped <= 5100, `Capped delay (${delayCapped}) must respect maxDelayMs + jitter`);

  console.log('  ✓ Backoff expands exponentially and applies randomized jitter bounded by limits');

  // 5. Credential-Safe Sanitization
  const testSecret = 'AIzaSySecretTestKey123456789';
  const rawLeakMsg = `Request failed: https://generativelanguage.googleapis.com/v1beta/models?key=${testSecret} with Bearer ya29.a0AfH6SMTestToken123456`;
  const sanitized = sanitizeErrorMessage(rawLeakMsg, [testSecret]);

  assert(!sanitized.includes(testSecret), 'Sanitized message must NOT contain API key');
  assert(sanitized.includes('[REDACTED_API_KEY]') || sanitized.includes('[REDACTED]'), 'Must replace API key with [REDACTED]');
  assert(!sanitized.includes('ya29.a0AfH6SMTestToken123456'), 'Must redact Bearer token');

  console.log('  ✓ Redacts API keys, Bearer tokens, and URL secrets from log outputs and error messages');

  // 6. Successful Retry on 503 Transient Error
  let callCount503 = 0;
  const result503 = await withRetry(
    async (attempt) => {
      callCount503++;
      if (attempt === 1) {
        const err = new Error('This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.');
        err.status = 503;
        err.code = 503;
        throw err;
      }
      return { success: true, verifiedOnAttempt: attempt };
    },
    {
      name: '503 Retry Test',
      maxRetries: 3,
      baseDelayMs: 50,
      maxDelayMs: 200,
      jitterMs: 10,
    }
  );

  assert.strictEqual(callCount503, 2, 'Should have succeeded on 2nd attempt');
  assert.strictEqual(result503.success, true);
  console.log('  ✓ Successfully recovers from HTTP 503 on subsequent attempt with backoff');

  // 7. Successful Retry on 429 Rate Limit Error
  let callCount429 = 0;
  const result429 = await withRetry(
    async (attempt) => {
      callCount429++;
      if (attempt <= 2) {
        const err = new Error('Resource has been exhausted (rate limit)');
        err.status = 429;
        throw err;
      }
      return { success: true, completedOn: attempt };
    },
    {
      name: '429 Retry Test',
      maxRetries: 3,
      baseDelayMs: 30,
      maxDelayMs: 100,
      jitterMs: 10,
    }
  );

  assert.strictEqual(callCount429, 3, 'Should have succeeded on 3rd attempt');
  assert.strictEqual(result429.success, true);
  console.log('  ✓ Successfully recovers from HTTP 429 Rate Limit after retrying');

  // 8. Retry Exhaustion on Continuous 503
  let callCountExhaust = 0;
  let caughtExhaustErr = null;
  try {
    await withRetry(
      async () => {
        callCountExhaust++;
        const err = new Error('This model is currently experiencing high demand.');
        err.status = 503;
        err.code = 503;
        throw err;
      },
      {
        name: 'Exhaustion Test',
        maxRetries: 2,
        baseDelayMs: 20,
        maxDelayMs: 50,
        jitterMs: 5,
      }
    );
  } catch (err) {
    caughtExhaustErr = err;
  }

  assert(caughtExhaustErr, 'Must throw error when retries exhausted');
  assert.strictEqual(callCountExhaust, 3, 'Must attempt 1 initial + 2 retries = 3 calls');
  assert.strictEqual(caughtExhaustErr.code, 503);
  assert.strictEqual(caughtExhaustErr.canRetry, true, 'Exhausted error must flag canRetry: true');
  assert.strictEqual(caughtExhaustErr.isRetryExhausted, true);
  console.log('  ✓ Handles retry exhaustion gracefully with structured 503 error and canRetry: true');

  // 9. Enforced Request Timeout
  let caughtTimeoutErr = null;
  try {
    await withTimeout(
      new Promise((resolve) => setTimeout(resolve, 500)),
      100,
      'Timeout Test Operation'
    );
  } catch (err) {
    caughtTimeoutErr = err;
  }

  assert(caughtTimeoutErr, 'Must trigger timeout error');
  assert.strictEqual(caughtTimeoutErr.code, 504);
  assert.strictEqual(caughtTimeoutErr.isTimeout, true);
  console.log('  ✓ Enforces request timeout and cancels hung API connections');

  // 10. Immediate Abort on Permanent Authentication Error (Zero Retries)
  let callCountPerm = 0;
  let caughtPermErr = null;
  try {
    await withRetry(
      async () => {
        callCountPerm++;
        const err = new Error('API key not valid. Please pass a valid API key.');
        err.status = 401;
        throw err;
      },
      {
        name: 'Perm Error Test',
        maxRetries: 3,
        baseDelayMs: 20,
      }
    );
  } catch (err) {
    caughtPermErr = err;
  }

  assert.strictEqual(callCountPerm, 1, 'Permanent error must NOT be retried (exactly 1 call)');
  assert.strictEqual(caughtPermErr.code, 401);
  console.log('  ✓ Immediately aborts permanent errors (401/403/400) without wasteful retries');

  // 11. JobQueue State Preservation & Idempotent Retry Preparation
  const testStorage = path.join(__dirname, 'fixtures', 'test_jobs.json');
  if (fs.existsSync(testStorage)) fs.unlinkSync(testStorage);

  const testQueue = new JobQueue({ storagePath: testStorage });
  const sampleJob = testQueue.createJob({
    videoOriginalName: 'test_vid.mp4',
    videoUrl: '/uploads/test_vid.mp4',
    mediaPath: 'tests/fixtures/test_vid.mp4',
    scriptText: 'Sample script line',
    model: 'gemini-2.5-flash',
  });

  // Simulate 503 failure
  const fail503 = new Error('Model high demand 503');
  fail503.code = 503;
  fail503.canRetry = true;
  testQueue.failJob(sampleJob.id, fail503);

  const failedState = testQueue.getJob(sampleJob.id);
  assert.strictEqual(failedState.status, 'failed');
  assert.strictEqual(failedState.canRetry, true);
  assert.strictEqual(failedState.errorCode, 503);

  // Prepare retry
  const { job: retriedJob, alreadyCompleted } = testQueue.prepareRetry(sampleJob.id);
  assert.strictEqual(alreadyCompleted, false);
  assert.strictEqual(retriedJob.status, 'pending');
  assert.strictEqual(retriedJob.retryCount, 1);
  assert.strictEqual(retriedJob.error, null);

  testQueue.destroy();
  if (fs.existsSync(testStorage)) fs.unlinkSync(testStorage);

  console.log('  ✓ Preserves failed job state and prepares retry idempotently without state loss');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
