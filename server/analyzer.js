const { GoogleGenAI, FileState } = require('@google/genai');
const path = require('path');
const fs = require('fs');

const config = require('./config');
const { extractAudio, analyzeAudioDsp, formatTime } = require('./audioDsp');
const { detectBlackAndFrozenFrames, inspectVideoMetadata } = require('./videoEngine');
const { analyzeStreamSync } = require('./avSync');
const { alignScriptWithSpokenAudio } = require('./alignmentEngine');
const { extractKeyframes, analyzeKeyframesOcr, cleanupKeyframes } = require('./sceneOcr');
const { recalculateAssessment } = require('./scoreCalculator');
const LLMProvider = require('./providers/LLMProvider');
const { withRetry, sanitizeError } = require('./providers/aiRetryHelper');
const {
  createGoogleGenAIClient,
  resolveGeminiModel,
  getFallbackCandidates,
  isPermanentModelError,
} = require('./providers/modelResolver');

/**
 * AutoQA Enterprise Verification Pipeline:
 * - Deterministic DSP Audio Analysis (Silences, Volume, Clipping, EBU R128 LUFS)
 * - Deterministic Video CV (Black frames, Frozen frames, Stream properties)
 * - Deterministic AV Synchronization (Stream duration delta, latency drift)
 * - Deterministic Token-Level Speech Alignment (Myers/Levenshtein diff with provenance)
 * - Scene Keyframe OCR Scan (Lower-thirds, graphics verification)
 * - Multimodal Synthesis (Gemini API or External LLM Client)
 * - 5-Dimensional Quality Scoring Recalibration
 */
async function analyzeVideoWithScript({
  videoPath,
  videoMimeType = 'video/mp4',
  videoOriginalName = 'video.mp4',
  scriptText,
  apiKey,
  model = 'gemini-2.5-flash',
  strictness = 'balanced',
  onProgress = () => {},
}) {
  const activeApiKey = apiKey || config.providers.geminiApiKey;
  const isExternalLlm = config.providers.defaultLlm === 'external_llm';

  if (!isExternalLlm && !activeApiKey) {
    throw new Error(
      'Gemini API key is required. Please set GEMINI_API_KEY in your environment or provide it in the API key modal.'
    );
  }

  onProgress({
    step: 'init',
    progress: 5,
    message: 'Initializing Grounded Verification Pipeline...',
  });

  const tempAudioDir = path.dirname(videoPath);
  const tempAudioPath = path.join(tempAudioDir, `audio-${Date.now()}-${Math.round(Math.random() * 1e6)}.mp3`);
  const tempKeyframesDir = path.join(tempAudioDir, `keyframes-${Date.now()}`);

  let dspResult = { available: false, silences: [], volume: null, dspIssues: [], totalDeadAirSeconds: 0 };
  let videoCvResult = { blackFrames: [], frozenFrames: [], issues: [] };
  let avSyncResult = { available: false, syncScore: 100, issues: [] };
  let videoMeta = { width: 1920, height: 1080, fps: 30, durationSeconds: 0 };
  let audioExtracted = false;
  let deterministicSpeechIssues = [];
  let ocrResult = { available: false, detectedGraphics: [], visualDiscrepancies: [] };
  let extractedKeyframes = [];

  // =========================================================================
  // STEP 1: DETERMINISTIC DSP AUDIO ANALYSIS
  // =========================================================================
  try {
    onProgress({
      step: 'dsp',
      progress: 15,
      message: 'Running DSP signal analysis (FFmpeg silences, decibels, LUFS, clipping)...',
    });
    dspResult = await analyzeAudioDsp(videoPath, { silenceThresholdDb: -30, minSilenceDuration: 2.5 });

    try {
      await extractAudio(videoPath, tempAudioPath);
      audioExtracted = fs.existsSync(tempAudioPath);
    } catch (extractErr) {
      console.warn('Audio extraction warning:', extractErr.message);
    }
  } catch (dspErr) {
    console.warn('DSP pass warning:', dspErr.message);
  }

  // =========================================================================
  // STEP 2: DETERMINISTIC VIDEO CV & AV SYNCHRONIZATION
  // =========================================================================
  try {
    onProgress({
      step: 'video_cv',
      progress: 30,
      message: 'Inspecting video stream, black frame dropouts, and audio/video sync...',
    });
    videoMeta = await inspectVideoMetadata(videoPath);
    videoCvResult = await detectBlackAndFrozenFrames(videoPath);
    avSyncResult = await analyzeStreamSync(videoPath);
  } catch (cvErr) {
    console.warn('Video CV pass warning:', cvErr.message);
  }

  // =========================================================================
  // STEP 3: SPEECH TRANSCRIPTION & FORCED ALIGNMENT
  // =========================================================================
  if (audioExtracted && activeApiKey && !isExternalLlm) {
    try {
      onProgress({
        step: 'speech_alignment',
        progress: 45,
        message: 'Transcribing speech & calculating token-level Myers alignment...',
      });

      const ai = createGoogleGenAIClient(activeApiKey);
      const audioUpload = await ai.files.upload({
        file: tempAudioPath,
        config: {
          mimeType: 'audio/mp3',
          displayName: `audio_${Date.now()}`,
        },
      });

      if (audioUpload && audioUpload.name) {
        let audioFileInfo = await ai.files.get({ name: audioUpload.name });
        let asrWait = 0;
        while (audioFileInfo.state === FileState.PROCESSING && asrWait < 30) {
          asrWait++;
          await new Promise((r) => setTimeout(r, 1500));
          audioFileInfo = await ai.files.get({ name: audioUpload.name });
        }

        try {
          const resolvedTranscriptionModel = resolveGeminiModel({
            requestedModel: model,
            stage: 'transcription',
          });

          const asrPrompt = `
Generate a precise timestamped speech transcript of this audio file.
Output ONLY a JSON object matching this schema:
{
  "segments": [
    {
      "text": "spoken sentence or phrase",
      "startSeconds": 0.0,
      "endSeconds": 2.5,
      "words": [
        { "word": "welcome", "start": 0.0, "end": 0.4 },
        { "word": "to", "start": 0.5, "end": 0.7 }
      ]
    }
  ]
}
`;
          const asrResponse = await withRetry(
            async () => {
              return await ai.models.generateContent({
                model: resolvedTranscriptionModel,
                contents: [
                  {
                    role: 'user',
                    parts: [
                      { fileData: { fileUri: audioFileInfo.uri, mimeType: audioFileInfo.mimeType } },
                      { text: asrPrompt },
                    ],
                  },
                ],
                config: {
                  responseMimeType: 'application/json',
                  temperature: 0.1,
                },
              });
            },
            {
              name: `Speech Transcription & Alignment (${resolvedTranscriptionModel})`,
              apiKeys: [activeApiKey],
              maxRetries: 2,
              baseDelayMs: 1500,
              timeoutMs: 30000,
            }
          );

          let asrRaw = (asrResponse.text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
          const asrData = JSON.parse(asrRaw);
          if (Array.isArray(asrData.segments)) {
            deterministicSpeechIssues = alignScriptWithSpokenAudio(scriptText, asrData.segments, strictness);
          }
        } catch (asrErr) {
          console.warn('ASR token alignment warning:', asrErr.message);
        } finally {
          ai.files.delete({ name: audioUpload.name }).catch(() => {});
        }
      }
    } catch (asrFileErr) {
      console.warn('Audio transcription file error:', asrFileErr.message);
    }
  }

  // Clean up temp audio file
  if (fs.existsSync(tempAudioPath)) {
    fs.unlink(tempAudioPath, () => {});
  }

  // =========================================================================
  // STEP 4: KEYFRAME EXTRACTION & VIDEO OCR GRAPHICS SCAN
  // =========================================================================
  try {
    onProgress({
      step: 'vision_ocr',
      progress: 60,
      message: 'Extracting scene keyframes & scanning on-screen graphics / lower-thirds...',
    });

    extractedKeyframes = await extractKeyframes(videoPath, tempKeyframesDir, { intervalSeconds: 15, maxFrames: 12 });

    if (extractedKeyframes.length > 0 && activeApiKey && !isExternalLlm) {
      const ai = createGoogleGenAIClient(activeApiKey);
      const resolvedOcrModel = resolveGeminiModel({ requestedModel: model, stage: 'ocr' });
      ocrResult = await analyzeKeyframesOcr({
        keyframes: extractedKeyframes,
        scriptText,
        ai,
        model: resolvedOcrModel,
      });
    }
  } catch (ocrErr) {
    console.warn('Scene keyframe OCR pass warning:', ocrErr.message);
  } finally {
    cleanupKeyframes(extractedKeyframes, tempKeyframesDir);
  }

  // =========================================================================
  // STEP 5: EXTERNAL LLM OR GEMINI MULTIMODAL SYNTHESIS
  // =========================================================================
  const allDeterministicIssues = [
    ...(dspResult.dspIssues || []),
    ...(videoCvResult.issues || []),
    ...(avSyncResult.issues || []),
    ...(deterministicSpeechIssues || []),
    ...(ocrResult.visualDiscrepancies || []),
  ];

  if (isExternalLlm) {
    onProgress({
      step: 'external_llm',
      progress: 80,
      message: 'Calling external LLM reasoning service with deterministic evidence...',
    });

    const llmProvider = new LLMProvider('external_llm');
    const externalReport = await llmProvider.generateReport({
      scriptText,
      strictness,
      metadata: {
        videoTitle: videoOriginalName,
        durationSeconds: videoMeta.durationSeconds,
      },
      deterministicEvidence: {
        dsp: dspResult,
        video: videoCvResult,
        speechAlignmentIssues: deterministicSpeechIssues,
        ocr: ocrResult,
      },
    });

    // Merge deterministic issues with external LLM insights
    const combinedIssues = [...allDeterministicIssues, ...(externalReport.issues || [])];
    const uniqueIssues = deduplicateIssues(combinedIssues);

    const calculatedAssessment = recalculateAssessment(externalReport.assessment, uniqueIssues);

    return {
      metadata: {
        videoTitle: videoOriginalName,
        analyzedAt: new Date().toISOString(),
        engine: 'AutoQA (External LLM + FFmpeg DSP + Computer Vision)',
        scriptWordCount: scriptText.trim().split(/\s+/).length,
        videoMetadata: videoMeta,
        dsp: dspResult,
        avSync: avSyncResult,
        ocr: ocrResult,
      },
      assessment: calculatedAssessment,
      issues: uniqueIssues,
      timelineSections: externalReport.timelineSections || [],
      recommendations: externalReport.recommendations || [],
    };
  }

  // =========================================================================
  // STEP 6: GEMINI MULTIMODAL SYNTHESIS (DEFAULT CLOUD PROVIDER)
  // =========================================================================
  onProgress({
    step: 'uploading',
    progress: 75,
    message: 'Uploading video to Gemini Multimodal Engine for visual verification...',
  });

  const ai = createGoogleGenAIClient(activeApiKey);
  let uploadResult;
  try {
    uploadResult = await ai.files.upload({
      file: videoPath,
      config: {
        mimeType: videoMimeType,
        displayName: videoOriginalName,
      },
    });
  } catch (err) {
    throw new Error(`Failed to upload video to Gemini File API: ${err.message}`);
  }

  const fileName = uploadResult.name;

  try {
    let fileInfo = await ai.files.get({ name: fileName });
    let attempts = 0;
    const maxAttempts = 60;

    while (fileInfo.state === FileState.PROCESSING && attempts < maxAttempts) {
      attempts++;
      await new Promise((resolve) => setTimeout(resolve, 2000));
      fileInfo = await ai.files.get({ name: fileName });
      onProgress({
        step: 'processing',
        progress: Math.min(88, 75 + attempts),
        message: `Analyzing visual frames and scene cadence (attempt ${attempts})...`,
      });
    }

    if (fileInfo.state !== FileState.ACTIVE) {
      throw new Error(`Video processing ended with state: ${fileInfo.state}`);
    }

    onProgress({
      step: 'analyzing',
      progress: 90,
      message: 'Synthesizing visual scenes, OCR graphics, and compiling QA audit report...',
    });

    const groundedFindingsSummary = `
=== PRE-VERIFIED GROUND TRUTH FINDINGS (DETERMINISTIC PASS) ===
1. DSP Audio Issues Detected (FFmpeg): ${dspResult.dspIssues?.length || 0}
${JSON.stringify(dspResult.dspIssues, null, 2)}

2. Video CV Black & Frozen Frames Detected: ${videoCvResult.issues?.length || 0}
${JSON.stringify(videoCvResult.issues, null, 2)}

3. Audio-Video Synchronization:
- Sync Score: ${avSyncResult.syncScore}/100
- Duration Delta: ${avSyncResult.durationDelta}s
${JSON.stringify(avSyncResult.issues, null, 2)}

4. Speech Token Alignment Discrepancies: ${deterministicSpeechIssues.length}
${JSON.stringify(deterministicSpeechIssues, null, 2)}

5. On-Screen Graphics Detected via Keyframe OCR: ${ocrResult.detectedGraphics?.length || 0}
${JSON.stringify(ocrResult.detectedGraphics, null, 2)}
=============================================================
`;

    const systemPrompt = `
You are AutoQA Enterprise Multimodal Video & Script Quality Assurance Auditor.
Your responsibility is to analyze this video against the reference script and integrate the pre-verified ground-truth findings.

=== REFERENCE SCRIPT ===
${scriptText}
========================

${groundedFindingsSummary}

INSTRUCTIONS:
1. Ground every issue in evidence. Do NOT hallucinate timestamps. Include the pre-verified deterministic issues.
2. Cross-check visual scenes, B-roll, on-screen slide bullet points, lower-third presenter titles, and voice cadence.
3. Categorize all issues into the 8 QA standards:
   - missing_dialogue, script_mismatch, extra_dialogue, pronunciation_error
   - audio_issue, visual_mismatch, missing_scene, sync_issue
4. Return ONLY a valid JSON object matching the standard schema.
`;

    let parsedResult;
    const resolvedMultimodalModel = resolveGeminiModel({
      requestedModel: model,
      stage: 'multimodal',
    });
    let successfulModel = resolvedMultimodalModel;

    // Resilient candidate model fallback sequence from centralized resolver
    const candidateModels = getFallbackCandidates(resolvedMultimodalModel);

    let lastGeminiError = null;

    for (let i = 0; i < candidateModels.length; i++) {
      const currentCandidate = candidateModels[i];
      try {
        if (i > 0) {
          console.log(`[AutoQA Analyzer] Attempting model fallback from ${candidateModels[i - 1]} to ${currentCandidate}...`);
          onProgress({
            step: 'analyzing',
            progress: 90,
            message: `Model ${candidateModels[i - 1]} unavailable (${lastGeminiError?.code || 503}). Seamlessly falling back to ${currentCandidate}...`,
          });
        }

        const response = await withRetry(
          async (attempt) => {
            return await ai.models.generateContent({
              model: currentCandidate,
              contents: [
                {
                  role: 'user',
                  parts: [
                    { fileData: { fileUri: fileInfo.uri, mimeType: fileInfo.mimeType } },
                    { text: systemPrompt },
                  ],
                },
              ],
              config: {
                responseMimeType: 'application/json',
                temperature: 0.2,
              },
            });
          },
          {
            name: `Gemini Multimodal Verification (${currentCandidate})`,
            apiKeys: [activeApiKey],
            maxRetries: 2,
            baseDelayMs: 2000,
            onRetry: ({ attempt, maxRetries, delayMs }) => {
              onProgress({
                step: 'analyzing',
                progress: 90,
                message: `${currentCandidate} experiencing high demand (503). Retrying (attempt ${attempt}/${maxRetries}) in ${(delayMs / 1000).toFixed(1)}s...`,
              });
            },
          }
        );

        let rawText = response.text || '';
        rawText = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        parsedResult = JSON.parse(rawText);
        successfulModel = currentCandidate;
        lastGeminiError = null;
        break; // Successfully generated report!
      } catch (candidateErr) {
        lastGeminiError = candidateErr;
        console.warn(`[AutoQA Analyzer] Model candidate ${currentCandidate} failed: ${candidateErr.message}`);
        // If it's a 401 invalid API key, abort immediately as all models will fail
        if (candidateErr.code === 401 || candidateErr.status === 'UNAUTHENTICATED') {
          throw candidateErr;
        }
      }
    }

    if (!parsedResult) {
      console.warn(`[AutoQA Analyzer] All Gemini candidate models failed: ${lastGeminiError?.message}`);

      // Graceful fallback to secondary configured providers (OpenAI or External LLM)
      if (config.providers?.openaiApiKey) {
        console.log('[AutoQA Analyzer] Attempting fallback to configured OpenAI provider...');
        onProgress({
          step: 'fallback',
          progress: 92,
          message: 'All Gemini models unavailable. Falling back to configured OpenAI provider...',
        });

        const fallbackProvider = new LLMProvider('openai');
        parsedResult = await fallbackProvider.generateReport({
          scriptText,
          strictness,
          metadata: {
            videoTitle: videoOriginalName,
            durationSeconds: videoMeta.durationSeconds,
          },
          deterministicEvidence: {
            dsp: dspResult,
            video: videoCvResult,
            speechAlignmentIssues: deterministicSpeechIssues,
            ocr: ocrResult,
          },
        });
        successfulModel = 'openai-gpt-4o';
      } else if (config.providers?.defaultLlm === 'external_llm' || (config.providers?.externalLlm?.baseUrl && config.providers?.externalLlm?.apiKey)) {
        console.log('[AutoQA Analyzer] Attempting fallback to configured External LLM provider...');
        onProgress({
          step: 'fallback',
          progress: 92,
          message: 'All Gemini models unavailable. Falling back to external LLM reasoning...',
        });

        const fallbackProvider = new LLMProvider('external_llm');
        parsedResult = await fallbackProvider.generateReport({
          scriptText,
          strictness,
          metadata: {
            videoTitle: videoOriginalName,
            durationSeconds: videoMeta.durationSeconds,
          },
          deterministicEvidence: {
            dsp: dspResult,
            video: videoCvResult,
            speechAlignmentIssues: deterministicSpeechIssues,
            ocr: ocrResult,
          },
        });
        successfulModel = 'external-llm';
      } else {
        // No alternative provider available - throw the last structured Gemini error
        throw lastGeminiError;
      }
    }

    // Merge deterministic issues with Gemini visual issues
    const combinedIssues = [...allDeterministicIssues, ...(parsedResult.issues || [])];
    const uniqueIssues = deduplicateIssues(combinedIssues);

    // Recalculate 5-dimensional scores
    const calculatedAssessment = recalculateAssessment(parsedResult.assessment, uniqueIssues);

    parsedResult.assessment = calculatedAssessment;
    parsedResult.issues = uniqueIssues;
    parsedResult.metadata = {
      videoTitle: videoOriginalName,
      modelUsed: successfulModel,
      analyzedAt: new Date().toISOString(),
      engine: 'AutoQA (FFmpeg DSP + Video CV + AV Sync + Gemini Multimodal)',
      scriptWordCount: scriptText.trim().split(/\s+/).length,
      videoMetadata: videoMeta,
      dsp: dspResult,
      videoCv: videoCvResult,
      avSync: avSyncResult,
      ocr: ocrResult,
    };

    return parsedResult;
  } finally {
    ai.files.delete({ name: fileName }).catch(() => {});
  }
}

/**
 * Deduplicates issues sharing identical category and overlapping timestamps
 */
function deduplicateIssues(issues = []) {
  const result = [];
  issues.forEach((iss, index) => {
    if (!iss.id) iss.id = `ISS-${String(index + 1).padStart(3, '0')}`;
    const duplicate = result.find(
      (existing) =>
        existing.category === iss.category &&
        Math.abs((existing.startSeconds || 0) - (iss.startSeconds || 0)) <= 1.5
    );
    if (!duplicate) {
      result.push(iss);
    }
  });
  return result;
}

module.exports = {
  analyzeVideoWithScript,
};
