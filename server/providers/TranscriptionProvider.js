const BaseProvider = require('./BaseProvider');

/**
 * Unified Transcription Provider Interface
 * Supports Gemini ASR, OpenAI Whisper, and Synthetic/Mock transcription
 */

class TranscriptionProvider extends BaseProvider {
  constructor(providerType = 'gemini', options = {}) {
    super(`TranscriptionProvider[${providerType}]`, options);
    this.providerType = providerType;
  }

  async transcribeAudio(audioPath, options = {}) {
    // If provider is 'mock' or synthetic
    if (this.providerType === 'mock') {
      return {
        provider: 'mock',
        segments: [
          { text: 'Welcome to our platform.', startSeconds: 0.0, endSeconds: 2.5 },
          { text: 'Today we will explore modern cloud automation.', startSeconds: 2.8, endSeconds: 6.0 },
        ],
      };
    }

    // Default provider routes to Gemini or OpenAI transcription
    throw new Error(`Transcription provider ${this.providerType} requires external API credentials or local whisper model.`);
  }
}

module.exports = TranscriptionProvider;
