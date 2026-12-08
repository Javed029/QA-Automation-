const BaseProvider = require('./BaseProvider');

/**
 * External LLM API Client
 *
 * Communicates with the user's independently developed LLM deployed as an external REST service.
 * Supports:
 * - Versioned REST endpoints:
 *   - POST /api/v1/analyze-script
 *   - POST /api/v1/analyze-media-report
 *   - POST /api/v1/generate-qa-report
 *   - POST /api/v1/explain-quality-issues
 *   - GET /api/v1/health
 * - Configurable timeouts, exponential backoff retries, and structured JSON schemas.
 * - Keeps original measured evidence strictly separated from LLM reasoning.
 */

class ExternalLLMClient extends BaseProvider {
  constructor(options = {}) {
    super('ExternalLLMClient', options);
    this.baseUrl = options.baseUrl || 'http://localhost:8000';
    this.apiKey = options.apiKey || '';
    this.timeoutMs = options.timeoutMs || 30000;
    this.maxRetries = options.maxRetries || 3;
    this.apiVersion = options.apiVersion || 'v1';
  }

  async healthCheck() {
    try {
      const url = `${this.baseUrl}/api/${this.apiVersion}/health`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        const data = await response.json();
        return {
          provider: this.name,
          healthy: true,
          modelName: data.modelName || 'CustomLLM',
          modelVersion: data.modelVersion || '1.0.0',
          baseUrl: this.baseUrl,
        };
      }
      return { provider: this.name, healthy: false, status: response.status };
    } catch (err) {
      return {
        provider: this.name,
        healthy: false,
        error: err.message,
        baseUrl: this.baseUrl,
      };
    }
  }

  /**
   * Sends structured evidence and script to the external LLM to generate a verified QA audit report.
   *
   * @param {object} payload
   * @param {string} payload.scriptText - The reference script.
   * @param {object} payload.deterministicEvidence - Pre-measured DSP, video CV, and speech alignment data.
   * @param {string} payload.strictness - 'strict' | 'balanced' | 'lenient'.
   * @returns {Promise<object>} Standardized QA verification report.
   */
  async generateQaReport({ scriptText, deterministicEvidence = {}, strictness = 'balanced', metadata = {} }) {
    const endpoint = `${this.baseUrl}/api/${this.apiVersion}/generate-qa-report`;

    const requestBody = {
      apiVersion: '1.0',
      requestId: `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      scriptText,
      strictness,
      metadata: {
        videoTitle: metadata.videoTitle || 'Untitled Video',
        durationSeconds: metadata.durationSeconds || 0,
      },
      deterministicEvidence: {
        dspSilences: deterministicEvidence.dsp?.silences || [],
        dspVolume: deterministicEvidence.dsp?.volume || null,
        videoBlackFrames: deterministicEvidence.video?.blackFrames || [],
        videoFrozenFrames: deterministicEvidence.video?.frozenFrames || [],
        speechAlignmentIssues: deterministicEvidence.speechAlignmentIssues || [],
        detectedGraphics: deterministicEvidence.ocr?.detectedGraphics || [],
      },
    };

    return await this.requestWithRetry(endpoint, requestBody);
  }

  /**
   * Internal helper executing HTTP POST with exponential backoff and timeout
   */
  async requestWithRetry(endpoint, body, attempt = 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Version': 'AutoQA-2.5.0',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`External LLM returned HTTP ${response.status}: ${errorText.slice(0, 300)}`);
      }

      const responseJson = await response.json();
      return responseJson;
    } catch (err) {
      clearTimeout(timeout);

      if (attempt < this.maxRetries && !err.message.includes('400') && !err.message.includes('401')) {
        const delay = Math.pow(2, attempt) * 1000;
        console.warn(`[ExternalLLMClient] Attempt ${attempt} failed (${err.message}). Retrying in ${delay}ms...`);
        await new Promise((r) => setTimeout(r, delay));
        return this.requestWithRetry(endpoint, body, attempt + 1);
      }

      throw new Error(`External LLM API request failed: ${err.message}`);
    }
  }
}

module.exports = ExternalLLMClient;
