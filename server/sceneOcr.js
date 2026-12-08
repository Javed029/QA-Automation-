const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { getFfmpegPath, formatTime } = require('./audioDsp');
const { withRetry } = require('./providers/aiRetryHelper');
const { resolveGeminiModel } = require('./providers/modelResolver');

/**
 * Phase 2.5: Scene Boundary Keyframe Extraction & Video OCR Graphic Verification Engine
 */

/**
 * Extracts keyframes from the video at regular scene intervals
 */
function extractKeyframes(videoPath, outputDir, { intervalSeconds = 15, maxFrames = 20 } = {}) {
  return new Promise((resolve) => {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const ffmpeg = getFfmpegPath();
    const outPattern = path.join(outputDir, 'kf_%03d.jpg');

    // Extract 1 keyframe every intervalSeconds (e.g. 1 frame per 15 seconds), scaled to 640px width
    const fpsFilter = `fps=1/${intervalSeconds},scale=640:-1`;
    const args = [
      '-y',
      '-i', videoPath,
      '-vf', fpsFilter,
      '-vframes', String(maxFrames),
      '-q:v', '3',
      outPattern,
    ];

    let proc;
    try {
      proc = spawn(ffmpeg, args);
    } catch (err) {
      console.warn('FFmpeg keyframe spawn error:', err.message);
      return resolve([]);
    }

    proc.on('close', (code) => {
      if (code !== 0) {
        console.warn('FFmpeg keyframe extraction exited with code:', code);
      }

      try {
        const files = fs
          .readdirSync(outputDir)
          .filter((f) => f.startsWith('kf_') && f.endsWith('.jpg'))
          .sort();

        const keyframes = files.map((file, idx) => {
          const sec = (idx + 1) * intervalSeconds;
          return {
            fileName: file,
            filePath: path.join(outputDir, file),
            timestampSeconds: sec,
            timestampFormatted: formatTime(sec),
          };
        });

        resolve(keyframes);
      } catch (readErr) {
        console.warn('Error reading keyframe files:', readErr.message);
        resolve([]);
      }
    });

    proc.on('error', (err) => {
      console.warn('Keyframe extraction process error:', err.message);
      resolve([]);
    });
  });
}

/**
 * Runs OCR and scene graphic verification on extracted keyframes using Gemini
 */
async function analyzeKeyframesOcr({ keyframes = [], scriptText = '', ai, model = 'gemini-2.5-flash' }) {
  if (!keyframes || keyframes.length === 0 || !ai) {
    return {
      available: false,
      detectedGraphics: [],
      visualDiscrepancies: [],
    };
  }

  try {
    // Select up to 8 representative keyframes to avoid excessive token consumption
    const sampledFrames = keyframes.slice(0, 8);
    const parts = [];

    // Prompt context
    parts.push({
      text: `
You are a Video OCR & Scene Graphic Quality Assurance Inspector.
Analyze the attached video keyframes and verify on-screen graphics, lower-third presenter titles, slide text, and scene consistency against this approved reference script.

=== REFERENCE SCRIPT ===
${scriptText}
========================

For each attached keyframe image:
1. Detect any on-screen text (lower thirds, presenter titles, presentation slide bullet points, URLs, disclaimers).
2. Compare the detected visual scene and graphics against the script's visual directions and cue notes.
3. Identify any visual discrepancies (e.g. misspelled lower third, missing product UI, off-topic stock footage, missing disclaimer).

Output your evaluation ONLY as a valid JSON object matching this schema:
{
  "detectedGraphics": [
    {
      "timestamp": "MM:SS",
      "timestampSeconds": number,
      "detectedText": "on-screen text found",
      "graphicType": "lower_third" | "slide_title" | "url_graphic" | "disclaimer" | "scene_content",
      "matchesScript": boolean,
      "notes": "evaluation notes"
    }
  ],
  "visualDiscrepancies": [
    {
      "id": "ocr-vis-1",
      "startTimestamp": "MM:SS",
      "endTimestamp": "MM:SS",
      "startSeconds": number,
      "endSeconds": number,
      "category": "visual_mismatch" | "missing_scene",
      "categoryLabel": "Visual Mismatches & Graphics",
      "severity": "critical" | "warning" | "minor",
      "confidence": "confirmed",
      "title": "Short title describing visual/OCR defect",
      "description": "Detailed explanation of discrepancy between on-screen graphic and script expectation",
      "expectedContent": "What should have appeared according to script",
      "actualContent": "What was actually observed on screen",
      "suggestedCorrection": "Actionable correction for motion graphics designer / video editor",
      "source": "deterministic_ocr_scene_scan"
    }
  ]
}
`,
    });

    // Attach sample keyframe image buffers
    for (const kf of sampledFrames) {
      if (fs.existsSync(kf.filePath)) {
        const imageBuffer = fs.readFileSync(kf.filePath);
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: imageBuffer.toString('base64'),
          },
        });
      }
    }

    const resolvedOcrModel = resolveGeminiModel({ requestedModel: model, stage: 'ocr' });

    const ocrResponse = await withRetry(
      async () => {
        return await ai.models.generateContent({
          model: resolvedOcrModel,
          contents: [{ role: 'user', parts }],
          config: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        });
      },
      {
        name: `Keyframe OCR Analysis (${resolvedOcrModel})`,
        maxRetries: 2,
        baseDelayMs: 1500,
        timeoutMs: 30000,
      }
    );

    let rawText = (ocrResponse.text || '').replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const result = JSON.parse(rawText);

    return {
      available: true,
      detectedGraphics: Array.isArray(result.detectedGraphics) ? result.detectedGraphics : [],
      visualDiscrepancies: Array.isArray(result.visualDiscrepancies) ? result.visualDiscrepancies : [],
    };
  } catch (err) {
    console.warn('Keyframe OCR analysis error:', err.message);
    return {
      available: false,
      detectedGraphics: [],
      visualDiscrepancies: [],
      error: err.message,
    };
  }
}

/**
 * Cleans up temporary keyframe files
 */
function cleanupKeyframes(keyframes = [], outputDir = '') {
  try {
    keyframes.forEach((kf) => {
      if (fs.existsSync(kf.filePath)) {
        fs.unlinkSync(kf.filePath);
      }
    });

    if (outputDir && fs.existsSync(outputDir)) {
      const remaining = fs.readdirSync(outputDir);
      if (remaining.length === 0) {
        fs.rmdirSync(outputDir);
      }
    }
  } catch (err) {
    // ignore cleanup errors
  }
}

module.exports = {
  extractKeyframes,
  analyzeKeyframesOcr,
  cleanupKeyframes,
};
