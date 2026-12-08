# AutoQA Automated Testing Guide

This document describes the testing architecture, test fixtures, and execution commands for AutoQA.

---

## 1. Running Automated Tests

Run the complete automated test suite from the repository root:

```bash
npm test
```

Or execute directly via Node:
```bash
node tests/runAllTests.js
```

---

## 2. Test Suites Overview

| Test Suite | File | What It Verifies |
| :--- | :--- | :--- |
| **Audio DSP Tests** | `tests/audioDsp.test.js` | Timecode conversions, silence threshold parsing, clipping detection, missing file handling. |
| **Speech Alignment Tests** | `tests/alignmentEngine.test.js` | Myers token diffing, missing dialogue detection, script mismatch substitution, Hinglish/multilingual normalization, contraction equivalence. |
| **Video Quality Tests** | `tests/videoEngine.test.js` | FFprobe metadata inspection fallback, black frame & frozen frame detector robustness. |
| **AV Synchronization Tests** | `tests/avSync.test.js` | Stream track duration delta analysis, latency drift calculations, and methodology separation. |
| **5-Dimension Scoring Tests** | `tests/scoreCalculator.test.js` | Dimension deduction math, duration weighting, human triage score recovery, Approved verdict threshold. |
| **Job Queue Persistence Tests** | `tests/jobQueue.test.js` | Atomic disk save/load, progress state updates, restart recovery (`interrupted` status), completed job delivery. |
| **NLE Exporters Tests** | `tests/nleExport.test.js` | SMPTE timecode accuracy (HH:MM:SS:FF), Premiere CSV columns, DaVinci Resolve CMX 3600 EDL syntax, FCPXML v1.9 XML tags. |
| **External LLM Contract Tests** | `tests/externalLlmContract.test.js` | Offline health-check resilience, JSON schema compliance, inverted timestamp detection, ungrounded claim validation. |

---

## 3. Synthetic Test Media Fixtures

The test runner automatically generates reproducible synthetic test fixtures in `tests/fixtures/`:
- `reference_script_en.txt`: Standard reference English script with 4 scenes.
- `reference_script_hinglish.txt`: Mixed Hindi-English script testing multilingual normalization.
- `sample_valid.wav`: 44-byte binary PCM RIFF WAVE header fixture validating magic-byte inspectors.
