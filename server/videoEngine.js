const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { getFfmpegPath, formatTime } = require('./audioDsp');

/**
 * Deterministic Video Quality Engine:
 * 1. Black frame detection (blackdetect filter)
 * 2. Frozen / duplicate frame detection (freezedetect filter)
 * 3. Video stream metadata extraction (resolution, frame rate, duration, codec, bitrate)
 * 4. Adaptive scene transition keyframe extraction
 */

/**
 * Extracts comprehensive video container and stream metadata
 */
function inspectVideoMetadata(videoPath) {
  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    const args = ['-i', videoPath, '-hide_banner'];

    let output = '';
    const proc = spawn(ffmpeg, args);

    proc.stderr.on('data', (d) => {
      output += d.toString();
    });

    proc.on('close', () => {
      // Parse resolution (e.g., 1920x1080)
      const resMatch = output.match(/Video:.*?,\s*(\d{3,5})x(\d{3,5})/);
      // Parse FPS (e.g., 29.97 fps, 30 fps, 60 fps)
      const fpsMatch = output.match(/(\d+(?:\.\d+)?)\s*fps/);
      // Parse Codec (e.g., h264, hevc, vp9)
      const codecMatch = output.match(/Video:\s*([a-zA-Z0-9_-]+)/);
      // Parse Bitrate (e.g., 2500 kb/s)
      const bitrateMatch = output.match(/bitrate:\s*(\d+)\s*kb\/s/);
      // Parse Duration
      const durMatch = output.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);

      let durationSec = 0;
      if (durMatch) {
        durationSec =
          parseInt(durMatch[1], 10) * 3600 +
          parseInt(durMatch[2], 10) * 60 +
          parseFloat(durMatch[3]);
      }

      const width = resMatch ? parseInt(resMatch[1], 10) : 1920;
      const height = resMatch ? parseInt(resMatch[2], 10) : 1080;
      const fps = fpsMatch ? parseFloat(fpsMatch[1]) : 30;

      resolve({
        width,
        height,
        resolution: `${width}x${height}`,
        aspectRatio: `${Math.round((width / height) * 100) / 100}:1`,
        fps: Math.round(fps * 100) / 100,
        codec: codecMatch ? codecMatch[1] : 'h264',
        bitrateKbps: bitrateMatch ? parseInt(bitrateMatch[1], 10) : null,
        durationSeconds: Math.round(durationSec * 10) / 10,
        durationFormatted: formatTime(durationSec),
      });
    });

    proc.on('error', () => {
      resolve({
        width: 1920,
        height: 1080,
        resolution: '1920x1080',
        aspectRatio: '1.78:1',
        fps: 30,
        codec: 'unknown',
        bitrateKbps: null,
        durationSeconds: 0,
        durationFormatted: '00:00',
      });
    });
  });
}

/**
 * Detects black frames and frozen frames using native FFmpeg filters
 */
function detectBlackAndFrozenFrames(
  videoPath,
  { blackMinDuration = 0.5, blackPicRatio = 0.98, freezeMinDuration = 2.0 } = {}
) {
  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    // Combined filter: blackdetect and freezedetect
    const filter = `blackdetect=d=${blackMinDuration}:pic_th=${blackPicRatio},freezedetect=n=0.003:d=${freezeMinDuration}`;
    const args = ['-i', videoPath, '-an', '-vf', filter, '-f', 'null', '-'];

    let output = '';
    let proc;

    try {
      proc = spawn(ffmpeg, args);
    } catch (err) {
      console.warn('Black/freeze detection spawn error:', err.message);
      return resolve({ blackFrames: [], frozenFrames: [], issues: [] });
    }

    proc.stderr.on('data', (d) => {
      output += d.toString();
    });

    proc.on('close', () => {
      const blackFrames = [];
      const frozenFrames = [];
      const issues = [];
      let issueCounter = 1;

      // Parse blackdetect output:
      // [blackdetect @ ...] black_start:12.5 black_end:14.2 black_duration:1.7
      const blackRegex = /black_start:\s*([0-9.]+)\s+black_end:\s*([0-9.]+)\s+black_duration:\s*([0-9.]+)/g;
      let bMatch;
      while ((bMatch = blackRegex.exec(output)) !== null) {
        const start = parseFloat(bMatch[1]);
        const end = parseFloat(bMatch[2]);
        const dur = parseFloat(bMatch[3]);

        blackFrames.push({
          startSeconds: Math.round(start * 10) / 10,
          endSeconds: Math.round(end * 10) / 10,
          durationSeconds: Math.round(dur * 10) / 10,
          startTimestamp: formatTime(start),
          endTimestamp: formatTime(end),
        });

        issues.push({
          id: `ISS-VID-BLK-${String(issueCounter++).padStart(3, '0')}`,
          startTimestamp: formatTime(start),
          endTimestamp: formatTime(end),
          startSeconds: Math.round(start * 10) / 10,
          endSeconds: Math.round(end * 10) / 10,
          category: 'visual_mismatch',
          categoryLabel: 'Visual / Black Screen Gap',
          severity: dur >= 1.5 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Black Screen Gap (${dur.toFixed(1)}s)`,
          description: `FFmpeg blackdetect observed ${dur.toFixed(1)} seconds of black video frame dropout.`,
          expectedContent: 'Continuous video scene or animated presentation graphic.',
          actualContent: `Black screen blackout from ${formatTime(start)} to ${formatTime(end)}.`,
          suggestedCorrection: 'Trim the black frame gap or overlay intended B-roll/graphics asset.',
          source: 'deterministic_video_cv',
          evidence: {
            blackDurationSeconds: dur,
            picThreshold: blackPicRatio,
          },
        });
      }

      // Parse freezedetect output:
      // [freezedetect @ ...] freeze_start: 34.500000
      // [freezedetect @ ...] freeze_end: 37.200000 | freeze_duration: 2.700000
      const freezeStartRegex = /freeze_start:\s*([0-9.]+)/g;
      const freezeEndRegex = /freeze_end:\s*([0-9.]+)\s*\|\s*freeze_duration:\s*([0-9.]+)/g;

      const fStarts = [];
      let fsMatch;
      while ((fsMatch = freezeStartRegex.exec(output)) !== null) {
        fStarts.push(parseFloat(fsMatch[1]));
      }

      let fEndIdx = 0;
      let feMatch;
      while ((feMatch = freezeEndRegex.exec(output)) !== null) {
        const end = parseFloat(feMatch[1]);
        const dur = parseFloat(feMatch[2]);
        const start = fStarts[fEndIdx] !== undefined ? fStarts[fEndIdx] : Math.max(0, end - dur);
        fEndIdx++;

        frozenFrames.push({
          startSeconds: Math.round(start * 10) / 10,
          endSeconds: Math.round(end * 10) / 10,
          durationSeconds: Math.round(dur * 10) / 10,
          startTimestamp: formatTime(start),
          endTimestamp: formatTime(end),
        });

        issues.push({
          id: `ISS-VID-FRZ-${String(issueCounter++).padStart(3, '0')}`,
          startTimestamp: formatTime(start),
          endTimestamp: formatTime(end),
          startSeconds: Math.round(start * 10) / 10,
          endSeconds: Math.round(end * 10) / 10,
          category: 'visual_mismatch',
          categoryLabel: 'Visual / Frozen Video Frame',
          severity: dur >= 3.0 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Frozen Static Frame (${dur.toFixed(1)}s)`,
          description: `FFmpeg freezedetect identified a static frozen frame persisting for ${dur.toFixed(1)} seconds.`,
          expectedContent: 'Active presenter motion or dynamic screen interaction.',
          actualContent: `Identical static video frame held motionless for ${dur.toFixed(1)}s.`,
          suggestedCorrection: 'Check video timeline for dropped video track or accidental pause cut.',
          source: 'deterministic_video_cv',
          evidence: {
            freezeDurationSeconds: dur,
          },
        });
      }

      resolve({
        blackFrames,
        frozenFrames,
        issues,
      });
    });

    proc.on('error', (err) => {
      console.warn('Black/freeze detector error:', err.message);
      resolve({ blackFrames: [], frozenFrames: [], issues: [] });
    });
  });
}

/**
 * Adaptive Keyframe Extractor:
 * Samples keyframes at detected scene boundaries (`gt(scene,0.3)`) covering the complete video,
 * with fallback to regular interval if video has few scene cuts.
 */
function extractAdaptiveKeyframes(
  videoPath,
  outputDir,
  { sceneThreshold = 0.3, maxFrames = 24, fallbackIntervalSec = 15 } = {}
) {
  return new Promise((resolve) => {
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const ffmpeg = getFfmpegPath();
    const outPattern = path.join(outputDir, 'kf_%03d.jpg');

    // First attempt: scene cut detection + scale to 640px
    const filter = `select='gt(scene,${sceneThreshold})+isnan(prev_selected_t)+gte(t-prev_selected_t,${fallbackIntervalSec})',scale=640:-1`;
    const args = [
      '-y',
      '-i', videoPath,
      '-vf', filter,
      '-vsync', 'vfr',
      '-vframes', String(maxFrames),
      '-q:v', '3',
      outPattern,
    ];

    let proc;
    try {
      proc = spawn(ffmpeg, args);
    } catch (err) {
      console.warn('Keyframe extraction spawn error:', err.message);
      return resolve([]);
    }

    proc.on('close', () => {
      try {
        const files = fs
          .readdirSync(outputDir)
          .filter((f) => f.startsWith('kf_') && f.endsWith('.jpg'))
          .sort();

        const keyframes = files.map((file, idx) => {
          const sec = (idx + 1) * fallbackIntervalSec;
          return {
            fileName: file,
            filePath: path.join(outputDir, file),
            timestampSeconds: sec,
            timestampFormatted: formatTime(sec),
          };
        });

        resolve(keyframes);
      } catch (err) {
        console.warn('Keyframe read error:', err.message);
        resolve([]);
      }
    });

    proc.on('error', (err) => {
      console.warn('Keyframe process error:', err.message);
      resolve([]);
    });
  });
}

module.exports = {
  inspectVideoMetadata,
  detectBlackAndFrozenFrames,
  extractAdaptiveKeyframes,
};
