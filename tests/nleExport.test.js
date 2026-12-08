const assert = require('assert');
const {
  secondsToTimecode,
  generatePremiereCsv,
  generateResolveEdl,
  generateFinalCutProXml,
  validatePremiereCsv,
  validateResolveEdl,
  validateFinalCutProXml,
} = require('../server/nleValidator');

async function runTests() {
  console.log('Testing Professional NLE Exporters & Syntax Validators...');

  // Test 1: SMPTE timecode math
  assert.strictEqual(secondsToTimecode(0, 30), '00:00:00:00');
  assert.strictEqual(secondsToTimecode(15.5, 30), '00:00:15:15');
  assert.strictEqual(secondsToTimecode(65.0, 30), '00:01:05:00');
  assert.strictEqual(secondsToTimecode(3661.0, 30), '01:01:01:00');
  console.log('  ✓ secondsToTimecode computes exact SMPTE frames (HH:MM:SS:FF)');

  const mockIssues = [
    {
      id: 'iss-1',
      startTimestamp: '00:15',
      endTimestamp: '00:19',
      startSeconds: 15.0,
      endSeconds: 19.0,
      category: 'missing_dialogue',
      categoryLabel: 'Missing Dialogue',
      severity: 'critical',
      title: 'Missing Platform Welcome',
      expectedContent: 'Welcome to our platform',
      actualContent: '[OMITTED]',
      suggestedCorrection: 'Record audio pickup',
    },
    {
      id: 'iss-2',
      startTimestamp: '00:32',
      endTimestamp: '00:37',
      startSeconds: 32.0,
      endSeconds: 37.0,
      category: 'script_mismatch',
      categoryLabel: 'Script Mismatch',
      severity: 'warning',
      title: 'Inaccurate Phrasing',
      expectedContent: 'worldwide',
      actualContent: 'everywhere',
      suggestedCorrection: 'Replace with approved legal wording',
    },
  ];

  // Test 2: Adobe Premiere Pro CSV Validation
  const premiereCsv = generatePremiereCsv(mockIssues, 30);
  const csvValidation = validatePremiereCsv(premiereCsv);
  assert.strictEqual(csvValidation.valid, true);
  assert.strictEqual(csvValidation.rowCount, 2);
  console.log('  ✓ Premiere Pro CSV passes structural and SMPTE timecode validation');

  // Test 3: DaVinci Resolve CMX 3600 EDL Validation
  const resolveEdl = generateResolveEdl(mockIssues, 'PromoVideo', 30);
  const edlValidation = validateResolveEdl(resolveEdl);
  assert.strictEqual(edlValidation.valid, true);
  assert.strictEqual(edlValidation.hasEventLines, true);
  assert(resolveEdl.includes('* MARKER COLOR: Red'));
  assert(resolveEdl.includes('* MARKER COLOR: Yellow'));
  console.log('  ✓ DaVinci Resolve EDL passes CMX 3600 event syntax & color mapping');

  // Test 4: Apple Final Cut Pro FCPXML Validation
  const fcpxml = generateFinalCutProXml(mockIssues, 'PromoVideo', 30);
  const xmlValidation = validateFinalCutProXml(fcpxml);
  assert.strictEqual(xmlValidation.valid, true);
  assert(fcpxml.includes('<fcpxml version="1.9">'));
  assert(fcpxml.includes('<marker start="15s"'));
  console.log('  ✓ Final Cut Pro FCPXML v1.9 passes XML structure & marker schema');

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
