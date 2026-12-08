const Diff = require('diff');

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
 * Clean & normalize a word for phonetic, multilingual and token comparison
 * Supports English, Hindi/Devanagari, Hinglish, and punctuation stripping
 */
function normalizeWord(word) {
  if (!word || typeof word !== 'string') return '';
  return word
    .toLowerCase()
    // Retain word characters, single quotes, and Devanagari Unicode range (\u0900-\u097F)
    .replace(/[^\w\s'\u0900-\u097F]/g, '')
    .trim();
}

/**
 * Tokenizes text into an array of words with original and normalized forms
 */
function tokenize(text) {
  if (!text) return [];
  const rawWords = text.match(/\S+/g) || [];
  return rawWords.map((raw, idx) => ({
    raw,
    normalized: normalizeWord(raw),
    index: idx,
  }));
}

/**
 * English contractions and common colloquial equivalents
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
 * Hinglish / Hindi colloquial transliteration mappings
 */
const HINGLISH_EQUIVALENTS = {
  namaste: 'namaskar',
  namaskar: 'namaste',
  shukriya: 'dhanyawad',
  dhanyawad: 'shukriya',
  acha: 'theek',
  theek: 'acha',
  karo: 'kijiye',
  kijiye: 'karo',
  aap: 'tum',
  tum: 'aap',
  dosto: 'friends',
  friends: 'dosto',
  aur: 'and',
  and: 'aur',
};

/**
 * Computes Levenshtein distance between two strings
 */
function levenshteinDistance(s1, s2) {
  const m = s1.length;
  const n = s2.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  return dp[m][n];
}

/**
 * Calculates string similarity ratio between 0.0 and 1.0
 */
function stringSimilarity(s1, s2) {
  if (s1 === s2) return 1.0;
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - levenshteinDistance(s1, s2) / maxLen;
}

/**
 * Checks if two words or small phrases are acceptable equivalent variations
 */
function isHarmlessVariation(w1, w2) {
  const n1 = normalizeWord(w1);
  const n2 = normalizeWord(w2);
  if (n1 === n2) return true;
  if (CONTRACTIONS[n1] === n2 || CONTRACTIONS[n2] === n1) return true;
  if (HINGLISH_EQUIVALENTS[n1] === n2 || HINGLISH_EQUIVALENTS[n2] === n1) return true;

  // Fuzzy match for minor pronunciation or transcription typos (>= 85% similarity)
  if (n1.length > 4 && n2.length > 4 && stringSimilarity(n1, n2) >= 0.85) {
    return true;
  }

  return false;
}

/**
 * Deterministic Forced Alignment between Reference Script and Spoken Dialogue Segments.
 *
 * @param {string} scriptText - The original reference script.
 * @param {Array<{ text: string, startSeconds: number, endSeconds: number, words?: Array<{word: string, start: number, end: number}> }>} spokenSegments - Spoken dialogue with timestamps.
 * @param {'strict'|'balanced'|'lenient'} strictness - Strictness mode.
 * @returns {Array<object>} List of deterministic speech discrepancies with explicit timestamp provenance.
 */
function alignScriptWithSpokenAudio(scriptText, spokenSegments = [], strictness = 'balanced') {
  if (!scriptText || !spokenSegments || spokenSegments.length === 0) {
    return [];
  }

  // Flatten spoken words with explicit timestamp provenance
  const spokenTokens = [];
  spokenSegments.forEach((segment) => {
    const hasExactWords = Array.isArray(segment.words) && segment.words.length > 0;

    if (hasExactWords) {
      segment.words.forEach((w) => {
        spokenTokens.push({
          raw: w.word,
          normalized: normalizeWord(w.word),
          startSeconds: w.start !== undefined ? w.start : segment.startSeconds,
          endSeconds: w.end !== undefined ? w.end : segment.endSeconds,
          timestampProvenance: 'verified_forced_alignment',
        });
      });
    } else {
      // Interpolate timestamps across words in segment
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
          timestampProvenance: 'estimated',
        });
      });
    }
  });

  const scriptTokens = tokenize(scriptText);
  const scriptNormList = scriptTokens.map((t) => t.normalized);
  const spokenNormList = spokenTokens.map((t) => t.normalized);

  // Myers diff
  const diffs = Diff.diffArrays(scriptNormList, spokenNormList);

  const issues = [];
  let scriptIndex = 0;
  let spokenIndex = 0;
  let issueCounter = 1;

  for (let i = 0; i < diffs.length; i++) {
    const part = diffs[i];
    const nextPart = diffs[i + 1];

    // CASE 1: Substitution / Script Mismatch
    if (part.removed && nextPart && nextPart.added) {
      const removedWords = scriptTokens.slice(scriptIndex, scriptIndex + part.count).map((t) => t.raw);
      const addedWords = spokenTokens.slice(spokenIndex, spokenIndex + nextPart.count).map((t) => t.raw);

      const expectedText = removedWords.join(' ');
      const actualText = addedWords.join(' ');

      const isHarmless =
        strictness !== 'strict' &&
        (isHarmlessVariation(expectedText, actualText) || (strictness === 'lenient' && part.count <= 2));

      if (!isHarmless) {
        const affectedTokens = spokenTokens.slice(spokenIndex, spokenIndex + nextPart.count);
        const startSec = affectedTokens[0]?.startSeconds ?? 0;
        const endSec = affectedTokens[affectedTokens.length - 1]?.endSeconds ?? startSec + 1;
        const provenance = affectedTokens[0]?.timestampProvenance ?? 'estimated';

        issues.push({
          id: `ISS-ALIGN-${String(issueCounter++).padStart(3, '0')}`,
          startTimestamp: formatTime(startSec),
          endTimestamp: formatTime(endSec),
          startSeconds: startSec,
          endSeconds: endSec,
          timestampProvenance: provenance,
          category: 'script_mismatch',
          categoryLabel: 'Script Mismatch',
          differenceType: 'incorrect_word',
          severity: part.count > 3 ? 'critical' : 'warning',
          confidence: 'confirmed',
          title: `Script Mismatch: "${expectedText}" replaced with "${actualText}"`,
          description: `The spoken narration replaced the script wording with different text at ${formatTime(startSec)}.`,
          expectedContent: expectedText,
          actualContent: actualText,
          suggestedCorrection: `Replace spoken dialogue with approved script wording: "${expectedText}".`,
          source: 'deterministic_speech_alignment',
          evidence: {
            scriptTokens: removedWords,
            spokenTokens: addedWords,
            similarityRatio: Math.round(stringSimilarity(expectedText, actualText) * 100) / 100,
          },
        });
      }

      scriptIndex += part.count;
      spokenIndex += nextPart.count;
      i++; // skip nextPart
      continue;
    }

    // CASE 2: Missing Dialogue (Words present in script, omitted in spoken)
    if (part.removed) {
      const omittedWords = scriptTokens.slice(scriptIndex, scriptIndex + part.count).map((t) => t.raw);
      const expectedText = omittedWords.join(' ');

      // Context timestamp near spoken index
      const contextToken = spokenTokens[spokenIndex] || spokenTokens[spokenIndex - 1] || { startSeconds: 0, endSeconds: 1, timestampProvenance: 'estimated' };
      const startSec = contextToken.startSeconds;
      const endSec = contextToken.endSeconds;

      issues.push({
        id: `ISS-ALIGN-${String(issueCounter++).padStart(3, '0')}`,
        startTimestamp: formatTime(startSec),
        endTimestamp: formatTime(endSec),
        startSeconds: startSec,
        endSeconds: endSec,
        timestampProvenance: contextToken.timestampProvenance,
        category: 'missing_dialogue',
        categoryLabel: 'Missing Dialogue',
        differenceType: part.count >= 5 ? 'missing_dialogue' : 'missing_word',
        severity: part.count >= 3 ? 'critical' : 'warning',
        confidence: 'confirmed',
        title: `Omitted Script Dialogue: "${expectedText}"`,
        description: `The speaker omitted ${part.count} approved script word(s) near ${formatTime(startSec)}.`,
        expectedContent: expectedText,
        actualContent: '[OMITTED — dialogue not spoken]',
        suggestedCorrection: `Record audio pickup for missing line: "${expectedText}".`,
        source: 'deterministic_speech_alignment',
        evidence: {
          omittedWordCount: part.count,
          omittedText: expectedText,
        },
      });

      scriptIndex += part.count;
      continue;
    }

    // CASE 3: Extra Dialogue / Unscripted Ad-Lib
    if (part.added) {
      const extraWords = spokenTokens.slice(spokenIndex, spokenIndex + part.count).map((t) => t.raw);
      const actualText = extraWords.join(' ');

      const isHarmless = strictness === 'lenient' && part.count <= 2;
      if (!isHarmless) {
        const affectedTokens = spokenTokens.slice(spokenIndex, spokenIndex + part.count);
        const startSec = affectedTokens[0]?.startSeconds ?? 0;
        const endSec = affectedTokens[affectedTokens.length - 1]?.endSeconds ?? startSec + 1;
        const provenance = affectedTokens[0]?.timestampProvenance ?? 'estimated';

        issues.push({
          id: `ISS-ALIGN-${String(issueCounter++).padStart(3, '0')}`,
          startTimestamp: formatTime(startSec),
          endTimestamp: formatTime(endSec),
          startSeconds: startSec,
          endSeconds: endSec,
          timestampProvenance: provenance,
          category: 'extra_dialogue',
          categoryLabel: 'Extra Dialogue / Ad-Lib',
          differenceType: 'extra_word',
          severity: part.count >= 5 ? 'warning' : 'minor',
          confidence: 'confirmed',
          title: `Unapproved Ad-Lib: "${actualText}"`,
          description: `The speaker spoke ${part.count} unscripted word(s) not present in the reference script.`,
          expectedContent: '[No dialogue scripted for this moment]',
          actualContent: actualText,
          suggestedCorrection: `Review ad-lib for editorial approval or trim in NLE timeline.`,
          source: 'deterministic_speech_alignment',
          evidence: {
            extraWordCount: part.count,
            spokenText: actualText,
          },
        });
      }

      spokenIndex += part.count;
      continue;
    }

    // Matching words
    scriptIndex += part.count;
    spokenIndex += part.count;
  }

  return issues;
}

module.exports = {
  alignScriptWithSpokenAudio,
  normalizeWord,
  tokenize,
  stringSimilarity,
  formatTime,
};
