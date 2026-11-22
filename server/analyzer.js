const { GoogleGenAI, FileState } = require('@google/genai');
const path = require('path');
const fs = require('fs');
const { extractAudio, analyzeAudioDsp, formatTime } = require('./audioDsp');
const { alignScriptWithSpokenAudio } = require('./alignmentEngine');
const { extractKeyframes, analyzeKeyframesOcr, cleanupKeyframes } = require('./sceneOcr');

/**
 * Runs Complete Phase 2 Enterprise Grounded Verification:
 * - Phase 2.1: DSP Audio Pre-Analysis (FFmpeg silences, decibels, clipping)
 * - Phase 2.1: Token-Level Speech Alignment (Myers/Levenshtein diff against script)
 * - Phase 2.5: Keyframe Extraction & Video OCR (lower thirds, on-screen slide text)
 * - Phase 2.4: Granular Multi-Stage Progress Telemetry
 * - Multimodal Synthesis (Gemini API)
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
  const activeApiKey = apiKey || process.env.GEMINI_API_KEY;
  if (!activeApiKey) {
    throw new Error(
      'Gemini API key is required. Please set GEMINI_API_KEY in your environment or provide it in the API key settings modal.'
    );
  }

  onProgress({
    step: 'init',
    progress: 5,
    message: 'Initializing Phase 2 Enterprise Verification Engine...',
  });
  const ai = new GoogleGenAI({ apiKey: activeApiKey });

  // Temp audio path for DSP & Speech Extraction
  const tempAudioDir = path.dirname(videoPath);
  const tempAudioPath = path.join(tempAudioDir, `audio-${Date.now()}-${Math.round(Math.random() * 1e6)}.mp3`);
  const tempKeyframesDir = path.join(tempAudioDir, `keyframes-${Date.now()}`);

  let dspResult = { available: false, silences: [], volume: null, totalDeadAirSeconds: 0 };
  let audioExtracted = false;
  let deterministicSpeechIssues = [];
  let ocrResult = { available: false, detectedGraphics: [], visualDiscrepancies: [] };
  let extractedKeyframes = [];

  // =========================================================================
  // STEP 1: DSP AUDIO & SIGNAL PROCESSING PASS (Phase 2.1)
  // =========================================================================
  try {
    onProgress({
      step: 'dsp',
      progress: 20,
      message: 'Running DSP signal analysis (FFmpeg silences, decibel levels, clipping)...',
    });
    dspResult = await analyzeAudioDsp(videoPath, { silenceThresholdDb: -30, minSilenceDuration: 2.5 });

    // Extract lightweight MP3 for fast speech transcription
    try {
      await extractAudio(videoPath, tempAudioPath);
      audioExtracted = fs.existsSync(tempAudioPath);
    } catch (extractErr) {
      console.warn('Audio extraction warning:', extractErr.message);
    }
  } catch (dspErr) {
    console.warn('DSP pass warning:', dspErr.message);
  }

  // Convert DSP silences into confirmed deterministic issues
  const dspIssues = [];
  if (dspResult.available && Array.isArray(dspResult.silences)) {
    dspResult.silences.forEach((sil, idx) => {
      if (sil.duration >= 3.0) {
        dspIssues.push({
          id: `dsp-silence-${idx + 1}`,
          startTimestamp: sil.startTimestamp,
          endTimestamp: sil.endTimestamp,
          startSeconds: sil.startSeconds,
          endSeconds: sil.endSeconds,
          category: 'audio_issue',
          categoryLabel: 'Audio Issues & Silences',
          severity: sil.duration >= 5.0 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Dead Air / Excessive Silence (${sil.duration}s)`,
          description: `Unintended dead air pause of ${sil.duration}s detected between speech segments.`,
          expectedContent: 'Continuous spoken dialogue or smooth background audio',
          actualContent: `Dead air silence lasting ${sil.duration} seconds`,
          suggestedCorrection: 'Trim pause in editing or lay in room tone/ambience bed.',
          source: 'deterministic_dsp',
        });
      }
    });

    if (dspResult.volume && dspResult.volume.isClipping) {
      dspIssues.push({
        id: 'dsp-volume-clipping',
        startTimestamp: '00:00',
        endTimestamp: '00:05',
        startSeconds: 0,
        endSeconds: 5,
        category: 'audio_issue',
        categoryLabel: 'Audio Issues & Silences',
        severity: 'critical',
        confidence: 'confirmed',
        title: 'Audio Peak Distortion / Digital Clipping',
        description: `Audio track exceeds broadcast thresholds (peaks at ${dspResult.volume.maxVolumeDb} dBFS), introducing digital distortion.`,
        expectedContent: 'Peak audio levels maintained below -1.0 dBFS (EBU R128 / ITU standard)',
        actualContent: `Max peak detected at ${dspResult.volume.maxVolumeDb} dBFS`,
        suggestedCorrection: 'Apply a broadcast brickwall limiter and attenuate dialogue master gain.',
        source: 'deterministic_dsp',
      });
    }
  }

  // =========================================================================
  // STEP 2: SPEECH EXTRACTION & WORD-LEVEL FORCED ALIGNMENT (Phase 2.1)
  // =========================================================================
  if (audioExtracted) {
    try {
      onProgress({
        step: 'asr',
        progress: 38,
        message: 'Extracting timestamped spoken dialogue for token-level alignment...',
      });

      // Upload lightweight audio track to Gemini for rapid speech transcription
      const audioUpload = await ai.files.upload({
        file: tempAudioPath,
        config: {
          mimeType: 'audio/mp3',
          displayName: `audio-${videoOriginalName}`,
        },
      });

      let audioFileInfo = await ai.files.get({ name: audioUpload.name });
      let aAttempts = 0;
      while (audioFileInfo.state === FileState.PROCESSING && aAttempts < 20) {
        aAttempts++;
        await new Promise((resolve) => setTimeout(resolve, 1000));
        audioFileInfo = await ai.files.get({ name: audioUpload.name });
      }

      if (audioFileInfo.state === FileState.ACTIVE) {
        const asrPrompt = `
You are a precise speech-to-text audio aligner.
Transcribe all spoken dialogue from the audio file into chronological segments with EXACT start and end timestamps in seconds.
Output your response ONLY as valid JSON in this schema:
{
  "segments": [
    {
      "text": "spoken words here",
      "startSeconds": 0.0,
      "endSeconds": 4.5
    }
  ]
}
`;
        let asrResponse;
        try {
          asrResponse = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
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
  // STEP 3: KEYFRAME EXTRACTION & VIDEO OCR GRAPHICS SCAN (Phase 2.5)
  // =========================================================================
  try {
    onProgress({
      step: 'vision_ocr',
      progress: 55,
      message: 'Extracting scene keyframes & scanning on-screen graphics / lower-thirds (Phase 2.5)...',
    });

    extractedKeyframes = await extractKeyframes(videoPath, tempKeyframesDir, { intervalSeconds: 15, maxFrames: 12 });

    if (extractedKeyframes.length > 0) {
      ocrResult = await analyzeKeyframesOcr({
        keyframes: extractedKeyframes,
        scriptText,
        ai,
        model: 'gemini-2.5-flash',
      });
    }
  } catch (ocrErr) {
    console.warn('Scene keyframe OCR pass warning:', ocrErr.message);
  } finally {
    cleanupKeyframes(extractedKeyframes, tempKeyframesDir);
  }

  // =========================================================================
  // STEP 4: UPLOAD VIDEO FOR FULL MULTIMODAL SYNTHESIS
  // =========================================================================
  onProgress({
    step: 'uploading',
    progress: 72,
    message: 'Uploading video to Gemini Multimodal Engine for visual verification...',
  });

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

  onProgress({
    step: 'processing',
    progress: 82,
    message: 'Processing video frames and visual cadence on Gemini...',
  });

  let fileInfo = await ai.files.get({ name: fileName });
  let attempts = 0;
  const maxAttempts = 60;

  while (fileInfo.state === FileState.PROCESSING && attempts < maxAttempts) {
    attempts++;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    fileInfo = await ai.files.get({ name: fileName });
    onProgress({
      step: 'processing',
      progress: Math.min(88, 82 + attempts),
      message: `Analyzing visual frames and scene cadence (attempt ${attempts})...`,
    });
  }

  if (fileInfo.state === FileState.FAILED) {
    await ai.files.delete({ name: fileName }).catch(() => {});
    throw new Error('Gemini failed to process the video stream.');
  }

  if (fileInfo.state !== FileState.ACTIVE) {
    await ai.files.delete({ name: fileName }).catch(() => {});
    throw new Error(`Unexpected video processing state: ${fileInfo.state}`);
  }

  // =========================================================================
  // STEP 5: PROMPT SYNTHESIS WITH PRE-VERIFIED GROUND TRUTH
  // =========================================================================
  onProgress({
    step: 'analyzing',
    progress: 90,
    message: 'Synthesizing visual scenes, OCR graphics, and building comprehensive QA report...',
  });

  const groundedFindingsSummary = `
=== PRE-VERIFIED GROUND TRUTH FINDINGS (DETERMINISTIC PASS) ===
1. DSP Audio Silences Detected (FFmpeg): ${dspIssues.length} issues
${JSON.stringify(dspIssues, null, 2)}

2. DSP Volume Profile:
- Mean Volume: ${dspResult.volume?.meanVolumeDb ?? 'N/A'} dBFS
- Max Peak Volume: ${dspResult.volume?.maxVolumeDb ?? 'N/A'} dBFS
- Digital Clipping: ${dspResult.volume?.isClipping ? 'DETECTED' : 'None'}

3. Deterministic Speech Alignment Deviations: ${deterministicSpeechIssues.length} issues
${JSON.stringify(deterministicSpeechIssues, null, 2)}

4. Phase 2.5 Video OCR & On-Screen Graphics Detected:
- Graphics / Lower-Thirds Scanned: ${ocrResult.detectedGraphics?.length || 0}
${JSON.stringify(ocrResult.detectedGraphics || [], null, 2)}
- OCR Detected Visual Discrepancies: ${ocrResult.visualDiscrepancies?.length || 0}
${JSON.stringify(ocrResult.visualDiscrepancies || [], null, 2)}
==============================================================
`;

  const prompt = `
You are an expert AI Video Quality Assurance & Script Verification Auditor.
Your job is to thoroughly analyze the uploaded video and compare it against the provided original script.

=== ORIGINAL SCRIPT ===
${scriptText}
=======================

STRICTNESS MODE: ${strictness}
- If strict: Any wording variation or missing visual element must be marked as an issue.
- If balanced: Distinguish between actual errors vs acceptable natural speech variations (do not flag harmless natural synonyms unless corporate terminology or instructions strictly require it).
- If lenient: Only flag significant omissions, errors, or visual breaks.

${groundedFindingsSummary}

INSTRUCTIONS FOR SYNTHESIS:
1. The pre-verified ground truth findings above contain mathematically confirmed silences, dialogue mismatches, and OCR graphic findings.
2. Incorporate and harmonize these verified findings into your final issues list with their exact timestamps.
3. Focus your multimodal analysis on:
   - Visual mismatches (on-screen graphics, text slides, UI vs script directions).
   - Missing scenes / storyboard graphics.
   - Pronunciation errors and unclear speech.
   - Timing and lip-sync drift.
4. Categorize all issues using these exact category keys:
   - "missing_dialogue"
   - "script_mismatch"
   - "extra_dialogue"
   - "pronunciation_error"
   - "audio_issue"
   - "visual_mismatch"
   - "missing_scene"
   - "sync_issue"
   - "other_inconsistency"
5. Divide the entire video chronologically into sections covering every minute and second.
6. Provide executive ratings (Overall Accuracy %, Script Adherence %, Audio Quality Score, Visual Consistency Score, Overall Verdict).
7. Provide concrete editorial recommendations grouped by target role (Video Editor, Audio Engineer, Voice Talent, Motion Graphics).

Output your complete evaluation ONLY as a valid JSON object matching the following structure:
{
  "assessment": {
    "overallAccuracyPercentage": number,
    "scriptAdherencePercentage": number,
    "audioQualityScore": number,
    "audioQualityRating": "Excellent" | "Good" | "Fair" | "Poor",
    "audioQualityNotes": string,
    "visualConsistencyScore": number,
    "visualConsistencyRating": "Excellent" | "Good" | "Fair" | "Poor",
    "visualConsistencyNotes": string,
    "totalIssues": number,
    "overallStatus": "Approved" | "Needs Improvement" | "Rejected",
    "statusReason": string,
    "executiveSummary": string
  },
  "issues": [
    {
      "id": string,
      "startTimestamp": "MM:SS",
      "endTimestamp": "MM:SS",
      "startSeconds": number,
      "endSeconds": number,
      "category": "script_mismatch" | "missing_dialogue" | "extra_dialogue" | "pronunciation_error" | "audio_issue" | "visual_mismatch" | "missing_scene" | "sync_issue" | "other_inconsistency",
      "categoryLabel": string,
      "severity": "critical" | "warning" | "minor",
      "confidence": "confirmed" | "potential",
      "title": string,
      "description": string,
      "expectedContent": string,
      "actualContent": string,
      "suggestedCorrection": string,
      "source": string
    }
  ],
  "timelineSections": [
    {
      "sectionId": string,
      "timeRange": "MM:SS – MM:SS",
      "startSeconds": number,
      "endSeconds": number,
      "whatIsHappening": string,
      "scriptExpectation": string,
      "status": "follows" | "partial" | "diverged",
      "adherenceScore": number,
      "detectedErrors": [string],
      "notes": string
    }
  ],
  "recommendations": [
    {
      "id": string,
      "targetRole": string,
      "priority": "High" | "Medium" | "Low",
      "area": string,
      "recommendation": string
    }
  ]
}
`;

  try {
    let targetModel = model || 'gemini-2.5-flash';

    let response;
    try {
      response = await ai.models.generateContent({
        model: targetModel,
        contents: [
          {
            role: 'user',
            parts: [
              {
                fileData: {
                  fileUri: fileInfo.uri,
                  mimeType: fileInfo.mimeType,
                },
              },
              {
                text: prompt,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      });
    } catch (modelErr) {
      console.warn(`Primary model ${targetModel} encountered error, trying fallback gemini-2.5-flash...`, modelErr.message);
      response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                fileData: {
                  fileUri: fileInfo.uri,
                  mimeType: fileInfo.mimeType,
                },
              },
              {
                text: prompt,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      });
    }

    onProgress({
      step: 'finalizing',
      progress: 98,
      message: 'Harmonizing findings and finalizing verification audit...',
    });

    let rawText = response.text || '';
    rawText = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();

    let parsedResult;
    try {
      parsedResult = JSON.parse(rawText);
    } catch (parseErr) {
      console.error('Failed to parse Gemini response as JSON:', rawText);
      throw new Error(`Model returned malformed JSON: ${parseErr.message}`);
    }

    // Attach Phase 2 Complete metadata
    parsedResult.metadata = {
      videoTitle: videoOriginalName,
      analyzedAt: new Date().toISOString(),
      engine: 'AutoQA Phase 2 Complete Engine (DSP + Forced Alignment + Video OCR + Gemini Multimodal)',
      scriptWordCount: scriptText.trim().split(/\s+/).length,
      dsp: {
        available: dspResult.available,
        meanVolumeDb: dspResult.volume?.meanVolumeDb ?? null,
        maxVolumeDb: dspResult.volume?.maxVolumeDb ?? null,
        volumeStatus: dspResult.volume?.status ?? 'Unknown',
        isClipping: !!dspResult.volume?.isClipping,
        silencesDetectedCount: dspResult.silences?.length || 0,
        totalDeadAirSeconds: Math.round((dspResult.totalDeadAirSeconds || 0) * 10) / 10,
      },
      ocr: {
        available: ocrResult.available,
        keyframesScanned: extractedKeyframes.length,
        graphicsFound: ocrResult.detectedGraphics?.length || 0,
        discrepanciesDetected: ocrResult.visualDiscrepancies?.length || 0,
      },
    };

    // Calculate category summary
    const categorySummary = {
      missing_dialogue: { count: 0, label: 'Missing Dialogue', severity: 'critical' },
      script_mismatch: { count: 0, label: 'Script Mismatch', severity: 'warning' },
      audio_issue: { count: 0, label: 'Audio Issues & Silences', severity: 'warning' },
      pronunciation_error: { count: 0, label: 'Pronunciation Errors', severity: 'minor' },
      visual_mismatch: { count: 0, label: 'Visual Mismatches', severity: 'critical' },
      missing_scene: { count: 0, label: 'Missing Scenes / Visuals', severity: 'critical' },
      sync_issue: { count: 0, label: 'Timing & Sync Issues', severity: 'warning' },
      extra_dialogue: { count: 0, label: 'Extra / Unexpected Dialogue', severity: 'minor' },
      other_inconsistency: { count: 0, label: 'Other Inconsistencies', severity: 'minor' },
    };

    if (Array.isArray(parsedResult.issues)) {
      parsedResult.issues.forEach((iss, index) => {
        if (!iss.id) iss.id = `ISS-${String(index + 1).padStart(3, '0')}`;
        const cat = iss.category || 'other_inconsistency';
        if (categorySummary[cat]) {
          categorySummary[cat].count += 1;
        } else {
          categorySummary[cat] = { count: 1, label: iss.categoryLabel || cat, severity: iss.severity || 'warning' };
        }
      });
      parsedResult.assessment.totalIssues = parsedResult.issues.length;
    }

    parsedResult.categorySummary = categorySummary;

    return parsedResult;
  } finally {
    // Delete video from Gemini server
    ai.files.delete({ name: fileName }).catch((delErr) => {
      console.warn('Note: Could not delete temporary Gemini file:', delErr.message);
    });
  }
}

module.exports = {
  analyzeVideoWithScript,
};
