const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const config = require('./config');
const { isAllowedExtension, verifyMagicBytes, sanitizeFilename, isSafeBasename, cleanupOldFiles } = require('./mediaValidator');
const { analyzeVideoWithScript } = require('./analyzer');
const { extractScriptText } = require('./scriptParser');
const { SAMPLE_ANALYSIS_REPORT, SAMPLE_SCRIPT } = require('./sampleData');
const { jobQueue } = require('./jobQueue');

const app = express();

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// Configurable CORS Allowlist
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, server-to-server)
      if (!origin) return callback(null, true);
      if (config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, true); // Dev permissive
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Range', 'x-api-key'],
    exposedHeaders: ['Content-Range', 'Accept-Ranges', 'Content-Length'],
  })
);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Simple in-memory rate limiter for upload & analysis endpoints
const rateLimitMap = new Map();
function rateLimiter(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const windowMs = config.rateLimitWindowMs;
  const maxRequests = config.rateLimitMaxRequests;

  let record = rateLimitMap.get(ip);
  if (!record || now - record.startTime > windowMs) {
    record = { count: 1, startTime: now };
    rateLimitMap.set(ip, record);
  } else {
    record.count++;
  }

  if (record.count > maxRequests) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSec: Math.ceil((record.startTime + windowMs - now) / 1000),
    });
  }
  next();
}

// Multer storage configuration with sanitization
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, config.uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const cleanName = sanitizeFilename(file.originalname);
    cb(null, `${uniqueSuffix}-${cleanName}`);
  },
});

// Multer file filter verifying extensions
const fileFilter = (req, file, cb) => {
  const isAllowed = isAllowedExtension(file.originalname);
  if (!isAllowed) {
    return cb(
      new Error(
        `File format not supported. Allowed extensions: ${[
          ...config.supportedMedia.video,
          ...config.supportedMedia.audio,
          ...config.supportedMedia.documents,
        ].join(', ')}`
      ),
      false
    );
  }
  cb(null, true);
};

const upload = multer({
  storage,
  limits: {
    fileSize: config.maxUploadSizeBytes,
  },
  fileFilter,
});

// Periodic cleanup daemon: clean uploads older than retention hours every 30 minutes
const cleanupTimer = setInterval(() => {
  const cleaned = cleanupOldFiles(config.uploadDir, config.fileRetentionHours);
  if (cleaned > 0) {
    console.log(`[Storage Cleanup] Removed ${cleaned} expired file(s) from uploads.`);
  }
}, 30 * 60 * 1000);
if (cleanupTimer.unref) {
  cleanupTimer.unref();
}

// Secure video and audio streaming with HTTP 206 Partial Content
app.get('/uploads/:filename', (req, res) => {
  const rawFilename = req.params.filename;

  // Prevent path traversal
  if (!isSafeBasename(rawFilename, config.uploadDir)) {
    return res.status(400).json({ error: 'Invalid filename or path traversal detected.' });
  }

  const filePath = path.join(config.uploadDir, rawFilename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found.' });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  const ext = path.extname(filePath).toLowerCase();
  let contentType = 'video/mp4';
  if (ext === '.webm') contentType = 'video/webm';
  if (ext === '.mov') contentType = 'video/quicktime';
  if (ext === '.mkv') contentType = 'video/x-matroska';
  if (ext === '.avi') contentType = 'video/x-msvideo';
  if (ext === '.mp3') contentType = 'audio/mpeg';
  if (ext === '.wav') contentType = 'audio/wav';
  if (ext === '.flac') contentType = 'audio/flac';
  if (ext === '.ogg') contentType = 'audio/ogg';
  if (ext === '.m4a') contentType = 'audio/mp4';

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunksize = end - start + 1;
    const file = fs.createReadStream(filePath, { start, end });
    const head = {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': contentType,
    };
    res.writeHead(206, head);
    file.pipe(res);
  } else {
    const head = {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    };
    res.writeHead(200, head);
    fs.createReadStream(filePath).pipe(res);
  }
});

// System Health & Configuration Endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    version: '2.5.0',
    timestamp: new Date().toISOString(),
    port: config.port,
    env: config.env,
    supportedFormats: config.supportedMedia,
    providers: {
      defaultLlm: config.providers.defaultLlm,
      defaultTranscription: config.providers.defaultTranscription,
      hasGeminiApiKey: !!(process.env.GEMINI_API_KEY || config.providers.geminiApiKey),
      hasOpenAiApiKey: !!(process.env.OPENAI_API_KEY || config.providers.openaiApiKey),
      externalLlmBaseUrl: config.providers.externalLlm.baseUrl,
    },
    activeJobs: jobQueue.jobs ? jobQueue.jobs.size : 0,
  });
});

// Sample Demo Endpoint (Offline / Instant Evaluation)
app.get('/api/sample-demo', (req, res) => {
  res.json({
    script: SAMPLE_SCRIPT,
    report: SAMPLE_ANALYSIS_REPORT,
    videoUrl: null, // Client uses in-browser synthetic player
  });
});

// Extract script text from uploaded document (.pdf, .docx, .txt, .srt, .json, .md)
app.post('/api/extract-script', upload.single('scriptFile'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No script file provided' });
    }

    // Verify magic bytes
    const headerCheck = verifyMagicBytes(req.file.path, path.extname(req.file.originalname));
    if (!headerCheck.valid) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: `File verification failed: ${headerCheck.error}` });
    }

    const scriptText = await extractScriptText(req.file, req.file.originalname);
    res.json({ scriptText });
  } catch (error) {
    console.error('Error extracting script:', error);
    res.status(500).json({ error: error.message || 'Failed to extract script' });
  }
});

// Phase 2.4 Asynchronous Video/Audio Analysis Initiation
app.post(
  '/api/analyze-async',
  rateLimiter,
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'media', maxCount: 1 },
    { name: 'scriptFile', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const mediaFile = (req.files && (req.files.video ? req.files.video[0] : req.files.media ? req.files.media[0] : null));
      const scriptFile = req.files && req.files.scriptFile ? req.files.scriptFile[0] : null;
      let scriptText = req.body.scriptText || '';
      const apiKey = req.body.apiKey || config.providers.geminiApiKey;
      const model = req.body.model || 'gemini-2.5-flash';
      const strictness = req.body.strictness || 'balanced';

      if (!mediaFile) {
        return res.status(400).json({ error: 'Media file (video or audio) is required.' });
      }

      // Check header integrity
      const headerCheck = verifyMagicBytes(mediaFile.path, path.extname(mediaFile.originalname));
      if (!headerCheck.valid) {
        fs.unlink(mediaFile.path, () => {});
        return res.status(400).json({ error: `Corrupted or invalid media header: ${headerCheck.error}` });
      }

      if (scriptFile) {
        scriptText = await extractScriptText(scriptFile, scriptFile.originalname);
      }

      if (!scriptText || !scriptText.trim()) {
        return res.status(400).json({ error: 'Reference script content is required.' });
      }

      const mediaUrl = `/uploads/${mediaFile.filename}`;

      // Create persistent queue job
      const job = jobQueue.createJob({
        videoOriginalName: mediaFile.originalname,
        videoUrl: mediaUrl,
        mediaPath: mediaFile.path,
        mediaMimeType: mediaFile.mimetype || 'video/mp4',
        scriptText,
        model,
        strictness,
      });

      // Respond immediately with 202 Accepted
      res.status(202).json({
        success: true,
        jobId: job.id,
        videoUrl: mediaUrl,
        message: 'Analysis job queued successfully.',
      });

      // Run background processing pipeline
      (async () => {
        try {
          console.log(`[Job ${job.id}] Starting verification pipeline for ${mediaFile.originalname}`);

          const report = await analyzeVideoWithScript({
            videoPath: mediaFile.path,
            videoMimeType: mediaFile.mimetype || 'video/mp4',
            videoOriginalName: mediaFile.originalname,
            scriptText,
            apiKey,
            model,
            strictness,
            onProgress: (status) => {
              jobQueue.updateProgress(job.id, status);
            },
          });

          jobQueue.completeJob(job.id, report);
          console.log(`[Job ${job.id}] Analysis completed successfully!`);
        } catch (err) {
          console.error(`[Job ${job.id}] Analysis failed:`, err);
          jobQueue.failJob(job.id, err);
        }
      })();
    } catch (err) {
      console.error('Failed to create async analysis job:', err);
      res.status(500).json({ error: err.message || 'Failed to start analysis job' });
    }
  }
);

// Real-time Server-Sent Events (SSE) Stream
app.get('/api/jobs/:jobId/events', (req, res) => {
  jobQueue.subscribeClient(req.params.jobId, req, res);
});

// Job Status Polling Fallback
app.get('/api/jobs/:jobId/status', (req, res) => {
  const job = jobQueue.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  res.json({
    id: job.id,
    status: job.status,
    step: job.step,
    progress: job.progress,
    message: job.message,
    report: job.report,
    error: job.error,
    errorCode: job.errorCode,
    canRetry: job.canRetry,
    retryCount: job.retryCount || 0,
  });
});

// Phase 2.4 / 2.5 Job Retry Endpoint (for transient 503, 429, or interrupted jobs)
app.post('/api/jobs/:jobId/retry', rateLimiter, async (req, res) => {
  try {
    const { jobId } = req.params;
    const { job, alreadyCompleted } = jobQueue.prepareRetry(jobId);

    if (alreadyCompleted) {
      return res.json({
        success: true,
        jobId: job.id,
        alreadyCompleted: true,
        report: job.report,
        message: 'Job already completed successfully.',
      });
    }

    if (!job.mediaPath || !fs.existsSync(job.mediaPath)) {
      return res.status(400).json({
        error: 'Media file is no longer available on the server. Please re-upload the video.',
        canRetry: false,
      });
    }

    const apiKey = req.body?.apiKey || config.providers.geminiApiKey;
    const model = req.body?.model || job.model || 'gemini-2.5-flash';
    const strictness = req.body?.strictness || job.strictness || 'balanced';

    // Respond immediately with 202 Accepted
    res.status(202).json({
      success: true,
      jobId: job.id,
      videoUrl: job.videoUrl,
      message: 'Analysis retry queued successfully.',
    });

    // Run background processing pipeline
    (async () => {
      try {
        console.log(`[Job ${job.id}] Retrying verification pipeline (attempt ${job.retryCount})...`);

        const report = await analyzeVideoWithScript({
          videoPath: job.mediaPath,
          videoMimeType: job.mediaMimeType || 'video/mp4',
          videoOriginalName: job.videoOriginalName,
          scriptText: job.scriptText,
          apiKey,
          model,
          strictness,
          onProgress: (status) => {
            jobQueue.updateProgress(job.id, status);
          },
        });

        jobQueue.completeJob(job.id, report);
        console.log(`[Job ${job.id}] Retry analysis completed successfully!`);
      } catch (err) {
        console.error(`[Job ${job.id}] Retry analysis failed:`, err);
        jobQueue.failJob(job.id, err);
      }
    })();
  } catch (err) {
    const status = err.code && typeof err.code === 'number' ? err.code : 500;
    res.status(status).json({ error: err.message || 'Failed to retry job' });
  }
});

// Main Synchronous Analysis Endpoint (Fallback & Legacy Support)
app.post(
  '/api/analyze',
  rateLimiter,
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'media', maxCount: 1 },
    { name: 'scriptFile', maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const mediaFile = (req.files && (req.files.video ? req.files.video[0] : req.files.media ? req.files.media[0] : null));
      const scriptFile = req.files && req.files.scriptFile ? req.files.scriptFile[0] : null;
      let scriptText = req.body.scriptText || '';
      const apiKey = req.body.apiKey || config.providers.geminiApiKey;
      const model = req.body.model || 'gemini-2.5-flash';
      const strictness = req.body.strictness || 'balanced';

      if (!mediaFile) {
        return res.status(400).json({ error: 'Media file is required' });
      }

      // Check header integrity
      const headerCheck = verifyMagicBytes(mediaFile.path, path.extname(mediaFile.originalname));
      if (!headerCheck.valid) {
        fs.unlink(mediaFile.path, () => {});
        return res.status(400).json({ error: `Corrupted or invalid media header: ${headerCheck.error}` });
      }

      if (scriptFile) {
        scriptText = await extractScriptText(scriptFile, scriptFile.originalname);
      }

      if (!scriptText || !scriptText.trim()) {
        return res.status(400).json({ error: 'Script content is required (either text or file)' });
      }

      const mediaUrl = `/uploads/${mediaFile.filename}`;
      console.log(`Starting QA analysis for: ${mediaFile.originalname} using model: ${model}`);

      const report = await analyzeVideoWithScript({
        videoPath: mediaFile.path,
        videoMimeType: mediaFile.mimetype || 'video/mp4',
        videoOriginalName: mediaFile.originalname,
        scriptText,
        apiKey,
        model,
        strictness,
        onProgress: (status) => {
          console.log(`[QA Progress] ${status.step}: ${status.message}`);
        },
      });

      res.json({
        success: true,
        report,
        videoUrl: mediaUrl,
        originalVideoName: mediaFile.originalname,
        scriptText,
      });
    } catch (error) {
      console.error('Analysis error:', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Video analysis failed',
      });
    }
  }
);

// Serve static client build if dist exists
const distPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
      return res.sendFile(path.join(distPath, 'index.html'));
    }
    next();
  });
}

// Global 404 handler for API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Endpoint ${req.method} ${req.path} not found` });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: `File too large. Maximum allowed size is ${config.maxUploadSizeBytes / (1024 * 1024)}MB.` });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }
  res.status(500).json({ error: err.message || 'Internal server error' });
});

// Robust error isolation: prevent unhandled promise rejections from crashing the server
process.on('unhandledRejection', (reason) => {
  console.error('[AutoQA Server] Safely intercepted unhandledRejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('[AutoQA Server] Safely intercepted uncaughtException:', err?.message || err);
});

// Start server if directly executed
if (require.main === module) {
  function startServerWithFallback(portToTry) {
    const server = app.listen(portToTry, '0.0.0.0', () => {
      console.log(`\n==================================================`);
      console.log(` AutoQA Server is READY and LISTENING!`);
      console.log(` Local URL:   http://localhost:${portToTry}`);
      console.log(` Network URL: http://127.0.0.1:${portToTry}`);
      console.log(`==================================================\n`);
    });

    server.on('error', (err) => {
      if ((err.code === 'EACCES' || err.code === 'EADDRINUSE') && portToTry !== 5001) {
        console.warn(`Port ${portToTry} in use or restricted. Falling back to port 5001...`);
        startServerWithFallback(5001);
      } else if ((err.code === 'EACCES' || err.code === 'EADDRINUSE') && portToTry === 5001) {
        console.warn(`Port 5001 in use. Falling back to port 8080...`);
        startServerWithFallback(8080);
      } else {
        console.error('Server listen error:', err);
      }
    });

    const keepAlive = setInterval(() => {}, 60000);

    const shutdown = () => {
      clearInterval(keepAlive);
      server.close(() => process.exit(0));
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }

  startServerWithFallback(config.port);
}

module.exports = app;
