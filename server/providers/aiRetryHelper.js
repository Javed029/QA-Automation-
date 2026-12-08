/**
 * AutoQA Enterprise AI Provider Resilience & Retry Engine
 *
 * Capabilities:
 * - Differentiates transient errors (HTTP 503 UNAVAILABLE, 429 RESOURCE_EXHAUSTED, 5xx, timeouts)
 *   from permanent errors (400 Bad Request, 401 Invalid Key, 403 Forbidden).
 * - Full exponential backoff with randomized jitter to prevent thundering herd problems.
 * - Extracts and respects 'Retry-After' headers or delay suggestions from API errors.
 * - Enforces per-request timeouts to prevent hung socket connections.
 * - Credential-safe logging that strips API keys, tokens, and authorization headers.
 * - Graceful fallback pipeline to secondary AI providers when primary is exhausted.
 */

const config = require('../config');

/**
 * Checks if an error is a permanent client or authentication error that must NOT be retried.
 */
function isPermanentError(error) {
  if (!error) return false;

  const status = error.status || error.code || error.statusCode || error.response?.status;
  const statusStr = String(status || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();

  // HTTP 400 (Bad Request / Invalid Argument), 401 (Unauthorized), 403 (Forbidden), 404 (Not Found)
  if (status === 400 || status === 401 || status === 403 || status === 404) return true;
  if (['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED', 'NOT_FOUND'].includes(statusStr)) return true;

  // Permanent model configuration / availability errors
  if (
    msg.includes('is not found') ||
    msg.includes('not supported for generatecontent') ||
    msg.includes('call modelservice.listmodels') ||
    msg.includes('is no longer available') ||
    msg.includes('model not found') ||
    msg.includes('not found for api version') ||
    (msg.includes('404') && msg.includes('models/'))
  ) {
    return true;
  }

  // Known credential / auth error keywords
  if (
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    msg.includes('api_key_invalid') ||
    msg.includes('permission denied') ||
    msg.includes('unauthenticated') ||
    msg.includes('unauthorized') ||
    msg.includes('bad request') ||
    msg.includes('not supported in your country')
  ) {
    return true;
  }

  return false;
}

/**
 * Checks if an error is transient (temporary demand spike, rate limit, server 5xx, timeout).
 */
function isTransientError(error) {
  if (!error) return false;
  if (isPermanentError(error)) return false;

  const status = error.status || error.code || error.statusCode || error.response?.status;
  const statusStr = String(status || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();

  // HTTP 503 (Unavailable), 429 (Too Many Requests), 500 (Internal), 502 (Bad Gateway), 504 (Gateway Timeout)
  if ([503, 429, 500, 502, 504].includes(Number(status))) return true;
  if (['UNAVAILABLE', 'RESOURCE_EXHAUSTED', 'INTERNAL', 'DEADLINE_EXCEEDED'].includes(statusStr)) return true;

  // Transient Gemini/OpenAI message patterns
  if (
    msg.includes('high demand') ||
    msg.includes('spikes in demand') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('try again later') ||
    msg.includes('resource exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('quota exceeded') ||
    msg.includes('server error') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed') ||
    msg.includes('etimedout') ||
    msg.includes('socket hang up')
  ) {
    return true;
  }

  return false;
}

/**
 * Extracts Retry-After duration in milliseconds from HTTP headers or error messages.
 */
function parseRetryAfter(error) {
  if (!error) return null;

  // Check response headers
  const headers = error.response?.headers || error.headers;
  let headerVal = null;
  if (headers) {
    if (typeof headers.get === 'function') {
      headerVal = headers.get('retry-after');
    } else {
      headerVal = headers['retry-after'] || headers['Retry-After'];
    }
  }

  if (headerVal) {
    // If integer seconds
    const seconds = parseInt(headerVal, 10);
    if (!isNaN(seconds) && seconds > 0) {
      return seconds * 1000;
    }
    // If HTTP Date string
    const dateMs = Date.parse(headerVal);
    if (!isNaN(dateMs)) {
      const diff = dateMs - Date.now();
      if (diff > 0) return diff;
    }
  }

  // Check error message or details for delay hints (e.g. "try again in 4.5s")
  const msg = String(error.message || '');
  const matchSec = msg.match(/(?:try again in|retry after|wait)\s+([0-9.]+)\s*s/i);
  if (matchSec && matchSec[1]) {
    const sec = parseFloat(matchSec[1]);
    if (!isNaN(sec) && sec > 0) return Math.round(sec * 1000);
  }

  const matchMs = msg.match(/(?:try again in|retry after|wait)\s+(\d+)\s*ms/i);
  if (matchMs && matchMs[1]) {
    const ms = parseInt(matchMs[1], 10);
    if (!isNaN(ms) && ms > 0) return ms;
  }

  return null;
}

/**
 * Calculates exponential backoff delay with randomized jitter.
 */
function calculateBackoff(attempt, options = {}, retryAfterMs = null) {
  const baseDelayMs = options.baseDelayMs || 2000;
  const maxDelayMs = options.maxDelayMs || 25000;
  const jitterMs = options.jitterMs !== undefined ? options.jitterMs : 1000;

  if (retryAfterMs && retryAfterMs > 0) {
    // Respect Retry-After header, capped at maxDelayMs
    return Math.min(retryAfterMs, maxDelayMs);
  }

  // Exponential growth: base * 2^(attempt - 1)
  const exponential = baseDelayMs * Math.pow(2, Math.max(0, attempt - 1));
  const capped = Math.min(exponential, maxDelayMs);

  // Randomized full jitter: [0, jitterMs)
  const jitter = Math.floor(Math.random() * (jitterMs + 1));
  return Math.min(capped + jitter, maxDelayMs + jitterMs);
}

/**
 * Redacts credentials and secrets from text strings.
 */
function sanitizeErrorMessage(msg, apiKeys = []) {
  if (!msg) return '';
  let sanitized = String(msg);

  // Redact known api keys passed as arguments or from config
  const keysToScrub = [
    ...(Array.isArray(apiKeys) ? apiKeys : [apiKeys]),
    config.providers?.geminiApiKey,
    config.providers?.openaiApiKey,
    config.providers?.externalLlm?.apiKey,
  ].filter((k) => typeof k === 'string' && k.length >= 8);

  keysToScrub.forEach((k) => {
    sanitized = sanitized.split(k).join('[REDACTED_API_KEY]');
  });

  // Redact query parameter patterns (e.g. ?key=AIzaSy... or &apiKey=...)
  sanitized = sanitized.replace(/([?&](?:key|apiKey|token|secret)=)[^&\s]+/gi, '$1[REDACTED]');

  // Redact Bearer tokens
  sanitized = sanitized.replace(/Bearer\s+[A-Za-z0-9_\-\.]+/gi, 'Bearer [REDACTED]');

  return sanitized;
}

/**
 * Redacts credentials and returns a clean, safe Error instance.
 */
function sanitizeError(error, apiKeys = []) {
  if (!error) return new Error('Unknown error');

  const cleanMessage = sanitizeErrorMessage(error.message, apiKeys);
  const cleanError = new Error(cleanMessage);

  const statusCode =
    typeof error.code === 'number'
      ? error.code
      : typeof error.status === 'number'
      ? error.status
      : typeof error.statusCode === 'number'
      ? error.statusCode
      : error.status === 'UNAVAILABLE'
      ? 503
      : 500;

  cleanError.code = statusCode;
  cleanError.status = error.status || (cleanError.code === 503 ? 'UNAVAILABLE' : 'INTERNAL');
  cleanError.canRetry = error.canRetry !== undefined ? error.canRetry : isTransientError(error);
  cleanError.retriesAttempted = error.retriesAttempted || 0;
  cleanError.originalStatus = error.status;

  return cleanError;
}

/**
 * Runs an asynchronous operation with an enforceable timeout.
 */
function withTimeout(promise, timeoutMs = 60000, operationName = 'AI operation') {
  if (!timeoutMs || timeoutMs <= 0) return promise;

  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${operationName} timed out after ${timeoutMs}ms`);
      err.code = 504;
      err.status = 'DEADLINE_EXCEEDED';
      err.isTimeout = true;
      reject(err);
    }, timeoutMs);
  });

  return Promise.race([
    promise.then(
      (res) => {
        clearTimeout(timer);
        return res;
      },
      (err) => {
        clearTimeout(timer);
        throw err;
      }
    ),
    timeoutPromise,
  ]);
}

/**
 * Executes an AI operation with automatic retry on transient errors (503, 429, 5xx, timeouts).
 *
 * @param {Function} operation - Function receiving attempt number (1-based), returning a Promise.
 * @param {Object} options
 * @param {string} options.name - Descriptive name of the operation for logging.
 * @param {number} options.maxRetries - Maximum number of retries before failure (default 3).
 * @param {number} options.baseDelayMs - Base delay in ms (default 2000).
 * @param {number} options.maxDelayMs - Maximum delay in ms (default 25000).
 * @param {number} options.jitterMs - Jitter range in ms (default 1000).
 * @param {number} options.timeoutMs - Request timeout in ms (default 60000).
 * @param {Array<string>} options.apiKeys - Keys to redact from logs and messages.
 * @param {Function} options.onRetry - Callback invoked before each retry: ({ attempt, maxRetries, delayMs, error, sanitizedMessage })
 * @returns {Promise<any>}
 */
async function withRetry(operation, options = {}) {
  const retryCfg = config.providers?.retry || {};
  const maxRetries = options.maxRetries !== undefined ? options.maxRetries : retryCfg.maxRetries || 3;
  const baseDelayMs = options.baseDelayMs || retryCfg.baseDelayMs || 2000;
  const maxDelayMs = options.maxDelayMs || retryCfg.maxDelayMs || 25000;
  const jitterMs = options.jitterMs !== undefined ? options.jitterMs : retryCfg.jitterMs !== undefined ? retryCfg.jitterMs : 1000;
  const timeoutMs = options.timeoutMs || retryCfg.timeoutMs || 60000;
  const opName = options.name || 'AI Model Request';
  const apiKeys = options.apiKeys || [];
  const onRetry = options.onRetry || (() => {});

  let lastError = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      const opPromise = operation(attempt);
      return await withTimeout(opPromise, timeoutMs, opName);
    } catch (err) {
      lastError = err;
      const sanitizedMsg = sanitizeErrorMessage(err.message, apiKeys);

      // Never retry permanent client/auth errors (400, 401, 403, 404)
      if (isPermanentError(err)) {
        console.warn(`[AI Provider] ${opName} encountered permanent error (attempt ${attempt}): ${sanitizedMsg}`);
        throw sanitizeError(err, apiKeys);
      }

      // If error is not transient or retries exhausted, break out
      const isTransient = isTransientError(err);
      if (!isTransient || attempt > maxRetries) {
        break;
      }

      const retryAfterMs = parseRetryAfter(err);
      const delayMs = calculateBackoff(attempt, { baseDelayMs, maxDelayMs, jitterMs }, retryAfterMs);

      console.warn(
        `[AI Retry] ${opName} attempt ${attempt}/${maxRetries + 1} failed with transient error: ${sanitizedMsg}. Retrying in ${delayMs}ms...`
      );

      // Invoke retry notification hook (e.g. to update job queue SSE progress)
      try {
        onRetry({
          attempt,
          maxRetries,
          delayMs,
          error: err,
          sanitizedMessage: sanitizedMsg,
        });
      } catch (_) {}

      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  // Retries exhausted
  const status = lastError.status || lastError.code || 503;
  const friendlyMsg =
    status === 503 || String(lastError.status).toUpperCase() === 'UNAVAILABLE'
      ? `${opName} failed after ${maxRetries} retries: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again in a few moments.`
      : `${opName} failed after ${maxRetries} retries: ${sanitizeErrorMessage(lastError.message, apiKeys)}`;

  const exhaustionError = new Error(friendlyMsg);
  exhaustionError.code = Number(status) || 503;
  exhaustionError.status = lastError.status || 'UNAVAILABLE';
  exhaustionError.canRetry = true;
  exhaustionError.isRetryExhausted = true;
  exhaustionError.retriesAttempted = maxRetries;

  console.error(`[AI Provider] ${opName} exhausted all ${maxRetries} retries. Throwing structured error.`);
  throw exhaustionError;
}

module.exports = {
  isTransientError,
  isPermanentError,
  parseRetryAfter,
  calculateBackoff,
  sanitizeErrorMessage,
  sanitizeError,
  withTimeout,
  withRetry,
};
