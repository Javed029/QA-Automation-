# External LLM API Integration Specification

This document details the REST API specification for integrating an independently developed LLM with AutoQA.

---

## 1. Architectural Philosophy

1. **Independent Projects**: AutoQA and the external LLM are completely independent systems. AutoQA does not contain model training, fine-tuning, or model weights.
2. **Evidence-Based Grounding**: AutoQA sends pre-measured deterministic findings (FFmpeg DSP silences, peak clipping, black frames, token alignment diffs) to the LLM. The LLM's job is **reasoning, explanation, and synthesis**, not measurement hallucination.
3. **Pluggable & Versioned**: The external LLM service communicates via versioned HTTP endpoints (`/api/v1/...`).

---

## 2. API Endpoints

### 1. Health Check
- **Route**: `GET /api/v1/health`
- **Purpose**: Verify the LLM microservice is active and healthy.
- **Response**:
```json
{
  "status": "healthy",
  "modelName": "CustomAutoQALLM",
  "modelVersion": "1.0.0",
  "gpuAvailable": true
}
```

### 2. Generate QA Audit Report
- **Route**: `POST /api/v1/generate-qa-report`
- **Headers**:
  - `Content-Type: application/json`
  - `Authorization: Bearer <EXTERNAL_LLM_API_KEY>` (if configured)
- **Request Body**: Follows `LLM_REQUEST_SCHEMA.json`
- **Response Body**: Follows `LLM_RESPONSE_SCHEMA.json`

### 3. Analyze Script Structure
- **Route**: `POST /api/v1/analyze-script`
- **Purpose**: Deconstructs raw script text into scene segments, expected visual directions, and character cues.

### 4. Explain Quality Issues
- **Route**: `POST /api/v1/explain-quality-issues`
- **Purpose**: Generates targeted production remediation guidance for Video Editors, Voice Actors, and Motion Graphic Designers based on flagged defects.

---

## 3. Environment Configuration

To enable the external LLM in AutoQA, configure `.env`:

```env
# AI Provider Selection: 'external_llm' | 'gemini' | 'openai' | 'mock'
DEFAULT_LLM_PROVIDER=external_llm

# External LLM REST Service URL
EXTERNAL_LLM_URL=http://localhost:8000

# Optional API Token for External LLM Service
EXTERNAL_LLM_API_KEY=your-external-llm-token-here

# Timeout in milliseconds (default 30 seconds)
EXTERNAL_LLM_TIMEOUT_MS=30000

# Retry attempts for transient network failures
EXTERNAL_LLM_RETRIES=3
```
