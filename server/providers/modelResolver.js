/**
 * AutoQA Centralized Gemini Model Resolution & Verification Engine
 *
 * Responsibilities:
 * 1. Single source of truth for resolving Gemini model identifiers across all processing stages:
 *    - Speech Transcription & Alignment (Step 3)
 *    - Keyframe OCR & Graphic Analysis (Step 4)
 *    - Multimodal Video & Script Verification (Step 6)
 * 2. Stage-aware resolution with optional environment overrides.
 * 3. Removes all outdated hardcoded references (e.g. gemini-1.5-flash).
 * 4. Model capability and availability verification via Google GenAI SDK.
 * 5. Permanent error detection for 404 NOT_FOUND / unsupported generateContent.
 */

const { GoogleGenAI } = require('@google/genai');
const config = require('../config');

// Standardized fallback candidate chain for multimodal verification
const DEFAULT_CANDIDATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-3.1-pro-preview',
];

/**
 * Creates a standardized GoogleGenAI client with unified v1beta API version configuration.
 */
function createGoogleGenAIClient(apiKey) {
  if (!apiKey) {
    throw new Error('API key is required to create GoogleGenAI client');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: process.env.GOOGLE_GENAI_API_VERSION || 'v1beta' },
  });
}

/**
 * Resolves the exact Gemini model to use for a given processing stage.
 *
 * Priority order:
 * 1. Stage-specific environment variable (e.g. GEMINI_TRANSCRIPTION_MODEL)
 * 2. Stage-specific config setting (e.g. config.providers.transcriptionModel)
 * 3. Caller-specified `requestedModel` (from frontend request / job configuration)
 * 4. Global environment variable GEMINI_MODEL
 * 5. Global config setting `config.providers.geminiModel`
 * 6. Default fallback: 'gemini-2.5-flash'
 *
 * @param {Object} options
 * @param {string} [options.requestedModel] - Model requested by caller/UI.
 * @param {string} [options.stage='default'] - Stage: 'transcription' | 'ocr' | 'multimodal' | 'default'.
 * @returns {string} The fully resolved, clean model identifier.
 */
function resolveGeminiModel({ requestedModel = null, stage = 'default' } = {}) {
  const providers = config.providers || {};

  // 1. Stage-specific overrides
  if (stage === 'transcription') {
    const stageModel = process.env.GEMINI_TRANSCRIPTION_MODEL || providers.transcriptionModel;
    if (stageModel && typeof stageModel === 'string' && stageModel.trim()) {
      return stageModel.trim();
    }
  } else if (stage === 'ocr') {
    const stageModel = process.env.GEMINI_OCR_MODEL || providers.ocrModel;
    if (stageModel && typeof stageModel === 'string' && stageModel.trim()) {
      return stageModel.trim();
    }
  } else if (stage === 'multimodal') {
    const stageModel = process.env.GEMINI_MULTIMODAL_MODEL || providers.multimodalModel;
    if (stageModel && typeof stageModel === 'string' && stageModel.trim()) {
      return stageModel.trim();
    }
  }

  // 2. Caller requested model (e.g. from UI select dropdown)
  if (requestedModel && typeof requestedModel === 'string' && requestedModel.trim()) {
    const trimmed = requestedModel.trim();
    // Normalize model prefix if user passed full resource name
    return trimmed.replace(/^models\//i, '');
  }

  // 3. Global configured model
  const globalModel = process.env.GEMINI_MODEL || providers.geminiModel;
  if (globalModel && typeof globalModel === 'string' && globalModel.trim()) {
    return globalModel.trim().replace(/^models\//i, '');
  }

  // 4. Ultimate fallback
  return 'gemini-2.5-flash';
}

/**
 * Returns an ordered, deduplicated list of fallback candidate models starting with primary.
 *
 * @param {string} primaryModel
 * @returns {string[]}
 */
function getFallbackCandidates(primaryModel) {
  const resolvedPrimary = primaryModel || resolveGeminiModel({ stage: 'multimodal' });
  const candidates = [
    resolvedPrimary,
    ...DEFAULT_CANDIDATE_MODELS,
  ];

  // Deduplicate preserving order
  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * Detects whether an error from Google GenAI is a permanent configuration or model-not-found error.
 * These errors MUST NOT be retried.
 *
 * @param {any} error
 * @returns {boolean}
 */
function isPermanentModelError(error) {
  if (!error) return false;

  const status = error.status || error.code || error.statusCode || error.response?.status;
  const statusStr = String(status || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();

  // Explicit HTTP 404 / NOT_FOUND
  if (status === 404 || statusStr === 'NOT_FOUND') return true;

  // Explicit HTTP 400 / 401 / 403
  if ([400, 401, 403].includes(Number(status))) return true;
  if (['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED'].includes(statusStr)) return true;

  // Google ModelService error message patterns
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

  return false;
}

/**
 * Verifies model accessibility and supported operations using the Google GenAI SDK.
 *
 * @param {Object} options
 * @param {string} options.apiKey
 * @param {string} options.model
 * @param {string} [options.apiVersion='v1beta']
 * @returns {Promise<{ verified: boolean, accessible: boolean, supportedMethods: string[], error: string|null, unverifiedReason: string|null }>}
 */
async function verifyModelAvailability({ apiKey, model, apiVersion = 'v1beta' } = {}) {
  if (!apiKey) {
    return {
      verified: false,
      accessible: false,
      supportedMethods: [],
      error: null,
      unverifiedReason: 'Gemini API key is not configured or provided. Model accessibility cannot be verified.',
    };
  }

  const modelId = model || resolveGeminiModel();
  const normalizedModel = modelId.startsWith('models/') ? modelId : `models/${modelId}`;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion },
    });

    // Query model metadata via SDK
    const modelMeta = await ai.models.get({ model: normalizedModel });

    if (!modelMeta) {
      return {
        verified: true,
        accessible: false,
        supportedMethods: [],
        error: `Model metadata returned null for '${normalizedModel}'`,
        unverifiedReason: null,
      };
    }

    const supportedMethods = modelMeta.supportedGenerationMethods || modelMeta.supportedActions || [];
    const supportsGenerateContent = supportedMethods.some((m) =>
      m.toLowerCase().includes('generatecontent')
    );

    return {
      verified: true,
      accessible: supportsGenerateContent,
      supportedMethods,
      error: supportsGenerateContent
        ? null
        : `Model '${normalizedModel}' exists but does not support generateContent (supported: ${supportedMethods.join(', ')})`,
      unverifiedReason: null,
    };
  } catch (err) {
    const isPermanent = isPermanentModelError(err);
    if (isPermanent) {
      return {
        verified: true,
        accessible: false,
        supportedMethods: [],
        error: `Permanent configuration error: ${err.message}`,
        isPermanent: true,
        unverifiedReason: null,
      };
    }

    // Network / firewall / temporary error
    return {
      verified: false,
      accessible: false,
      supportedMethods: [],
      error: err.message,
      unverifiedReason: `Model availability could not be verified due to network/connectivity issue: ${err.message}`,
    };
  }
}

module.exports = {
  createGoogleGenAIClient,
  resolveGeminiModel,
  getFallbackCandidates,
  isPermanentModelError,
  verifyModelAvailability,
  DEFAULT_CANDIDATE_MODELS,
};
