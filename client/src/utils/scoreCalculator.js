/**
 * Phase 2.3: Dynamic Score & Compliance Recalculation Engine
 * Recalculates compliance scores, category counts, and verdict status
 * when human QA reviewers triage, approve intentional deviations, or dismiss false positives.
 */

export function recalculateAssessment(originalAssessment, issues = []) {
  if (!originalAssessment) return originalAssessment;

  const totalOriginal = issues.length || 1;
  const unreviewed = issues.filter((i) => !i.triageStatus || i.triageStatus === 'unreviewed');
  const dismissedOrApproved = issues.filter(
    (i) => i.triageStatus === 'approved_intentional' || i.triageStatus === 'dismissed'
  );
  const confirmedFixes = issues.filter((i) => i.triageStatus === 'confirmed');

  // Active defects are issues that are NOT approved/dismissed
  const activeIssues = issues.filter(
    (i) => i.triageStatus !== 'approved_intentional' && i.triageStatus !== 'dismissed'
  );

  const activeCritical = activeIssues.filter((i) => (i.severity || '').toLowerCase() === 'critical').length;
  const activeWarning = activeIssues.filter((i) => (i.severity || '').toLowerCase() === 'warning').length;
  const activeMinor = activeIssues.filter((i) => (i.severity || '').toLowerCase() === 'minor').length;

  // Compute penalty discounts based on resolved/approved issues
  const originalIssuesCount = originalAssessment.totalIssues || totalOriginal;
  const resolvedCount = dismissedOrApproved.length;
  const resolutionRatio = originalIssuesCount > 0 ? resolvedCount / originalIssuesCount : 0;

  // Base scores from original assessment
  const baseAccuracy = originalAssessment.overallAccuracyPercentage || 80;
  const baseAdherence = originalAssessment.scriptAdherencePercentage || 75;
  const baseAudio = originalAssessment.audioQualityScore || 80;
  const baseVisual = originalAssessment.visualConsistencyScore || 80;

  // Recover lost points as issues are approved or dismissed
  const recoveredAccuracy = Math.round((100 - baseAccuracy) * resolutionRatio);
  const newAccuracy = Math.min(100, baseAccuracy + recoveredAccuracy);

  const scriptIssues = issues.filter((i) =>
    ['script_mismatch', 'missing_dialogue', 'extra_dialogue'].includes(i.category)
  );
  const resolvedScriptIssues = scriptIssues.filter(
    (i) => i.triageStatus === 'approved_intentional' || i.triageStatus === 'dismissed'
  ).length;
  const scriptRecovery =
    scriptIssues.length > 0 ? Math.round(((100 - baseAdherence) * resolvedScriptIssues) / scriptIssues.length) : 0;
  const newAdherence = Math.min(100, baseAdherence + scriptRecovery);

  const audioIssues = issues.filter((i) => ['audio_issue', 'pronunciation_error', 'sync_issue'].includes(i.category));
  const resolvedAudio = audioIssues.filter(
    (i) => i.triageStatus === 'approved_intentional' || i.triageStatus === 'dismissed'
  ).length;
  const audioRecovery =
    audioIssues.length > 0 ? Math.round(((100 - baseAudio) * resolvedAudio) / audioIssues.length) : 0;
  const newAudioScore = Math.min(100, baseAudio + audioRecovery);

  const visualIssues = issues.filter((i) => ['visual_mismatch', 'missing_scene'].includes(i.category));
  const resolvedVisual = visualIssues.filter(
    (i) => i.triageStatus === 'approved_intentional' || i.triageStatus === 'dismissed'
  ).length;
  const visualRecovery =
    visualIssues.length > 0 ? Math.round(((100 - baseVisual) * resolvedVisual) / visualIssues.length) : 0;
  const newVisualScore = Math.min(100, baseVisual + visualRecovery);

  // Dynamic Verdict Determination
  let newVerdict = 'Rejected';
  let verdictReason = '';

  if (activeCritical === 0 && activeWarning === 0) {
    newVerdict = 'Approved';
    verdictReason =
      resolvedCount > 0
        ? `Video APPROVED: All critical and warning discrepancies have been resolved or approved by QA (${resolvedCount} triaged).`
        : 'Video APPROVED: Full script and audio/visual compliance achieved with zero critical defects.';
  } else if (activeCritical === 0 && activeWarning <= 2) {
    newVerdict = 'Needs Improvement';
    verdictReason = `NEEDS IMPROVEMENT: Zero critical defects remaining, but ${activeWarning} warning(s) require editorial review.`;
  } else {
    newVerdict = activeCritical > 2 ? 'Rejected' : 'Needs Improvement';
    verdictReason = `Requires Remediation: ${activeCritical} critical defect(s) and ${activeWarning} warning(s) pending editor fixes.`;
  }

  return {
    ...originalAssessment,
    overallAccuracyPercentage: newAccuracy,
    scriptAdherencePercentage: newAdherence,
    audioQualityScore: newAudioScore,
    visualConsistencyScore: newVisualScore,
    totalIssues: activeIssues.length,
    severityBreakdown: {
      critical: activeCritical,
      warning: activeWarning,
      minor: activeMinor,
    },
    overallStatus: newVerdict,
    statusReason: verdictReason,
    triageStats: {
      total: issues.length,
      unreviewed: unreviewed.length,
      confirmed: confirmedFixes.length,
      approvedIntentional: issues.filter((i) => i.triageStatus === 'approved_intentional').length,
      dismissed: issues.filter((i) => i.triageStatus === 'dismissed').length,
      isFullySignedOff: unreviewed.length === 0,
    },
  };
}
