# AutoQA: Comprehensive Repository Audit & Technical Inspection Report

**Date:** 2026-11-23  
**Auditor:** AutoQA Architecture & Quality Assurance Team  
**Scope:** Full repository inspection (client, server, media processing pipelines, deterministic engines, security, testing, and deployment).

---

## 1. Executive Summary

AutoQA is an AI-powered media quality assurance and script verification platform. The repository contains a hybrid architecture:
1. **Frontend**: React 19 + Vite 8 + Tailwind CSS single-page application with interactive video scrubbing, dynamic score recalibration, and NLE timeline marker export.
2. **Backend**: Express 5 application utilizing FFmpeg (`ffmpeg-static`), token-level Myers diff alignment (`diff`), Gemini Multimodal File API (`@google/genai`), and in-memory Server-Sent Events (SSE) job queues.

While the foundation is strong, the current codebase exhibits several critical production deficiencies:
- **Port & Proxy Mismatch**: The backend defaults to port 5000, while Vite's development proxy was configured to target port 5001, causing immediate connection failures in standard development workflows.
- **In-Memory Job Storage**: The job queue operates purely in-memory via `Map()`. Server restarts cause immediate loss of in-flight and completed jobs.
- **Unvalidated File Uploads**: Media uploads lacked MIME verification, magic-byte inspection, strict extension whitelisting, and automated file retention policies.
- **Limited Deterministic Video QA**: Video analysis depended heavily on sending keyframes to Gemini Vision without performing local deterministic CV checks (black frames, frozen frames, blur, video stream metadata extraction).
- **DSP Blindspots**: Audio DSP detected basic silences and volume levels, but lacked LUFS (EBU R128) loudness analysis, noise floor estimation, clipping duration measurement, and sample rate/dropout checks.
- **Timestamp Provenance**: Word-level timestamps did not explicitly tag whether timestamps were verified by forced alignment, returned by transcription providers, or interpolated.
- **Scoring Resilience**: The scoring calculation in `scoreCalculator.js` used unsafe fallbacks (`||`), had no synchronization score dimension, and lacked category-weighted deduction penalties.
- **Missing Provider Abstraction**: LLM calls were tightly coupled to Gemini SDK throughout `analyzer.js`, preventing clean substitution with the user's independently developed LLM or local models.
- **Zero Automated Tests**: No automated test suite existed to verify DSP math, alignment precision, NLE export syntax, or API contracts.

---

## 2. Detailed Audit Findings & Defect Catalog

### 2.1 Backend Architecture & API Configuration
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-001** | `server/server.js` vs `client/vite.config.js` | **Critical** | Backend defaulted to `PORT 5000` while `vite.config.js` proxied `/api` and `/uploads` to `http://localhost:5001`. | Standardize backend to `5000`, synchronize Vite proxy, and expose environment-based port override. |
| **AUD-002** | `server/server.js` | **High** | Upload endpoint accepted any file up to 500MB without validating MIME type, file header, or document format. | Implement strict MIME/extension validation for Video, Audio, and Documents. |
| **AUD-003** | `server/server.js` | **Medium** | Path traversal risk on `/uploads/:filename` without strict basename sanitization. | Enforce `path.basename` and whitelist checks before serving static media streams. |
| **AUD-004** | `server/server.js` | **Medium** | Missing rate limiting on analysis and upload endpoints. | Integrate configurable express rate limiter to mitigate DoS risks. |

### 2.2 Media Processing & DSP Pipeline
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-005** | `server/audioDsp.js` | **High** | Lacked EBU R128 / LUFS integrated loudness measurement and noise floor estimation. | Add FFmpeg `ebur128` filter graph and noise floor statistics. |
| **AUD-006** | `server/audioDsp.js` | **Medium** | Clipping detection was a single boolean threshold (`maxVolumeDb >= -0.5`) without duration or timestamps. | Extract precise timestamps and duration of clipping events. |
| **AUD-007** | `server/audioDsp.js` | **Medium** | No audio stream metadata inspection (sample rate, channel count, duration mismatch). | Use FFprobe to inspect container and stream properties. |

### 2.3 Video Analysis & Scene Detection
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-008** | `server/sceneOcr.js` | **High** | Keyframes were sampled strictly every 15s blindly, ignoring actual scene changes. | Implement FFmpeg scene change detection (`select='gt(scene,0.3)'`) with adaptive fallback. |
| **AUD-009** | Video Engine | **High** | Missing deterministic black frame (`blackdetect`) and frozen frame (`freezedetect`) detectors. | Add native FFmpeg filter pass for black and frozen frame detection. |
| **AUD-010** | Video Engine | **Medium** | No stream-level audio-video synchronization or drift analysis. | Create dedicated `server/avSync.js` module to inspect stream time bases and container offsets. |

### 2.4 Transcription & Script Alignment
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-011** | `server/alignmentEngine.js` | **High** | Timestamp provenance was untagged; interpolated timestamps appeared identical to verified ones. | Tag every token and discrepancy with explicit `timestampProvenance`: `verified_forced_alignment`, `transcription_provider`, or `estimated`. |
| **AUD-012** | `server/alignmentEngine.js` | **Medium** | Hindi / Hinglish normalization was limited to ASCII word regex. | Add Indic and multilingual normalization supporting Devanagari script, common Hinglish transliterations, and configurable thresholds. |
| **AUD-013** | `server/alignmentEngine.js` | **Medium** | Difference types were limited; lacked fine-grained classification (repeated words, case variations, punctuation shifts). | Classify diffs into `missing_word`, `extra_word`, `incorrect_word`, `repeated_word`, and `missing_dialogue`. |

### 2.5 Quality Scoring Engine
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-014** | `client/src/utils/scoreCalculator.js` | **High** | Lacked dedicated Synchronization score; used unsafe `||` operators that could coerce valid `0` values. | Implement 5-dimension scoring (Overall, Script Adherence, Audio Quality, Video Quality, Synchronization) using `??` nullish coalescing. |
| **AUD-015** | Scoring System | **Medium** | Deductions did not account for defect duration or confidence weights. | Introduce duration-weighted and confidence-aware deduction formulas with configurable multipliers. |

### 2.6 Persistence & Job Queue
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-016** | `server/jobQueue.js` | **High** | Operates strictly in-memory. If server restarts, in-progress and completed jobs vanish. | Add persistent file-based JSON store for local dev with auto-recovery and cleanup; architecture ready for Redis/Postgres. |
| **AUD-017** | `server/jobQueue.js` | **Medium** | No retry mechanism or concurrency limiter. | Implement worker concurrency bounds and automated retry with exponential backoff. |

### 2.7 AI Provider Architecture & External LLM Integration
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-018** | Provider Layer | **Critical** | Gemini SDK was called directly inside analysis routes without provider abstraction. | Create modular `Provider` interfaces: `TranscriptionProvider`, `LLMProvider`, `VisualAnalysisProvider`, and `ExternalLLMClient`. |
| **AUD-019** | Future LLM Integration | **High** | No contract, schema, or evaluation suite for connecting the user's independently developed LLM. | Create `LLM_REQUEST_SCHEMA.json`, `LLM_RESPONSE_SCHEMA.json`, `LLM_API_INTEGRATION.md`, and an automated evaluation engine. |

### 2.8 NLE Marker Export System
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-020** | `client/src/utils/nleExport.js` | **Medium** | Lacked backend validation tests for Premiere CSV, DaVinci EDL, and FCPXML syntax. | Add automated format validation suite testing SMPTE timecodes, non-drop-frame math, and XML structure. |

### 2.9 Testing & Quality Assurance
| Issue ID | Component | Severity | Description | Remediation Plan |
| :--- | :--- | :--- | :--- | :--- |
| **AUD-021** | Test Suite | **Critical** | No automated tests existed anywhere in the repository. | Build comprehensive test suite covering DSP, alignment, video CV, AV sync, scoring, job persistence, and external LLM contracts. |

---

## 3. Architecture Strengths to Preserve
- Modern React 19 UI with clean layout and responsive Tailwind CSS.
- Real-time video player synchronization with marker seeking and segment looping.
- Non-destructive Human-in-the-Loop triage workflow (Approve, Must Fix, Dismiss, Notes).
- Offline-capable synthetic demo mode allowing full platform evaluation without an API key.
