# AutoQA API Documentation

**Base URL**: `http://localhost:5000`  
**API Version**: `v2.5.0`

---

## Endpoints Summary

### 1. System Health
- **Endpoint**: `GET /api/health`
- **Description**: Returns system status, port, supported media formats, active jobs, and configured AI providers.

### 2. Sample Demo Evaluation
- **Endpoint**: `GET /api/sample-demo`
- **Description**: Returns synthetic demo script and audit report for instant offline UI testing without an API key.

### 3. Asynchronous Analysis Initiation
- **Endpoint**: `POST /api/analyze-async`
- **Content-Type**: `multipart/form-data`
- **Fields**:
  - `video` (file): Target video file (MP4, MOV, MKV, WebM, AVI up to 500MB).
  - `scriptText` (string, optional): Plain text script.
  - `scriptFile` (file, optional): Script document (PDF, DOCX, TXT, SRT, JSON, MD).
  - `model` (string, optional): Model identifier (default: `gemini-2.5-flash`).
  - `strictness` (string, optional): Strictness mode (`strict` | `balanced` | `lenient`).
- **Response**: `202 Accepted`
  ```json
  {
    "success": true,
    "jobId": "job_1700000000_abc123",
    "videoUrl": "/uploads/1700000000-video.mp4",
    "message": "Analysis job queued successfully."
  }
  ```

### 4. Real-Time SSE Progress Stream
- **Endpoint**: `GET /api/jobs/:jobId/events`
- **Description**: Server-Sent Events (SSE) stream delivering real-time progress updates:
  - `type: 'progress'`: `{ step, progress, message }`
  - `type: 'complete'`: `{ report, videoUrl, scriptText }`
  - `type: 'error'`: `{ error }`

### 5. Job Status Polling
- **Endpoint**: `GET /api/jobs/:jobId/status`
- **Description**: Fallback polling endpoint returning current job status, step, and progress.

### 6. Script Text Extraction
- **Endpoint**: `POST /api/extract-script`
- **Content-Type**: `multipart/form-data`
- **Field**: `scriptFile` (PDF, DOCX, TXT, SRT, JSON, MD)
- **Response**: `{ "scriptText": "extracted text content" }`
