# AutoQA: Master Implementation & Upgrade Plan

**Document Version:** 1.0.0  
**Target Architecture:** Modular, Scalable, Production-Ready Media QA Platform  
**Integration Strategy:** Clean API Boundary for Independent External LLM

---

## 1. Upgrade Objectives

1. **Deterministic Grounding**: Elevate FFmpeg DSP, Computer Vision (black/frozen/blur frames), and token-level speech alignment so every flagged discrepancy is backed by measurable evidence.
2. **Modular AI Provider Architecture**: Decouple business logic from proprietary cloud APIs. Provide unified provider interfaces for Transcription, Video Analysis, and LLM reasoning.
3. **External LLM Preparedness**: Establish robust REST contracts, JSON schemas, retry logic, and validation harnesses for seamless integration of the user's independently developed LLM.
4. **Production Hardening**: Enforce port standardization (5000), strict upload validation, path traversal defenses, rate limiting, and persistent job queueing.
5. **Quality Scoring Overhaul**: Implement an explainable 5-dimension scoring engine (Audio, Video, Script, Sync, Overall) with configurable weights and duration penalties.
6. **Automated Testing Suite**: Deliver complete unit, integration, and synthetic media test suites verifying correctness before deployment.

---

## 2. Phased Execution Roadmap

### Phase 2: Core Backend, Security & Port Standardization
- Standardize server port to `5000` (configurable via `PORT`).
- Update `client/vite.config.js` to proxy to port `5000`.
- Create centralized configuration module: `server/config.js`.
- Add strict file upload validation in `server/mediaValidator.js`:
  - Supported Videos: `.mp4`, `.mov`, `.mkv`, `.webm`, `.avi`
  - Supported Audios: `.wav`, `.mp3`, `.flac`, `.ogg`, `.aac`, `.m4a`
  - Supported Documents: `.srt`, `.txt`, `.pdf`, `.docx`
- Implement path traversal protection and secure filename hashing.
- Add file retention / cleanup daemon for old uploads.
- Add rate limiting and security headers.

### Phase 3: Media Processing, Audio DSP & Computer Vision Upgrades
- **Audio DSP (`server/audioDsp.js`)**:
  - Enhanced Silence Detection (configurable threshold & duration).
  - Digital Peak Clipping Detection (timestamps and affected duration).
  - Volume Analysis: RMS, Peak, and EBU R128 Integrated LUFS.
  - Background Noise Floor Estimation (`afftdn` statistics).
  - Container Audio Stream Properties (sample rate, channel count, codec, bit depth).
- **Video Analysis (`server/videoEngine.js`)**:
  - FFprobe container and video stream metadata extractor.
  - Native Black Frame Detector (`blackdetect`).
  - Native Frozen Frame Detector (`freezedetect`).
  - Adaptive Scene Change Keyframe Extractor (`gt(scene,0.3)`).
- **Audio-Video Synchronization (`server/avSync.js`)**:
  - Stream duration mismatch detection.
  - Stream start timecode offset detection.
  - Drift calculation over video duration.
  - Explicit distinction between stream synchronization and semantic lip-sync.
- **Speech Alignment Engine (`server/alignmentEngine.js`)**:
  - Explicit timestamp provenance tagging (`verified_forced_alignment`, `transcription_provider`, `estimated`).
  - Fine-grained difference classifications (`missing_word`, `extra_word`, `incorrect_word`, `repeated_word`, `missing_dialogue`).
  - Multilingual & Hinglish normalization (Devanagari, common Indian English / Hinglish colloquialisms).

### Phase 4: Scoring Engine & Persistent Job Queue
- **Scoring Engine (`server/scoreCalculator.js` & `client/src/utils/scoreCalculator.js`)**:
  - 5-Dimensional calculation:
    1. Audio Quality Score (0–100)
    2. Video Quality Score (0–100)
    3. Script Accuracy Score (0–100)
    4. Synchronization Score (0–100)
    5. Overall Quality Score (0–100)
  - Configurable weights, duration-based penalties, confidence weighting, and nullish coalescing.
  - Detailed scoring audit trail (original vs adjusted vs dismissed).
- **Persistent Job Queue (`server/jobQueue.js`)**:
  - File-backed persistent storage (`server/data/jobs.json`) ensuring job state survives server restarts.
  - Status progression: `pending` → `processing` → `completed` / `failed`.
  - Automatic retry policy with exponential backoff.
  - Expired job cleanup and concurrency throttling.

### Phase 5: NLE Export Validation & Modular Provider Architecture
- **NLE Exporters (`client/src/utils/nleExport.js` & `server/nleValidator.js`)**:
  - Validate Adobe Premiere Pro CSV structure.
  - Validate DaVinci Resolve CMX 3600 EDL syntax.
  - Validate Apple Final Cut Pro FCPXML v1.9 XML schema.
  - Automated unit tests for all 3 formats.
- **Provider Architecture (`server/providers/`)**:
  - `BaseProvider.js`: Base interface contract.
  - `TranscriptionProvider.js`: Adapter for Gemini / Whisper / Mock.
  - `LLMProvider.js`: Adapter for Gemini / OpenAI / External LLM / Mock.
  - `ExternalLLMClient.js`: Enterprise client for the user's independent LLM API.
  - `server/eval/modelEvaluator.js`: Automated response validator checking schema, timestamps, and evidence grounding.

### Phase 6: External LLM API Schemas & Contracts
- `LLM_REQUEST_SCHEMA.json`: Formal JSON schema for payloads sent to external LLM.
- `LLM_RESPONSE_SCHEMA.json`: Formal JSON schema for responses received from external LLM.
- `LLM_API_INTEGRATION.md`: Complete API specification for external LLM deployment.
- `MODEL_INTEGRATION_GUIDE.md`: Developer guide for testing and connecting external models.

### Phase 7: Frontend Polish & Evidence Display
- Update `client/src/App.jsx` to reflect 5-dimension scores and synchronized port 5000.
- Update `client/src/components/AssessmentCards.jsx` to display AV Sync score, Video CV findings, and DSP telemetry.
- Enhance `IssueList.jsx` to show timestamp provenance badges (`Verified Forced Alignment`, `Provider Timestamps`, `Estimated`).
- Clearly separate Demo mode from live verified production data.

### Phase 8: Automated Test Suite & Synthetic Test Media
- Unit tests for:
  - `audioDsp.test.js`
  - `alignmentEngine.test.js` (English & Hinglish)
  - `videoEngine.test.js`
  - `avSync.test.js`
  - `scoreCalculator.test.js`
  - `jobQueue.test.js`
  - `nleExport.test.js`
  - `externalLlmContract.test.js`
- Test fixtures in `tests/fixtures/`.
- Synthetic test media generator: `tests/generateSyntheticMedia.js`.

### Phase 9: Documentation & Deployment
- Update `README.md`.
- Create `PROJECT_ARCHITECTURE.md`.
- Create `TESTING.md`.
- Create `API_DOCUMENTATION.md`.
- Create `DEPLOYMENT.md`.
- Create `.env.example`.
- Create `Dockerfile` and `docker-compose.yml`.
