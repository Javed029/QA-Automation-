/**
 * Production-Ready Multi-Dimensional Quality Scoring Engine
 *
 * Evaluates 5 orthogonal dimensions:
 * 1. Script Adherence Score (0–100)
 * 2. Audio Quality Score (0–100)
 * 3. Video Quality Score (0–100)
 * 4. Synchronization Score (0–100)
 * 5. Overall Quality Score (0–100, weighted composite)
 *
 * Features:
 * - Deterministic, explainable deduction math.
 * - Severity and duration-based penalties.
 * - Confidence-weighted multipliers (confirmed: 1.0, potential: 0.6).
 * - Avoids double-counting defects.
 * - Preserves legitimate 0 values with nullish coalescing (??).
 * - Dynamic human-in-the-loop triage recalibration (distinguishing original vs adjusted scores).
 */

const DEFAULT_WEIGHTS = {
  script: 0.35,
  video: 0.25,
  audio: 0.25,
  sync: 0.15,
};

const SEVERITY_PENALTIES = {
  critical: 15,
  warning: 7,
  minor: 3,
};

const CONFIDENCE_MULTIPLIER = {
  confirmed: 1.0,
  potential: 0.6,
  uncertain: 0.3,
};

/**
 * Calculates raw dimensional score based on issues belonging to a category group
 */
function calculateDimensionScore(dimensionIssues = [], baseScore = 100) {
  let penalty = 0;

  for (const iss of dimensionIssues) {
    // If issue was approved by QA reviewer or dismissed as false positive, skip penalty
    if (iss.triageStatus === 'approved_intentional' || iss.triageStatus === 'dismissed') {
      continue;
    }

    const sev = (iss.severity ?? 'warning').toLowerCase();
    const basePenalty = SEVERITY_PENALTIES[sev] ?? 7;

    const conf = (iss.confidence ?? 'confirmed').toLowerCase();
    const confMultiplier = CONFIDENCE_MULTIPLIER[conf] ?? 1.0;

    // Duration weighting: defects lasting > 3s incur up to 1.5x penalty
    const duration = Math.max(0.5, (iss.endSeconds ?? 1) - (iss.startSeconds ?? 0));
    const durationMultiplier = duration > 5.0 ? 1.5 : duration > 2.5 ? 1.2 : 1.0;

    penalty += basePenalty * confMultiplier * durationMultiplier;
  }

  return Math.max(0, Math.min(100, Math.round(baseScore - penalty)));
}

/**
 * Recalculates assessment with full 5-dimension scoring and triage adjustments
 */
function recalculateAssessment(originalAssessment = {}, issues = [], customWeights = DEFAULT_WEIGHTS) {
  const allIssues = Array.isArray(issues) ? issues : [];
  const weights = { ...DEFAULT_WEIGHTS, ...customWeights };

  // Group issues by QA domain
  const scriptIssues = allIssues.filter((i) =>
    ['script_mismatch', 'missing_dialogue', 'extra_dialogue'].includes(i.category)
  );
  const audioIssues = allIssues.filter((i) =>
    ['audio_issue', 'pronunciation_error'].includes(i.category)
  );
  const videoIssues = allIssues.filter((i) =>
    ['visual_mismatch', 'missing_scene'].includes(i.category)
  );
  const syncIssues = allIssues.filter((i) =>
    ['sync_issue'].includes(i.category)
  );

  // Active defects (not approved or dismissed)
  const activeIssues = allIssues.filter(
    (i) => i.triageStatus !== 'approved_intentional' && i.triageStatus !== 'dismissed'
  );
  const activeCritical = activeIssues.filter((i) => (i.severity ?? '').toLowerCase() === 'critical').length;
  const activeWarning = activeIssues.filter((i) => (i.severity ?? '').toLowerCase() === 'warning').length;
  const activeMinor = activeIssues.filter((i) => (i.severity ?? '').toLowerCase() === 'minor').length;

  const unreviewedCount = allIssues.filter((i) => !i.triageStatus || i.triageStatus === 'unreviewed').length;
  const approvedCount = allIssues.filter((i) => i.triageStatus === 'approved_intentional').length;
  const dismissedCount = allIssues.filter((i) => i.triageStatus === 'dismissed').length;
  const confirmedFixCount = allIssues.filter((i) => i.triageStatus === 'confirmed').length;

  // Calculate dimensional scores
  const scriptScore = calculateDimensionScore(scriptIssues, originalAssessment.scriptAdherencePercentage ?? 100);
  const audioScore = calculateDimensionScore(audioIssues, originalAssessment.audioQualityScore ?? 100);
  const videoScore = calculateDimensionScore(videoIssues, originalAssessment.visualConsistencyScore ?? 100);
  const syncScore = calculateDimensionScore(syncIssues, originalAssessment.synchronizationScore ?? 100);

  // Overall Composite Score (0–100)
  const overallScore = Math.round(
    scriptScore * weights.script +
    videoScore * weights.video +
    audioScore * weights.audio +
    syncScore * weights.sync
  );

  // Rating qualitative labels
  const getRating = (score) => {
    if (score >= 90) return 'Excellent';
    if (score >= 75) return 'Good';
    if (score >= 60) return 'Fair';
    return 'Poor';
  };

  // Executive Verdict Determination
  let verdict = 'Rejected';
  let verdictReason = '';

  if (activeCritical === 0 && activeWarning === 0) {
    verdict = 'Approved';
    verdictReason =
      approvedCount > 0 || dismissedCount > 0
        ? `Video APPROVED: All discrepancies resolved or approved (${approvedCount} approved ad-libs, ${dismissedCount} dismissed).`
        : 'Video APPROVED: Full script and audio/visual compliance achieved with zero critical defects.';
  } else if (activeCritical === 0 && activeWarning <= 2) {
    verdict = 'Needs Improvement';
    verdictReason = `NEEDS IMPROVEMENT: Zero critical defects remaining, but ${activeWarning} warning(s) require editorial review.`;
  } else {
    verdict = activeCritical > 2 ? 'Rejected' : 'Needs Improvement';
    verdictReason = `Requires Remediation: ${activeCritical} critical defect(s) and ${activeWarning} warning(s) pending editor fixes.`;
  }

  return {
    ...originalAssessment,
    overallAccuracyPercentage: overallScore,
    scriptAdherencePercentage: scriptScore,
    audioQualityScore: audioScore,
    audioQualityRating: getRating(audioScore),
    visualConsistencyScore: videoScore,
    visualConsistencyRating: getRating(videoScore),
    synchronizationScore: syncScore,
    synchronizationRating: getRating(syncScore),
    totalIssues: activeIssues.length,
    originalTotalIssues: allIssues.length,
    severityBreakdown: {
      critical: activeCritical,
      warning: activeWarning,
      minor: activeMinor,
    },
    overallStatus: verdict,
    statusReason: verdictReason,
    scoringBreakdown: {
      weights,
      dimensions: {
        scriptAdherence: { score: scriptScore, weight: weights.script, issueCount: scriptIssues.length },
        audioQuality: { score: audioScore, weight: weights.audio, issueCount: audioIssues.length },
        visualConsistency: { score: videoScore, weight: weights.video, issueCount: videoIssues.length },
        synchronization: { score: syncScore, weight: weights.sync, issueCount: syncIssues.length },
      },
    },
    triageStats: {
      total: allIssues.length,
      unreviewed: unreviewedCount,
      confirmed: confirmedFixCount,
      approvedIntentional: approvedCount,
      dismissed: dismissedCount,
      isFullySignedOff: unreviewedCount === 0,
      completionPercentage: allIssues.length > 0 ? Math.round(((allIssues.length - unreviewedCount) / allIssues.length) * 100) : 100,
    },
  };
}

module.exports = {
  recalculateAssessment,
  calculateDimensionScore,
  DEFAULT_WEIGHTS,
  SEVERITY_PENALTIES,
};
