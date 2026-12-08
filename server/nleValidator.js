/**
 * NLE Marker Exporter & Format Validator
 * Validates and generates Adobe Premiere CSV, DaVinci Resolve EDL, and Final Cut Pro XML
 */

function secondsToTimecode(totalSeconds, fps = 30) {
  if (isNaN(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const frames = Math.floor((totalSeconds % 1) * fps);

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

function getMarkerColor(severity) {
  const sev = (severity || '').toLowerCase();
  if (sev === 'critical') return 'Red';
  if (sev === 'warning') return 'Yellow';
  return 'Cyan';
}

function generatePremiereCsv(issues = [], fps = 30) {
  const headers = ['Marker Name', 'Description', 'In', 'Out', 'Duration', 'Marker Type', 'Comment'];
  const rows = issues.map((iss) => {
    const inTc = secondsToTimecode(iss.startSeconds || 0, fps);
    const outTc = secondsToTimecode(iss.endSeconds || (iss.startSeconds || 0) + 1, fps);
    const durTc = secondsToTimecode(Math.max(0.1, (iss.endSeconds || 0) - (iss.startSeconds || 0)), fps);
    const name = `[${(iss.severity || 'NOTE').toUpperCase()}] ${iss.title || iss.categoryLabel || 'QA Issue'}`;
    const desc = `Category: ${iss.categoryLabel || iss.category} | Expected: ${iss.expectedContent || 'N/A'}`;
    const comment = iss.suggestedCorrection || iss.description || '';

    return [
      `"${name.replace(/"/g, '""')}"`,
      `"${desc.replace(/"/g, '""')}"`,
      `"${inTc}"`,
      `"${outTc}"`,
      `"${durTc}"`,
      '"Comment"',
      `"${comment.replace(/"/g, '""')}"`,
    ];
  });

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

function generateResolveEdl(issues = [], videoTitle = 'AutoQA_Video', fps = 30) {
  const sanitizedTitle = (videoTitle || 'AutoQA').replace(/[^a-zA-Z0-9_-]/g, '_');
  const lines = [
    `TITLE: ${sanitizedTitle.toUpperCase()}_MARKERS`,
    'FCM: NON-DROP FRAME',
    '',
  ];

  issues.forEach((iss, index) => {
    const eventNum = String(index + 1).padStart(3, '0');
    const inTc = secondsToTimecode(iss.startSeconds || 0, fps);
    const outTc = secondsToTimecode(iss.endSeconds || (iss.startSeconds || 0) + 1, fps);
    const color = getMarkerColor(iss.severity);
    const title = (iss.title || iss.categoryLabel || 'QA Issue').replace(/[\r\n]/g, ' ');
    const note = (iss.description || iss.suggestedCorrection || '').replace(/[\r\n]/g, ' ');

    lines.push(`${eventNum}  AX       V     C        ${inTc} ${outTc} ${inTc} ${outTc}`);
    lines.push(`* FROM CLIP NAME: ${videoTitle}`);
    lines.push(`* MARKER NAME: ${title}`);
    lines.push(`* MARKER COLOR: ${color}`);
    lines.push(`* COMMENT: [${(iss.severity || 'NOTE').toUpperCase()}] ${note}`);
    lines.push('');
  });

  return lines.join('\r\n');
}

function generateFinalCutProXml(issues = [], videoTitle = 'AutoQA_Video', fps = 30) {
  const escapeXml = (str) =>
    (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const markerElements = issues.map((iss) => {
    const startSec = Math.round((iss.startSeconds || 0) * 100) / 100;
    const durSec = Math.max(0.5, Math.round(((iss.endSeconds || startSec + 1) - startSec) * 100) / 100);
    const title = escapeXml(`[${(iss.severity || 'NOTE').toUpperCase()}] ${iss.title || 'QA Issue'}`);
    const note = escapeXml(`Category: ${iss.categoryLabel || iss.category} | ${iss.description || ''}`);

    return `              <marker start="${startSec}s" duration="${durSec}s" value="${title}" note="${note}" />`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="1/${fps}s" width="1920" height="1080" />
  </resources>
  <library>
    <event name="AutoQA Verification Markers">
      <project name="${escapeXml(videoTitle)} QA Audit">
        <sequence format="r1" duration="300s">
          <spine>
            <gap name="QA Marker Track" offset="0s" duration="300s" start="0s">
${markerElements.join('\n')}
            </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>`;
}

/**
 * Format Validators
 */
function validatePremiereCsv(csvContent) {
  if (!csvContent || typeof csvContent !== 'string') return { valid: false, error: 'Empty content' };
  const lines = csvContent.trim().split(/\r?\n/);
  if (lines.length < 1) return { valid: false, error: 'CSV has no lines' };

  const header = lines[0];
  const requiredCols = ['Marker Name', 'Description', 'In', 'Out', 'Duration', 'Marker Type', 'Comment'];
  for (const col of requiredCols) {
    if (!header.includes(col)) {
      return { valid: false, error: `Missing required column in CSV header: ${col}` };
    }
  }

  // Check timecode format in subsequent lines (HH:MM:SS:FF)
  const tcRegex = /\d{2}:\d{2}:\d{2}:\d{2}/;
  for (let i = 1; i < lines.length; i++) {
    if (!tcRegex.test(lines[i])) {
      return { valid: false, error: `Line ${i + 1} does not contain valid SMPTE timecode (HH:MM:SS:FF)` };
    }
  }

  return { valid: true, rowCount: lines.length - 1 };
}

function validateResolveEdl(edlContent) {
  if (!edlContent || typeof edlContent !== 'string') return { valid: false, error: 'Empty content' };
  const lines = edlContent.trim().split(/\r?\n/);
  if (lines.length < 2) return { valid: false, error: 'EDL too short' };

  if (!lines[0].startsWith('TITLE:')) {
    return { valid: false, error: 'EDL missing TITLE header' };
  }
  if (!lines.some((l) => l.startsWith('FCM:'))) {
    return { valid: false, error: 'EDL missing FCM header' };
  }

  // Check CMX event line pattern: 001  AX       V     C        00:00:00:00 00:00:05:00 ...
  const eventRegex = /^\d{3}\s+AX\s+V\s+C\s+\d{2}:\d{2}:\d{2}:\d{2}\s+\d{2}:\d{2}:\d{2}:\d{2}/;
  const hasEvent = lines.some((l) => eventRegex.test(l));

  return { valid: true, hasEventLines: hasEvent };
}

function validateFinalCutProXml(xmlContent) {
  if (!xmlContent || typeof xmlContent !== 'string') return { valid: false, error: 'Empty content' };

  if (!xmlContent.includes('<?xml version="1.0"') && !xmlContent.includes('<fcpxml')) {
    return { valid: false, error: 'Missing XML declaration or fcpxml tag' };
  }
  if (!xmlContent.includes('</fcpxml>')) {
    return { valid: false, error: 'Unclosed fcpxml root tag' };
  }
  if (!xmlContent.includes('<resources>')) {
    return { valid: false, error: 'Missing resources element' };
  }

  return { valid: true };
}

module.exports = {
  secondsToTimecode,
  getMarkerColor,
  generatePremiereCsv,
  generateResolveEdl,
  generateFinalCutProXml,
  validatePremiereCsv,
  validateResolveEdl,
  validateFinalCutProXml,
};
