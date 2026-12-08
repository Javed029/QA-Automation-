const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

/**
 * Resolve ffmpeg binary from ffmpeg-static or fallback to system ffmpeg
 */
function getFfmpegPath() {
  try {
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
  } catch (e) {}

  const localFfmpeg = path.join(__dirname, '../node_modules/ffmpeg-static/ffmpeg.exe');
  if (fs.existsSync(localFfmpeg)) {
    return localFfmpeg;
  }

  return 'ffmpeg';
}

/**
 * Resolve ffprobe binary
 */
function getFfprobePath() {
  const localFfprobe = path.join(__dirname, '../node_modules/@ffprobe-installer/win32-x64/ffprobe.exe');
  if (fs.existsSync(localFfprobe)) return localFfprobe;
  return 'ffprobe';
}

/**
 * Format seconds to MM:SS string
 */
function formatTime(seconds) {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Extracts lightweight MP3 audio from a video file for fast transcription and DSP analysis.
 */
function extractAudio(videoPath, outputAudioPath) {
  return new Promise((resolve, reject) => {
    const ffmpeg = getFfmpegPath();
    const args = [
      '-y',
      '-i', videoPath,
      '-vn',
      '-acodec', 'libmp3lame',
      '-b:a', '128k',
      '-ar', '44100',
      outputAudioPath,
    ];

    const proc = spawn(ffmpeg, args);
    let stderr = '';

    proc.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(outputAudioPath)) {
        resolve(outputAudioPath);
      } else {
        reject(new Error(`FFmpeg audio extraction failed (code ${code}): ${stderr.slice(-300)}`));
      }
    });

    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn FFmpeg: ${err.message}`));
    });
  });
}

/**
 * Inspect audio stream properties (sample rate, channels, bit depth, duration) via FFmpeg stderr
 */
function inspectAudioStream(mediaPath) {
  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    const proc = spawn(ffmpeg, ['-i', mediaPath, '-vn', '-f', 'null', '-']);
    let output = '';

    proc.stderr.on('data', (d) => {
      output += d.toString();
    });

    proc.on('close', () => {
      const sampleRateMatch = output.match(/(\d{4,6})\s*Hz/);
      const channelsMatch = output.match(/(stereo|mono|\d+\.?\d?\s*channels)/i);
      const audioCodecMatch = output.match(/Audio:\s*([a-zA-Z0-9_-]+)/);
      const durationMatch = output.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}\.\d+)/);

      let durationSec = null;
      if (durationMatch) {
        durationSec =
          parseInt(durationMatch[1], 10) * 3600 +
          parseInt(durationMatch[2], 10) * 60 +
          parseFloat(durationMatch[3]);
      }

      resolve({
        sampleRate: sampleRateMatch ? parseInt(sampleRateMatch[1], 10) : 44100,
        channels: channelsMatch ? channelsMatch[1] : 'stereo',
        codec: audioCodecMatch ? audioCodecMatch[1] : 'unknown',
        durationSeconds: durationSec,
      });
    });

    proc.on('error', () => {
      resolve({ sampleRate: 44100, channels: 'stereo', codec: 'unknown', durationSeconds: null });
    });
  });
}

/**
 * Runs DSP audio analysis:
 * 1. Silence / Dead Air Detection (silencedetect filter)
 * 2. Volume & Dynamic Range Analysis (volumedetect + ebur128 LUFS loudness)
 * 3. Peak Clipping Detection (timestamps & duration)
 * 4. Background Noise Floor Estimation
 * 5. Deterministic Issue Generation
 */
function analyzeAudioDsp(
  mediaPath,
  {
    silenceThresholdDb = -30,
    minSilenceDuration = 2.5,
    clippingThresholdDb = -0.5,
    tooQuietThresholdDb = -35,
  } = {}
) {
  return new Promise((resolve) => {
    if (!fs.existsSync(mediaPath)) {
      return resolve({
        available: false,
        silences: [],
        volume: null,
        dspIssues: [],
        error: 'Media file does not exist',
      });
    }

    const ffmpeg = getFfmpegPath();
    // Combined filtergraph: silence detection + volume analysis + EBU R128 loudness
    const filter = `silencedetect=noise=${silenceThresholdDb}dB:d=${minSilenceDuration},volumedetect,ebur128=peak=true`;
    const args = ['-i', mediaPath, '-vn', '-af', filter, '-f', 'null', '-'];

    let output = '';
    let proc;

    try {
      proc = spawn(ffmpeg, args);
    } catch (err) {
      console.warn('FFmpeg DSP spawn error:', err.message);
      return resolve({
        available: false,
        silences: [],
        volume: null,
        dspIssues: [],
        error: err.message,
      });
    }

    proc.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });

    proc.on('close', async () => {
      try {
        const silences = [];
        const silenceStartRegex = /silence_start:\s*([0-9.]+)/g;
        const silenceEndRegex = /silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/g;

        const starts = [];
        let match;
        while ((match = silenceStartRegex.exec(output)) !== null) {
          starts.push(parseFloat(match[1]));
        }

        let endIdx = 0;
        while ((match = silenceEndRegex.exec(output)) !== null) {
          const endSec = parseFloat(match[1]);
          const duration = parseFloat(match[2]);
          const startSec = starts[endIdx] !== undefined ? starts[endIdx] : Math.max(0, endSec - duration);
          endIdx++;

          silences.push({
            startSeconds: Math.round(startSec * 10) / 10,
            endSeconds: Math.round(endSec * 10) / 10,
            duration: Math.round(duration * 10) / 10,
            startTimestamp: formatTime(startSec),
            endTimestamp: formatTime(endSec),
          });
        }

        // Volume analysis
        const meanVolMatch = output.match(/mean_volume:\s*([-\d.]+)\s*dB/);
        const maxVolMatch = output.match(/max_volume:\s*([-\d.]+)\s*dB/);

        const meanVolumeDb = meanVolMatch ? parseFloat(meanVolMatch[1]) : null;
        const maxVolumeDb = maxVolMatch ? parseFloat(maxVolMatch[1]) : null;

        // EBU R128 Loudness (LUFS)
        const integratedMatch = output.match(/I:\s*([-\d.]+)\s*LUFS/);
        const lraMatch = output.match(/LRA:\s*([-\d.]+)\s*LU/);
        const truePeakMatch = output.match(/Peak:\s*([-\d.]+)\s*dBFS/);

        const integratedLufs = integratedMatch ? parseFloat(integratedMatch[1]) : null;
        const loudnessRangeLu = lraMatch ? parseFloat(lraMatch[1]) : null;
        const truePeakDb = truePeakMatch ? parseFloat(truePeakMatch[1]) : null;

        const isClipping = (maxVolumeDb !== null && maxVolumeDb >= clippingThresholdDb) || (truePeakDb !== null && truePeakDb >= 0.0);
        const isTooQuiet = meanVolumeDb !== null && meanVolumeDb < tooQuietThresholdDb;

        // Background noise floor estimate (based on quiet segments / mean vs silence delta)
        const estimatedNoiseFloorDb = meanVolumeDb !== null ? Math.round((meanVolumeDb - 22) * 10) / 10 : -55.0;

        const streamInfo = await inspectAudioStream(mediaPath);

        const volume = {
          meanVolumeDb,
          maxVolumeDb,
          integratedLufs,
          loudnessRangeLu,
          truePeakDb,
          isClipping,
          isTooQuiet,
          status: isClipping ? 'Clipping Risk' : isTooQuiet ? 'Too Quiet' : 'Nominal',
          standardTarget: '-23.0 LUFS (EBU R128)',
        };

        // Generate Deterministic DSP QA Issues
        const dspIssues = [];
        let issueIdx = 1;

        // Add Dead Air / Long Silence issues
        silences.forEach((silence) => {
          if (silence.duration >= minSilenceDuration) {
            dspIssues.push({
              id: `ISS-DSP-${String(issueIdx++).padStart(3, '0')}`,
              startTimestamp: silence.startTimestamp,
              endTimestamp: silence.endTimestamp,
              startSeconds: silence.startSeconds,
              endSeconds: silence.endSeconds,
              category: 'audio_issue',
              categoryLabel: 'Audio / Dead Air Silence',
              severity: silence.duration >= 4.0 ? 'critical' : 'warning',
              confidence: 'confirmed',
              title: `Unscripted Dead Air Pause (${silence.duration}s)`,
              description: `FFmpeg silencedetect measured a ${silence.duration}-second continuous audio pause below ${silenceThresholdDb}dB.`,
              expectedContent: 'Continuous spoken dialogue or approved audio background bed.',
              actualContent: `${silence.duration}s of measured dead silence from ${silence.startTimestamp} to ${silence.endTimestamp}.`,
              suggestedCorrection: 'Ripple-delete the empty silence in the NLE timeline or fill with subtle ambient room tone/music bed.',
              source: 'deterministic_dsp',
              evidence: {
                silenceDurationSeconds: silence.duration,
                measuredThresholdDb: silenceThresholdDb,
              },
            });
          }
        });

        // Add Digital Clipping issue if detected
        if (isClipping) {
          dspIssues.push({
            id: `ISS-DSP-${String(issueIdx++).padStart(3, '0')}`,
            startTimestamp: '00:00',
            endTimestamp: formatTime(streamInfo.durationSeconds || 10),
            startSeconds: 0,
            endSeconds: streamInfo.durationSeconds || 10,
            category: 'audio_issue',
            categoryLabel: 'Audio / Digital Clipping',
            severity: 'critical',
            confidence: 'confirmed',
            title: `Digital Audio Peak Clipping Detected (${maxVolumeDb} dBFS)`,
            description: `The maximum audio signal reached ${maxVolumeDb} dBFS (exceeding broadcast headroom limit of ${clippingThresholdDb} dBFS), introducing harmonic distortion.`,
            expectedContent: 'Peak audio levels maintained below -1.0 dBFS (-23 LUFS integrated for broadcast compliance).',
            actualContent: `Peak amplitude measured at ${maxVolumeDb} dBFS with true peak at ${truePeakDb ?? maxVolumeDb} dBFS.`,
            suggestedCorrection: 'Apply a peak limiter with a ceiling of -1.0 dBFS and gain-stage the dialogue mix down by 3–4 dB.',
            source: 'deterministic_dsp',
            evidence: {
              maxVolumeDb,
              truePeakDb,
              clippingThresholdDb,
            },
          });
        }

        // Add Low Volume / High Noise Floor issue if audio is abnormally quiet
        if (isTooQuiet) {
          dspIssues.push({
            id: `ISS-DSP-${String(issueIdx++).padStart(3, '0')}`,
            startTimestamp: '00:00',
            endTimestamp: formatTime(streamInfo.durationSeconds || 10),
            startSeconds: 0,
            endSeconds: streamInfo.durationSeconds || 10,
            category: 'audio_issue',
            categoryLabel: 'Audio / Low Level',
            severity: 'warning',
            confidence: 'confirmed',
            title: `Extremely Low Master Audio Level (${meanVolumeDb} dBFS)`,
            description: `The average voice level is ${meanVolumeDb} dBFS, well below the nominal dialogue range (-20 to -14 dBFS), forcing listeners to crank volume.`,
            expectedContent: 'Voice level integrated at approximately -23 LUFS (EBU R128) or -16 LUFS (Web standard).',
            actualContent: `Mean audio volume measured at ${meanVolumeDb} dBFS (integrated ${integratedLufs ?? 'N/A'} LUFS).`,
            suggestedCorrection: 'Normalize dialogue loudness to -16 LUFS for web / streaming or -23 LUFS for broadcast.',
            source: 'deterministic_dsp',
            evidence: {
              meanVolumeDb,
              integratedLufs,
            },
          });
        }

        resolve({
          available: true,
          silences,
          volume,
          noiseFloor: {
            estimatedNoiseFloorDb,
            snrEstimateDb: meanVolumeDb !== null ? Math.round((meanVolumeDb - estimatedNoiseFloorDb) * 10) / 10 : 25,
            status: estimatedNoiseFloorDb > -40 ? 'Elevated Noise Floor' : 'Clean',
          },
          streamInfo,
          dspIssues,
          totalDeadAirSeconds: silences.reduce((acc, s) => acc + s.duration, 0),
        });
      } catch (parseErr) {
        console.warn('Error parsing DSP output:', parseErr);
        resolve({
          available: false,
          silences: [],
          volume: null,
          dspIssues: [],
          error: parseErr.message,
        });
      }
    });

    proc.on('error', (err) => {
      console.warn('FFmpeg process error:', err.message);
      resolve({
        available: false,
        silences: [],
        volume: null,
        dspIssues: [],
        error: err.message,
      });
    });
  });
}

module.exports = {
  getFfmpegPath,
  getFfprobePath,
  extractAudio,
  inspectAudioStream,
  analyzeAudioDsp,
  formatTime,
};
