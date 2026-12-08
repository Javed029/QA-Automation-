# AutoQA: Technical Architecture & System Design

## 1. High-Level Architecture Overview

AutoQA operates as a **Deterministic Hybrid Verification Platform** separating physical media measurement from AI contextual reasoning:

```
+-------------------------------------------------------------------------+
|                              AutoQA Web UI                              |
|   (React 19, Tailwind CSS, Interactive Timeline Player, Triage Studio)  |
+------------------------------------+------------------------------------+
                                     |  HTTP REST / SSE (/api/jobs/:id/events)
+------------------------------------v------------------------------------+
|                         AutoQA Express Server                           |
|       (Security Middleware, Media Validator, File-Backed JobQueue)      |
+------------------------------------+------------------------------------+
                                     |
    +--------------------------------+-------------------------------+
    |                                                                |
+---v----------------------------+         +-------------------------v----+
|   DETERMINISTIC ENGINES (DSP)  |         |   AI PROVIDER INTERFACES     |
| - FFmpeg Audio DSP (LUFS/Sil)  |         | - Gemini Multimodal SDK      |
| - FFmpeg Video CV (Black/Frz)  |         | - External LLM Client (REST) |
| - Myers Token Speech Alignment |         | - OpenAI Provider Adapter    |
| - Stream AV Synchronization    |         | - Model Output Evaluator     |
+--------------------------------+         +------------------------------+
    |                                                                |
    +--------------------------------+-------------------------------+
                                     |
+------------------------------------v------------------------------------+
|               5-DIMENSIONAL QUALITY SCORING ENGINE                      |
| (Script Adherence, Audio Quality, Video Quality, Sync, Overall Verdict) |
+-------------------------------------------------------------------------+
```

---

## 2. Core Architectural Pillars

### Pillar I: Deterministic Grounding (No LLM Measurement Hallucination)
- **Audio DSP (`server/audioDsp.js`)**: Runs native FFmpeg filtergraphs (`silencedetect`, `volumedetect`, `ebur128`) to mathematically measure dead-air pauses, peak clipping, and broadcast integrated loudness (LUFS).
- **Computer Vision (`server/videoEngine.js`)**: Executes `blackdetect` and `freezedetect` native filters to pinpoint blackout dropouts and static frame hangs.
- **Audio-Video Synchronization (`server/avSync.js`)**: Compares container PTS time bases and stream track durations.
- **Speech Alignment (`server/alignmentEngine.js`)**: Executes Myers array diffing with explicit timestamp provenance (`verified_forced_alignment`, `transcription_provider`, `estimated`).

### Pillar II: Clean Separation for External LLM Integration
- The user's independently developed LLM connects via `server/providers/ExternalLLMClient.js`.
- Contracts are strictly defined in `LLM_REQUEST_SCHEMA.json` and `LLM_RESPONSE_SCHEMA.json`.
- The external model receives structured deterministic evidence and focuses purely on semantic reasoning, script explanation, and remediation guidance.

### Pillar III: Persistent Background Job Queue
- `server/jobQueue.js` manages long-form video processing with persistent disk state (`server/data/jobs.json`).
- Recovers gracefully from server restarts.
- Streams second-by-second multi-stage progress over Server-Sent Events (SSE).

### Pillar IV: 5-Dimensional Quality Scoring
- Overall Accuracy (Weighted composite)
- Script Adherence (Myers diff penalty)
- Audio Quality (DSP silence, clipping, and noise penalty)
- Visual Consistency (Black frame and storyboard divergence penalty)
- AV Synchronization (Duration delta and drift penalty)
