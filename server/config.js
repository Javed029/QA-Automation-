const path = require('path');
const fs = require('fs');

const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
} else {
  require('dotenv').config();
}

// Standardize Google GenAI API Version to v1beta for multimodal video & file support
process.env.GOOGLE_GENAI_API_VERSION = process.env.GOOGLE_GENAI_API_VERSION || 'v1beta';

const config = {
  // Server Port - Standardized to 5000
  port: parseInt(process.env.PORT, 10) || 5000,

  // Environment mode
  env: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',

  // CORS Allowed Origins
  corsOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim())
    : ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5000', 'http://127.0.0.1:5000'],

  // Storage and directories
  uploadDir: path.resolve(__dirname, 'uploads'),
  tempDir: path.resolve(__dirname, 'temp'),
  dataDir: path.resolve(__dirname, 'data'),

  // Max Upload Size (500 MB default)
  maxUploadSizeBytes: parseInt(process.env.MAX_UPLOAD_SIZE_BYTES, 10) || 500 * 1024 * 1024,

  // File retention period in hours
  fileRetentionHours: parseInt(process.env.FILE_RETENTION_HOURS, 10) || 24,

  // Rate Limiting
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 15 * 60 * 1000,
  rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10) || 200,

  // Supported Media Formats
  supportedMedia: {
    video: ['.mp4', '.mov', '.mkv', '.webm', '.avi'],
    audio: ['.wav', '.mp3', '.flac', '.ogg', '.aac', '.m4a'],
    documents: ['.srt', '.txt', '.pdf', '.docx', '.json', '.md'],
  },

  // AI & External LLM Configuration
  providers: {
    defaultLlm: process.env.DEFAULT_LLM_PROVIDER || 'gemini', // 'gemini' | 'openai' | 'external_llm' | 'mock'
    defaultTranscription: process.env.DEFAULT_TRANSCRIPTION_PROVIDER || 'gemini',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    transcriptionModel: process.env.GEMINI_TRANSCRIPTION_MODEL || null,
    ocrModel: process.env.GEMINI_OCR_MODEL || null,
    multimodalModel: process.env.GEMINI_MULTIMODAL_MODEL || null,
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o',
    externalLlm: {
      baseUrl: process.env.EXTERNAL_LLM_URL || 'http://localhost:8000',
      apiKey: process.env.EXTERNAL_LLM_API_KEY || '',
      timeoutMs: parseInt(process.env.EXTERNAL_LLM_TIMEOUT_MS, 10) || 30000,
      maxRetries: parseInt(process.env.EXTERNAL_LLM_RETRIES, 10) || 3,
    },
    retry: {
      maxRetries: parseInt(process.env.AI_MAX_RETRIES, 10) || 3,
      baseDelayMs: parseInt(process.env.AI_RETRY_BASE_DELAY_MS, 10) || 2000,
      maxDelayMs: parseInt(process.env.AI_RETRY_MAX_DELAY_MS, 10) || 25000,
      timeoutMs: parseInt(process.env.AI_REQUEST_TIMEOUT_MS, 10) || 60000,
      jitterMs: parseInt(process.env.AI_RETRY_JITTER_MS, 10) || 1000,
    },
  },

  // DSP & Analysis Default Thresholds
  dspDefaults: {
    silenceThresholdDb: -30,
    minSilenceDurationSec: 2.5,
    clippingThresholdDb: -0.5,
    tooQuietThresholdDb: -35,
    lufsTarget: -23.0, // EBU R128 broadcast standard
  },
};

// Ensure required runtime directories exist
[config.uploadDir, config.tempDir, config.dataDir].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

module.exports = config;
