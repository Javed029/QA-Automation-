const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// Resolve ffmpeg binary from ffmpeg-static or fallback to system ffmpeg
function getFfmpegPath() {
  try {
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
      return ffmpegStatic;
    }
  } catch (e) {
    // ignore
  }

  // Check node_modules local path
  const localFfmpeg = path.join(__dirname, '../node_modules/ffmpeg-static/ffmpeg.exe');
  if (fs.existsSync(localFfmpeg)) {
    return localFfmpeg;
  }

  // Fallback to system PATH
  return 'ffmpeg';
}

/**
 * Format seconds to MM:SS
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
 * Runs DSP audio analysis:
 * 1. Silence / Dead Air Detection (e.g. noise <= -30dB for >= 2.5s)
 * 2. Volume & Dynamic Range Analysis (mean volume, max peak, clipping detection)
 */
function analyzeAudioDsp(mediaPath, { silenceThresholdDb = -30, minSilenceDuration = 2.5 } = {}) {
  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    const filter = `silencedetect=noise=${silenceThresholdDb}dB:d=${minSilenceDuration},volumedetect`;
    const args = [
      '-i', mediaPath,
      '-vn',
      '-af', filter,
      '-f', 'null',
      '-',
    ];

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
        error: err.message,
      });
    }

    proc.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });

    proc.on('close', () => {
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

        const volume = {
          meanVolumeDb,
          maxVolumeDb,
          isClipping: maxVolumeDb !== null && maxVolumeDb >= -0.5,
          isTooQuiet: meanVolumeDb !== null && meanVolumeDb < -35,
          status: maxVolumeDb >= -0.5 ? 'Clipping Risk' : (meanVolumeDb < -35 ? 'Too Quiet' : 'Nominal'),
        };

        resolve({
          available: true,
          silences,
          volume,
          totalDeadAirSeconds: silences.reduce((acc, s) => acc + s.duration, 0),
        });
      } catch (parseErr) {
        console.warn('Error parsing DSP output:', parseErr);
        resolve({
          available: false,
          silences: [],
          volume: null,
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
        error: err.message,
      });
    });
  });
}

module.exports = {
  getFfmpegPath,
  extractAudio,
  analyzeAudioDsp,
  formatTime,
};
