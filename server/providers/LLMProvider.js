const BaseProvider = require('./BaseProvider');
const ExternalLLMClient = require('./ExternalLLMClient');
const config = require('../config');
const { withRetry, sanitizeError } = require('./aiRetryHelper');
let OpenAI = null;
try {
  OpenAI = require('openai');
} catch (_) {}

/**
 * Modular LLM Reasoning Provider Interface
 * Selects between:
 * - 'gemini': Google Gen AI SDK
 * - 'openai': OpenAI SDK (GPT-4o / GPT-4o-mini)
 * - 'external_llm': User's independently developed LLM API
 * - 'mock': Deterministic mock provider for tests
 */

class LLMProvider extends BaseProvider {
  constructor(providerType = config.providers.defaultLlm, options = {}) {
    super(`LLMProvider[${providerType}]`, options);
    this.providerType = providerType;
    this.options = options;

    if (providerType === 'external_llm') {
      this.client = new ExternalLLMClient({
        baseUrl: options.baseUrl || config.providers.externalLlm.baseUrl,
        apiKey: options.apiKey || config.providers.externalLlm.apiKey,
        timeoutMs: options.timeoutMs || config.providers.externalLlm.timeoutMs,
      });
    }
  }

  async generateReport(payload) {
    if (this.providerType === 'external_llm') {
      return await this.client.generateQaReport(payload);
    }

    if (this.providerType === 'mock') {
      const { SAMPLE_ANALYSIS_REPORT } = require('../sampleData');
      return SAMPLE_ANALYSIS_REPORT;
    }

    if (this.providerType === 'openai') {
      return await this.generateOpenAiReport(payload);
    }

    throw new Error(`LLM Provider '${this.providerType}' configured. Use Gemini File API or configure EXTERNAL_LLM_URL.`);
  }

  /**
   * Generates a QA audit report using OpenAI GPT-4o with grounded deterministic evidence
   */
  async generateOpenAiReport(payload) {
    const apiKey = this.options.apiKey || config.providers.openaiApiKey;
    if (!apiKey) {
      throw new Error('OpenAI API key is required. Please set OPENAI_API_KEY in your environment.');
    }

    if (!OpenAI) {
      throw new Error('openai package is not available.');
    }

    const openai = new OpenAI({ apiKey });
    const model = this.options.model || config.providers.openaiModel || 'gpt-4o';
    const { scriptText, strictness = 'balanced', metadata = {}, deterministicEvidence = {} } = payload;

    const userPrompt = `
You are AutoQA Enterprise Multimodal Video & Script Quality Assurance Auditor.
Analyze the video QA findings and reference script, integrating the pre-verified ground-truth findings.

=== REFERENCE SCRIPT ===
${scriptText}
========================

=== PRE-VERIFIED GROUND TRUTH FINDINGS ===
1. DSP Audio Issues Detected (FFmpeg): ${deterministicEvidence.dsp?.dspIssues?.length || 0}
${JSON.stringify(deterministicEvidence.dsp?.dspIssues || [], null, 2)}

2. Video CV Black & Frozen Frames Detected: ${deterministicEvidence.video?.issues?.length || 0}
${JSON.stringify(deterministicEvidence.video?.issues || [], null, 2)}

3. Speech Token Alignment Discrepancies: ${deterministicEvidence.speechAlignmentIssues?.length || 0}
${JSON.stringify(deterministicEvidence.speechAlignmentIssues || [], null, 2)}

4. OCR On-Screen Graphics Discrepancies: ${deterministicEvidence.ocr?.visualDiscrepancies?.length || 0}
${JSON.stringify(deterministicEvidence.ocr?.visualDiscrepancies || [], null, 2)}
==========================================

STRICTNESS LEVEL: ${strictness}
VIDEO TITLE: ${metadata.videoTitle || 'target_video.mp4'}

INSTRUCTIONS:
1. Ground every issue in evidence. Do NOT hallucinate timestamps. Include the pre-verified deterministic issues.
2. Cross-check visual scenes, cadence, on-screen text, and speech accuracy.
3. Categorize all issues into the 8 QA standards:
   - missing_dialogue, script_mismatch, extra_dialogue, pronunciation_error
   - audio_issue, visual_mismatch, missing_scene, sync_issue
4. Return ONLY a valid JSON object matching the standard schema with assessment, issues, timelineSections, and recommendations.
`;

    return await withRetry(
      async () => {
        const response = await openai.chat.completions.create({
          model,
          messages: [
            {
              role: 'system',
              content:
                'You are AutoQA Enterprise QA Auditor. You synthesize video quality, audio DSP, speech accuracy, and script alignment into structured QA reports. Output valid JSON only.',
            },
            { role: 'user', content: userPrompt },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.2,
        });

        const raw = response.choices[0]?.message?.content || '{}';
        return JSON.parse(raw);
      },
      {
        name: `OpenAI Report Generation (${model})`,
        apiKeys: [apiKey],
        timeoutMs: config.providers?.retry?.timeoutMs || 60000,
        maxRetries: config.providers?.retry?.maxRetries || 3,
      }
    );
  }
}

module.exports = LLMProvider;
