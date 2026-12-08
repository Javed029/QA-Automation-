/**
 * Model Output Evaluator & Validation Framework
 *
 * Requirements:
 * - Validates responses from the user's future LLM against structured schemas.
 * - Checks for timestamp consistency, missing fields, and evidence grounding.
 * - Detects unsupported claims (e.g. LLM hallucinates an audio silence not detected by DSP).
 * - Tracks latency, precision, and validity.
 */

function validateLlmResponse(responseJson, deterministicEvidence = {}) {
  const validationErrors = [];
  const groundingWarnings = [];

  if (!responseJson || typeof responseJson !== 'object') {
    return {
      isValid: false,
      errors: ['Response is not a valid JSON object.'],
      warnings: [],
      score: 0,
    };
  }

  // 1. Structural Schema Check
  if (!responseJson.assessment) {
    validationErrors.push('Missing top-level "assessment" object.');
  } else {
    const ass = responseJson.assessment;
    if (typeof ass.overallAccuracyPercentage !== 'number') {
      validationErrors.push('"assessment.overallAccuracyPercentage" must be a number.');
    }
    if (typeof ass.overallStatus !== 'string') {
      validationErrors.push('"assessment.overallStatus" must be a string (Approved, Needs Improvement, Rejected).');
    }
  }

  if (!Array.isArray(responseJson.issues)) {
    validationErrors.push('Missing top-level "issues" array.');
  } else {
    // 2. Issues Validation
    responseJson.issues.forEach((iss, idx) => {
      const prefix = `Issue[${idx}] (${iss.id || 'unidentified'})`;

      if (!iss.category) validationErrors.push(`${prefix}: Missing "category".`);
      if (!iss.severity) validationErrors.push(`${prefix}: Missing "severity".`);
      if (typeof iss.startSeconds !== 'number' || isNaN(iss.startSeconds)) {
        validationErrors.push(`${prefix}: "startSeconds" must be a valid number.`);
      }
      if (typeof iss.endSeconds !== 'number' || isNaN(iss.endSeconds)) {
        validationErrors.push(`${prefix}: "endSeconds" must be a valid number.`);
      }
      if (iss.endSeconds < iss.startSeconds) {
        validationErrors.push(`${prefix}: "endSeconds" (${iss.endSeconds}) cannot precede "startSeconds" (${iss.startSeconds}).`);
      }

      // 3. Evidence Grounding Check
      // If the LLM flags an audio silence but DSP measured no silence in that range, flag a warning
      if (iss.category === 'audio_issue' && iss.title?.toLowerCase().includes('silence')) {
        const dspSilences = deterministicEvidence.dspSilences || [];
        const hasMatchingSilence = dspSilences.some(
          (s) => Math.abs(s.startSeconds - iss.startSeconds) <= 2.0 && Math.abs(s.endSeconds - iss.endSeconds) <= 2.0
        );
        if (!hasMatchingSilence && dspSilences.length > 0) {
          groundingWarnings.push(
            `${prefix}: Claimed silence at ${iss.startTimestamp} was not corroborated by DSP silencedetect measurements.`
          );
        }
      }
    });
  }

  const isValid = validationErrors.length === 0;
  const validityScore = Math.max(0, 100 - validationErrors.length * 20 - groundingWarnings.length * 5);

  return {
    isValid,
    validityScore,
    errors: validationErrors,
    warnings: groundingWarnings,
    issueCount: Array.isArray(responseJson.issues) ? responseJson.issues.length : 0,
    timestamp: new Date().toISOString(),
  };
}

module.exports = {
  validateLlmResponse,
};
