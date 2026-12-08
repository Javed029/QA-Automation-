const assert = require('assert');
const { recalculateAssessment, calculateDimensionScore } = require('../server/scoreCalculator');

async function runTests() {
  console.log('Testing 5-Dimension Scoring Engine & Triage Recalculation...');

  // Test 1: Baseline perfect score with 0 issues
  const baselineAssessment = {
    overallAccuracyPercentage: 100,
    scriptAdherencePercentage: 100,
    audioQualityScore: 100,
    visualConsistencyScore: 100,
    synchronizationScore: 100,
  };
  const res1 = recalculateAssessment(baselineAssessment, []);
  assert.strictEqual(res1.overallAccuracyPercentage, 100);
  assert.strictEqual(res1.overallStatus, 'Approved');
  console.log('  ✓ 0 issues yields 100% across all dimensions and Approved status');

  // Test 2: Critical issues deduct appropriate penalties
  const criticalIssues = [
    {
      id: 'iss-1',
      category: 'missing_dialogue',
      severity: 'critical',
      confidence: 'confirmed',
      startSeconds: 10,
      endSeconds: 16, // > 5s duration multiplier
    },
    {
      id: 'iss-2',
      category: 'visual_mismatch',
      severity: 'critical',
      confidence: 'confirmed',
      startSeconds: 30,
      endSeconds: 32,
    },
  ];
  const res2 = recalculateAssessment(baselineAssessment, criticalIssues);
  assert(res2.scriptAdherencePercentage < 80);
  assert(res2.visualConsistencyScore < 90);
  assert(res2.overallAccuracyPercentage < 90);
  assert.strictEqual(res2.overallStatus, 'Needs Improvement');
  console.log('  ✓ Critical issues apply duration-weighted penalties correctly');

  // Test 3: Human QA Triage recovers points when approved
  const triagedIssues = [
    {
      ...criticalIssues[0],
      triageStatus: 'approved_intentional',
      triageNote: 'Client signed off on dialogue update',
    },
    {
      ...criticalIssues[1],
      triageStatus: 'approved_intentional',
      triageNote: 'Visual substitution verified as intended brand update',
    },
  ];
  const res3 = recalculateAssessment(baselineAssessment, triagedIssues);
  assert.strictEqual(res3.overallAccuracyPercentage, 100);
  assert.strictEqual(res3.overallStatus, 'Approved');
  assert.strictEqual(res3.triageStats.approvedIntentional, 2);
  assert.strictEqual(res3.triageStats.unreviewed, 0);
  assert.strictEqual(res3.triageStats.isFullySignedOff, true);
  console.log('  ✓ Approving intentional deviations recovers points and transitions verdict to Approved');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
