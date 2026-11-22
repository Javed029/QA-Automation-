/**
 * Professional NLE (Non-Linear Editor) Timeline Marker Exporters
 * Supports:
 * 1. Adobe Premiere Pro Marker CSV (Tab/Comma delimited)
 * 2. DaVinci Resolve CMX 3600 EDL Markers with Color Mapping
 * 3. Apple Final Cut Pro FCPXML (v1.9)
 */

/**
 * Converts seconds into SMPTE timecode string (HH:MM:SS:FF)
 */
export function secondsToTimecode(totalSeconds, fps = 30) {
  if (isNaN(totalSeconds) || totalSeconds < 0) totalSeconds = 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const frames = Math.floor((totalSeconds % 1) * fps);

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

/**
 * Maps severity level to standard NLE marker colors
 */
function getMarkerColor(severity) {
  const sev = (severity || '').toLowerCase();
  if (sev === 'critical') return 'Red';
  if (sev === 'warning') return 'Yellow';
  return 'Cyan'; // Minor
}

/**
 * Helper to trigger browser file download
 */
function downloadFile(content, fileName, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export Adobe Premiere Pro Marker CSV
 * Standard Premiere Pro CSV columns:
 * Marker Name, Description, In, Out, Duration, Marker Type, Comment
 */
export function exportPremiereMarkers(issues = [], videoTitle = 'AutoQA_Video', fps = 30) {
  const headers = ['Marker Name', 'Description', 'In', 'Out', 'Duration', 'Marker Type', 'Comment'];

  const rows = issues.map((iss) => {
    const inTimecode = secondsToTimecode(iss.startSeconds || 0, fps);
    const outTimecode = secondsToTimecode(iss.endSeconds || (iss.startSeconds || 0) + 1, fps);
    const durationSeconds = Math.max(0.1, (iss.endSeconds || 0) - (iss.startSeconds || 0));
    const durationTimecode = secondsToTimecode(durationSeconds, fps);

    const markerName = `[${(iss.severity || 'NOTE').toUpperCase()}] ${iss.title || iss.categoryLabel || 'QA Issue'}`;
    const description = `Category: ${iss.categoryLabel || iss.category} | Expected: ${iss.expectedContent || 'N/A'} | Actual: ${iss.actualContent || 'N/A'}`;
    const comment = iss.suggestedCorrection || iss.description || '';

    return [
      `"${markerName.replace(/"/g, '""')}"`,
      `"${description.replace(/"/g, '""')}"`,
      `"${inTimecode}"`,
      `"${outTimecode}"`,
      `"${durationTimecode}"`,
      '"Comment"',
      `"${comment.replace(/"/g, '""')}"`,
    ];
  });

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  const sanitizedTitle = (videoTitle || 'AutoQA').replace(/[^a-zA-Z0-9_-]/g, '_');
  downloadFile(csvContent, `${sanitizedTitle}_Premiere_Markers.csv`, 'text/csv;charset=utf-8;');
}

/**
 * Export DaVinci Resolve CMX 3600 EDL with Marker annotations
 * DaVinci Resolve reads timeline markers from EDL comments:
 * * MARKER NAME: ...
 * * MARKER COLOR: Red | Yellow | Cyan | Green | Blue
 * * COMMENT: ...
 */
export function exportResolveEdl(issues = [], videoTitle = 'AutoQA_Video', fps = 30) {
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

  const edlContent = lines.join('\r\n');
  downloadFile(edlContent, `${sanitizedTitle}_DaVinci_Resolve.edl`, 'text/plain;charset=utf-8;');
}

/**
 * Export Final Cut Pro XML (FCPXML v1.9)
 * Generates an event with marker cue points directly onto a sequence gap
 */
export function exportFinalCutProXml(issues = [], videoTitle = 'AutoQA_Video', fps = 30) {
  const sanitizedTitle = (videoTitle || 'AutoQA').replace(/[^a-zA-Z0-9_-]/g, '_');
  const maxEndSeconds = issues.reduce((max, i) => Math.max(max, i.endSeconds || 0), 120);
  const totalDurationSec = Math.ceil(maxEndSeconds + 10);

  // XML escape helper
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
    const sev = (iss.severity || 'NOTE').toUpperCase();
    const title = escapeXml(`[${sev}] ${iss.title || iss.categoryLabel || 'QA Issue'}`);
    const note = escapeXml(
      `Category: ${iss.categoryLabel || iss.category}\nExpected: ${iss.expectedContent || 'N/A'}\nActual: ${iss.actualContent || 'N/A'}\nCorrection: ${iss.suggestedCorrection || 'N/A'}`
    );

    return `              <marker start="${startSec}s" duration="${durSec}s" value="${title}" note="${note}" />`;
  });

  const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="1/${fps}s" width="1920" height="1080" />
  </resources>
  <library>
    <event name="AutoQA Verification Audit">
      <project name="${escapeXml(sanitizedTitle)}_QA_Markers">
        <sequence format="r1" duration="${totalDurationSec}s">
          <spine>
            <gap name="Master Sequence" offset="0s" duration="${totalDurationSec}s" start="0s">
${markerElements.join('\n')}
            </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>`;

  downloadFile(xmlContent, `${sanitizedTitle}_FinalCutPro.fcpxml`, 'application/xml;charset=utf-8;');
}
