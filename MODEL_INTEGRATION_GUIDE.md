# Model Integration & Developer Guide

## Connecting Your Custom LLM to AutoQA

AutoQA provides a first-class adapter for your custom LLM service via `server/providers/ExternalLLMClient.js`.

---

## Quick Setup Steps

### 1. Implement the API Contract
Your model service (e.g. built in FastAPI, Flask, or vLLM) must expose:
- `GET /api/v1/health`
- `POST /api/v1/generate-qa-report`

Validate your endpoints against:
- `LLM_REQUEST_SCHEMA.json` (incoming request payload)
- `LLM_RESPONSE_SCHEMA.json` (expected response format)

### 2. Configure AutoQA
In `AutoQA/.env`:
```env
DEFAULT_LLM_PROVIDER=external_llm
EXTERNAL_LLM_URL=http://localhost:8000
```

### 3. Automated Contract Testing
AutoQA includes an automated model contract test suite:
```bash
npm test
```
The test suite validates schema compliance, checks timestamp ordering, and ensures evidence grounding using `server/eval/modelEvaluator.js`.
