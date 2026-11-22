const Diff = require('diff');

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
 * Clean & normalize a word for phonetic/token comparison
 */
function normalizeWord(word) {
  return word
    .toLowerCase()
    .replace(/[^\w\s']/g, '')
    .trim();
}

/**
 * Tokenizes text into an array of words with original and normalized forms
 */
function tokenize(text) {
  const rawWords = text.match(/\S+/g) || [];
  return rawWords.map((raw, idx) => ({
    raw,
    normalized: normalizeWord(raw),
    index: idx,
  }));
}

/**
 * Common English contractions and harmless equivalences for balanced mode
 */
const CONTRACTIONS = {
  "don't": "do not",
  "do not": "don't",
  "can't": "cannot",
  "cannot": "can't",
  "won't": "will not",
  "will not": "won't",
  "it's": "it is",
  "it is": "it's",
  "we're": "we are",
  "we are": "we're",
  "you're": "you are",
  "you are": "you're",
  "they're": "they are",
  "they are": "they're",
  "that's": "that is",
  "that is": "that's",
  "there's": "there is",
  "there is": "there's",
  "i'm": "i am",
  "i am": "i'm",
  "i've": "i have",
  "i have": "i've",
  "you've": "you have",
  "you have": "you've",
  "we've": "we have",
  "we have": "we've",
};

/**
 * Checks if two words or small phrases are acceptable equivalent variations
 */
function isHarmlessVariation(w1, w2) {
  const n1 = normalizeWord(w1);
  const n2 = normalizeWord(w2);
  if (n1 === n2) return true;
  if (CONTRACTIONS[n1] === n2 || CONTRACTIONS[n2] === n1) return true;
  return false;
}

/**
 * Deterministic alignment between Reference Script and Spoken Timestamped Segments.
 *
 * @param {string} scriptText - The original reference script.
 * @param {Array<{ text: string, startSeconds: number, endSeconds: number, words?: Array<{word: string, start: number, end: number}> }>} spokenSegments - Timestamped spoken dialogue.
 * @param {'strict'|'balanced'|'lenient'} strictness - QA strictness mode.
 * @returns {Array<object>} List of deterministic dialogue issues with exact timestamps.
 */
function alignScriptWithSpokenAudio(scriptText, spokenSegments = [], strictness = 'balanced') {
  if (!scriptText || !spokenSegments || spokenSegments.length === 0) {
    return [];
  }

  // Flatten spoken words with interpolated or exact timestamps
  const spokenTokens = [];
  spokenSegments.forEach((segment) => {
    if (segment.words && segment.words.length > 0) {
      segment.words.forEach((w) => {
        spokenTokens.push({
          raw: w.word,
          normalized: normalizeWord(w.word),
          startSeconds: w.start !== undefined ? w.start : segment.startSeconds,
          endSeconds: w.end !== undefined ? w.end : segment.endSeconds,
        });
      });
    } else {
      // Interpolate timestamps across words in segment if individual word timestamps aren't provided
      const words = segment.text.match(/\S+/g) || [];
      const totalWords = words.length || 1;
      const duration = Math.max(0.2, (segment.endSeconds || 0) - (segment.startSeconds || 0));
      const wordDuration = duration / totalWords;

      words.forEach((w, idx) => {
        const start = Math.round(((segment.startSeconds || 0) + idx * wordDuration) * 100) / 100;
        const end = Math.round((start + wordDuration) * 100) / 100;
        spokenTokens.push({
          raw: w,
          normalized: normalizeWord(w),
          startSeconds: start,
          endSeconds: end,
        });
      });
    }
  });

  const scriptTokens = tokenize(scriptText);
  const scriptNormList = scriptTokens.map((t) => t.normalized);
  const spokenNormList = spokenTokens.map((t) => t.normalized);

  // Run array diff
  const diffs = Diff.diffArrays(scriptNormList, spokenNormList);

  const issues = [];
  let scriptIndex = 0;
  let spokenIndex = 0;
  let issueCounter = 1;

  for (let i = 0; i < diffs.length; i++) {
    const part = diffs[i];
    const nextPart = diffs[i + 1];

    // CASE 1: Substitution / Script Mismatch (Removed from script AND Added to spoken)
    if (part.removed && nextPart && nextPart.added) {
      const removedWords = scriptTokens.slice(scriptIndex, scriptIndex + part.count).map((t) => t.raw);
      const addedWords = spokenTokens.slice(spokenIndex, spokenIndex + nextPart.count).map((t) => t.raw);

      const expectedText = removedWords.join(' ');
      const actualText = addedWords.join(' ');

      // Check if it's a harmless variation in balanced or lenient mode
      const isHarmless =
        strictness !== 'strict' &&
        (isHarmlessVariation(expectedText, actualText) ||
          (strictness === 'lenient' && removedWords.length <= 1 && addedWords.length <= 1));

      if (!isHarmless) {
        const firstSpoken = spokenTokens[spokenIndex] || {};
        const lastSpoken = spokenTokens[spokenIndex + nextPart.count - 1] || firstSpoken;
        const startSec = firstSpoken.startSeconds || 0;
        const endSec = lastSpoken.endSeconds || startSec + 1;

        issues.push({
          id: `det-diff-${issueCounter++}`,
          startTimestamp: formatTime(startSec),
          endTimestamp: formatTime(endSec),
          startSeconds: startSec,
          endSeconds: endSec,
          category: 'script_mismatch',
          categoryLabel: 'Script Mismatch (Deterministic)',
          severity: removedWords.length > 5 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Script Mismatch: "${expectedText.slice(0, 30)}${expectedText.length > 30 ? '...' : ''}"`,
          description: `Spoken dialogue differs from original reference script. Speaker said "${actualText}" instead of "${expectedText}".`,
          expectedContent: expectedText,
          actualContent: actualText,
          suggestedCorrection: `Re-record or ADR dialogue to match the approved script: "${expectedText}".`,
          source: 'deterministic_speech_alignment',
        });
      }

      scriptIndex += part.count;
      spokenIndex += nextPart.count;
      i++; // Skip the nextPart since we consumed it together
      continue;
    }

    // CASE 2: Missing Dialogue (Removed from script, but nothing substituted in spoken)
    if (part.removed) {
      const removedWords = scriptTokens.slice(scriptIndex, scriptIndex + part.count).map((t) => t.raw);
      const missingText = removedWords.join(' ');

      // Ignore trivial 1-word punctuation or filler in lenient mode
      if (strictness !== 'lenient' || removedWords.length > 2) {
        const nearestSpoken = spokenTokens[Math.min(spokenIndex, spokenTokens.length - 1)] || {};
        const startSec = Math.max(0, (nearestSpoken.startSeconds || 0) - 0.5);
        const endSec = startSec + Math.min(5, Math.max(1.5, removedWords.length * 0.35));

        issues.push({
          id: `det-diff-${issueCounter++}`,
          startTimestamp: formatTime(startSec),
          endTimestamp: formatTime(endSec),
          startSeconds: Math.round(startSec * 10) / 10,
          endSeconds: Math.round(endSec * 10) / 10,
          category: 'missing_dialogue',
          categoryLabel: 'Missing Dialogue (Deterministic)',
          severity: removedWords.length > 4 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Omitted Dialogue: "${missingText.slice(0, 30)}${missingText.length > 30 ? '...' : ''}"`,
          description: `The following scripted sentence or phrase was omitted in the video audio: "${missingText}".`,
          expectedContent: missingText,
          actualContent: '[Silence or dialogue skipped]',
          suggestedCorrection: `Ensure the voice artist records the missing passage: "${missingText}".`,
          source: 'deterministic_speech_alignment',
        });
      }

      scriptIndex += part.count;
      continue;
    }

    // CASE 3: Extra Dialogue / Unapproved Ad-Lib (Added to spoken, not present in script)
    if (part.added) {
      const addedWords = spokenTokens.slice(spokenIndex, spokenIndex + part.count).map((t) => t.raw);
      const extraText = addedWords.join(' ');

      // Filter trivial filler in lenient mode
      if (strictness !== 'lenient' || addedWords.length > 2) {
        const firstSpoken = spokenTokens[spokenIndex] || {};
        const lastSpoken = spokenTokens[spokenIndex + part.count - 1] || firstSpoken;
        const startSec = firstSpoken.startSeconds || 0;
        const endSec = lastSpoken.endSeconds || startSec + 1;

        issues.push({
          id: `det-diff-${issueCounter++}`,
          startTimestamp: formatTime(startSec),
          endTimestamp: formatTime(endSec),
          startSeconds: startSec,
          endSeconds: endSec,
          category: 'extra_dialogue',
          categoryLabel: 'Extra Dialogue / Ad-Lib (Deterministic)',
          severity: addedWords.length > 6 ? 'warning' : 'minor',
          confidence: 'confirmed',
          title: `Unscripted Dialogue: "${extraText.slice(0, 30)}${extraText.length > 30 ? '...' : ''}"`,
          description: `Spoken dialogue contains unapproved ad-lib or greeting not present in the original script: "${extraText}".`,
          expectedContent: '[Nothing scripted]',
          actualContent: extraText,
          suggestedCorrection: `Verify if ad-lib "${extraText}" is approved by creative director; cut in editing if strict compliance is required.`,
          source: 'deterministic_speech_alignment',
        });
      }

      spokenIndex += part.count;
      continue;
    }

    // Identical matching words
    scriptIndex += part.count;
    spokenIndex += part.count;
  }

  return issues;
}

module.exports = {
  alignScriptWithSpokenAudio,
  tokenize,
  normalizeWord,
};
