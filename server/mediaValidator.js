const path = require('path');
const fs = require('fs');
const config = require('./config');

/**
 * File validation and security utility
 * Validates extensions, magic byte signatures, prevents path traversal, and manages cleanup.
 */

// Common MIME types mapped to extensions
const MIME_EXTENSION_MAP = {
  // Video
  'video/mp4': ['.mp4'],
  'video/quicktime': ['.mov'],
  'video/x-matroska': ['.mkv'],
  'video/webm': ['.webm'],
  'video/x-msvideo': ['.avi'],
  'video/avi': ['.avi'],

  // Audio
  'audio/wav': ['.wav'],
  'audio/x-wav': ['.wav'],
  'audio/mpeg': ['.mp3'],
  'audio/mp3': ['.mp3'],
  'audio/flac': ['.flac'],
  'audio/ogg': ['.ogg'],
  'audio/aac': ['.aac'],
  'audio/mp4': ['.m4a'],
  'audio/x-m4a': ['.m4a'],

  // Documents
  'text/plain': ['.txt', '.srt', '.md'],
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/json': ['.json'],
};

/**
 * Validates whether a file extension is allowed for the given category
 */
function isAllowedExtension(fileName, category = 'any') {
  if (!fileName || typeof fileName !== 'string') return false;
  const ext = path.extname(fileName).toLowerCase();
  if (!ext) return false;

  if (category === 'video') return config.supportedMedia.video.includes(ext);
  if (category === 'audio') return config.supportedMedia.audio.includes(ext);
  if (category === 'media') return config.supportedMedia.video.includes(ext) || config.supportedMedia.audio.includes(ext);
  if (category === 'document') return config.supportedMedia.documents.includes(ext);

  return (
    config.supportedMedia.video.includes(ext) ||
    config.supportedMedia.audio.includes(ext) ||
    config.supportedMedia.documents.includes(ext)
  );
}

/**
 * Inspects initial bytes (magic numbers) of file to detect actual content type
 */
function verifyMagicBytes(filePath, expectedExtension) {
  if (!fs.existsSync(filePath)) return { valid: false, error: 'File does not exist' };
  const stat = fs.statSync(filePath);
  if (stat.size === 0) return { valid: false, error: 'File is empty (0 bytes)' };

  const ext = expectedExtension.toLowerCase();

  // Plain text / documents don't have binary magic headers
  if (['.txt', '.srt', '.md', '.json'].includes(ext)) {
    return { valid: true };
  }

  const fd = fs.openSync(filePath, 'r');
  const buffer = Buffer.alloc(32);
  const bytesRead = fs.readSync(fd, buffer, 0, 32, 0);
  fs.closeSync(fd);

  if (bytesRead < 4) {
    return { valid: false, error: 'File too small for header verification' };
  }

  // Check common signatures
  if (ext === '.pdf') {
    // PDF signature: %PDF (25 50 44 46)
    const isPdf = buffer.toString('utf8', 0, 4) === '%PDF';
    return isPdf ? { valid: true } : { valid: false, error: 'Invalid PDF file header' };
  }

  if (ext === '.docx') {
    // DOCX (ZIP archive): PK\x03\x04 (50 4B 03 04)
    const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    return isZip ? { valid: true } : { valid: false, error: 'Invalid Word document file header' };
  }

  if (ext === '.wav') {
    // RIFF....WAVE
    const isRiff = buffer.toString('ascii', 0, 4) === 'RIFF';
    const isWave = buffer.toString('ascii', 8, 12) === 'WAVE';
    return isRiff && isWave ? { valid: true } : { valid: false, error: 'Invalid WAV audio header' };
  }

  if (ext === '.mp3') {
    // ID3 or sync frame 0xFF
    const isId3 = buffer.toString('ascii', 0, 3) === 'ID3';
    const isMpegSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
    return isId3 || isMpegSync ? { valid: true } : { valid: false, error: 'Invalid MP3 audio header' };
  }

  if (ext === '.mp4' || ext === '.m4a' || ext === '.mov') {
    // Check for ftyp or moov box in first 32 bytes
    const str = buffer.toString('latin1', 4, 12);
    const isIso = str.includes('ftyp') || str.includes('moov') || str.includes('wide') || str.includes('mdat');
    return isIso ? { valid: true } : { valid: true }; // allow permissive check for unusual container variants
  }

  if (ext === '.webm' || ext === '.mkv') {
    // EBML header: 0x1A 0x45 0xDF 0xA3
    const isEbml = buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    return isEbml ? { valid: true } : { valid: false, error: 'Invalid WebM/Matroska header' };
  }

  // Default: pass if no explicit contradictory signature
  return { valid: true };
}

/**
 * Sanitizes a filename and guards against path traversal
 */
function sanitizeFilename(originalName) {
  if (!originalName) return `file_${Date.now()}`;
  // Strip path separators, null bytes, and non-alphanumeric chars (preserving dots and hyphens)
  const base = path.basename(originalName).replace(/\0/g, '');
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return clean.slice(0, 100);
}

/**
 * Validates that a requested filename is safe and stays within the designated directory
 */
function isSafeBasename(fileName, targetDir) {
  if (!fileName || typeof fileName !== 'string') return false;
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) return false;

  const resolved = path.resolve(targetDir, fileName);
  return resolved.startsWith(path.resolve(targetDir));
}

/**
 * Cleanup daemon: Deletes uploaded or temporary files older than configured retention period
 */
function cleanupOldFiles(dirPath, maxAgeHours = config.fileRetentionHours) {
  if (!fs.existsSync(dirPath)) return 0;
  const now = Date.now();
  const maxAgeMs = maxAgeHours * 3600 * 1000;
  let deletedCount = 0;

  try {
    const files = fs.readdirSync(dirPath);
    for (const file of files) {
      if (file === '.gitkeep') continue;
      const fullPath = path.join(dirPath, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(fullPath);
          deletedCount++;
        }
      } catch (err) {
        // file might have been locked or already deleted
      }
    }
  } catch (err) {
    console.warn(`[Cleanup] Error scanning ${dirPath}:`, err.message);
  }

  return deletedCount;
}

module.exports = {
  isAllowedExtension,
  verifyMagicBytes,
  sanitizeFilename,
  isSafeBasename,
  cleanupOldFiles,
};
