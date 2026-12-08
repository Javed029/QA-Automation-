const path = require('path');
const fs = require('fs');

/**
 * Generates synthetic test fixtures with known properties for automated verification:
 * 1. Test script fixture (.txt)
 * 2. Hinglish test script (.txt)
 * 3. Sample WAV audio header fixture
 */

function generateFixtures() {
  const fixturesDir = path.join(__dirname, 'fixtures');
  if (!fs.existsSync(fixturesDir)) {
    fs.mkdirSync(fixturesDir, { recursive: true });
  }

  // 1. Reference English Script Fixture
  const englishScript = `
Title: Cloud Automation Suite Product Demo
Duration: 01:00

Scene 1 (00:00 - 00:15)
Welcome to our platform. Today we will explore modern cloud deployment automation.

Scene 2 (00:15 - 00:35)
Our services are available worldwide with ninety-nine point nine nine percent guaranteed uptime.

Scene 3 (00:35 - 00:50)
Instant setup takes less than two minutes with SOC-2 compliant enterprise data security.

Scene 4 (00:50 - 01:00)
Get started today and streamline your digital production pipeline.
`.trim();

  fs.writeFileSync(path.join(fixturesDir, 'reference_script_en.txt'), englishScript, 'utf8');

  // 2. Hinglish / Multilingual Script Fixture
  const hinglishScript = `
Title: AutoQA Multilingual Demo (Hinglish)

Scene 1 (00:00 - 00:20)
Namaste dosto! Aaj hum explore karenge modern AI video verification platform.
Hamare automated tools se video aur script ka milan bilkul accurate rehta hai.

Scene 2 (00:20 - 00:40)
SOC-2 compliance ke sath data bilkul secure hai.
Dhanyawad aur visit kijiye hamari website ko.
`.trim();

  fs.writeFileSync(path.join(fixturesDir, 'reference_script_hinglish.txt'), hinglishScript, 'utf8');

  // 3. Minimal Valid WAV Audio Header Fixture (44 bytes standard PCM WAV)
  const wavHeader = Buffer.alloc(44);
  wavHeader.write('RIFF', 0); // ChunkID
  wavHeader.writeUInt32LE(36 + 1000, 4); // ChunkSize
  wavHeader.write('WAVE', 8); // Format
  wavHeader.write('fmt ', 12); // Subchunk1ID
  wavHeader.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  wavHeader.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  wavHeader.writeUInt16LE(1, 22); // NumChannels (1 = Mono)
  wavHeader.writeUInt32LE(44100, 24); // SampleRate
  wavHeader.writeUInt32LE(44100 * 2, 28); // ByteRate
  wavHeader.writeUInt16LE(2, 32); // BlockAlign
  wavHeader.writeUInt16LE(16, 34); // BitsPerSample
  wavHeader.write('data', 36); // Subchunk2ID
  wavHeader.writeUInt32LE(1000, 40); // Subchunk2Size

  fs.writeFileSync(path.join(fixturesDir, 'sample_valid.wav'), wavHeader);

  console.log('[Fixtures] Generated synthetic test media fixtures in tests/fixtures/');
}

if (require.main === module) {
  generateFixtures();
}

module.exports = { generateFixtures };
