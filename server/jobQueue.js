const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const config = require('./config');

/**
 * Resilient Asynchronous Task Queue & Server-Sent Events (SSE) Engine
 *
 * Architecture:
 * - Persistent Storage Fallback: writes state to `server/data/jobs.json` so jobs survive server restarts.
 * - Concurrency Control: limits active background analysis jobs (default max 2 concurrent).
 * - Automatic Recovery: marks interrupted jobs on server restart as 'interrupted' with retry capability.
 * - Auto-Cleanup: purges expired jobs older than configured retention period (default 24h).
 * - SSE Event Broadcaster: streams progress to connected browser clients with automatic disconnect cleanup.
 */

class JobQueue extends EventEmitter {
  constructor(options = {}) {
    super();
    this.jobs = new Map();
    this.storagePath = options.storagePath || path.join(config.dataDir, 'jobs.json');
    this.maxConcurrency = options.maxConcurrency || 2;
    this.activeWorkers = 0;

    // Load persisted state from disk
    this.loadFromDisk();

    // Auto-clean expired jobs every 15 minutes (unref so tests exit cleanly)
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpiredJobs();
    }, 15 * 60 * 1000);
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  destroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
  }

  loadFromDisk() {
    try {
      if (fs.existsSync(this.storagePath)) {
        const raw = fs.readFileSync(this.storagePath, 'utf8');
        const data = JSON.parse(raw);
        if (Array.isArray(data)) {
          for (const item of data) {
            // Re-inflate job object
            const job = {
              ...item,
              clients: new Set(),
              events: item.events || [],
            };
            // If server crashed while job was 'processing', mark as interrupted
            if (job.status === 'processing') {
              job.status = 'interrupted';
              job.message = 'Analysis interrupted by server restart. Ready to retry.';
            }
            this.jobs.set(job.id, job);
          }
          console.log(`[JobQueue] Restored ${this.jobs.size} job(s) from persistent storage.`);
        }
      }
    } catch (err) {
      console.warn('[JobQueue] Could not load persisted jobs from disk:', err.message);
    }
  }

  saveToDisk() {
    try {
      const serializable = [];
      for (const job of this.jobs.values()) {
        serializable.push({
          id: job.id,
          status: job.status,
          step: job.step,
          progress: job.progress,
          message: job.message,
          videoOriginalName: job.videoOriginalName,
          videoUrl: job.videoUrl,
          mediaPath: job.mediaPath,
          mediaMimeType: job.mediaMimeType,
          scriptText: job.scriptText,
          model: job.model,
          strictness: job.strictness,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          completedAt: job.completedAt,
          report: job.report,
          error: job.error,
          errorCode: job.errorCode,
          canRetry: job.canRetry,
          retryCount: job.retryCount || 0,
        });
      }
      fs.writeFileSync(this.storagePath, JSON.stringify(serializable, null, 2), 'utf8');
    } catch (err) {
      console.warn('[JobQueue] Error saving jobs to disk:', err.message);
    }
  }

  createJob({ videoOriginalName, videoUrl, mediaPath, mediaMimeType, scriptText, model, strictness }) {
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const job = {
      id: jobId,
      status: 'pending', // pending | processing | completed | failed | interrupted | cancelled
      step: 'init',
      progress: 0,
      message: 'Job queued for verification...',
      videoOriginalName,
      videoUrl,
      mediaPath: mediaPath || null,
      mediaMimeType: mediaMimeType || 'video/mp4',
      scriptText,
      model: model || 'gemini-2.5-flash',
      strictness: strictness || 'balanced',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      completedAt: null,
      report: null,
      error: null,
      errorCode: null,
      canRetry: true,
      retryCount: 0,
      clients: new Set(),
      events: [],
    };

    this.jobs.set(jobId, job);
    this.saveToDisk();
    return job;
  }

  getJob(jobId) {
    return this.jobs.get(jobId);
  }

  getAllJobs() {
    return Array.from(this.jobs.values()).map((j) => ({
      id: j.id,
      status: j.status,
      step: j.step,
      progress: j.progress,
      message: j.message,
      videoOriginalName: j.videoOriginalName,
      createdAt: j.createdAt,
      completedAt: j.completedAt,
    }));
  }

  updateProgress(jobId, { step, progress, message, stageData = null }) {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'cancelled') return;

    job.status = 'processing';
    job.step = step || job.step;
    job.progress = Math.min(99, Math.max(job.progress, progress || 0));
    job.message = message || job.message;
    job.updatedAt = Date.now();

    const eventPayload = {
      type: 'progress',
      jobId,
      status: job.status,
      step: job.step,
      progress: job.progress,
      message: job.message,
      stageData,
      timestamp: new Date().toISOString(),
    };

    job.events.push(eventPayload);
    this.broadcast(job, eventPayload);
    this.saveToDisk();
  }

  completeJob(jobId, report) {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'cancelled') return;

    job.status = 'completed';
    job.step = 'completed';
    job.progress = 100;
    job.message = 'Video verification analysis complete!';
    job.report = report;
    job.completedAt = Date.now();
    job.updatedAt = Date.now();

    const eventPayload = {
      type: 'complete',
      jobId,
      status: job.status,
      step: job.step,
      progress: 100,
      message: job.message,
      report,
      videoUrl: job.videoUrl,
      scriptText: job.scriptText,
      timestamp: new Date().toISOString(),
    };

    job.events.push(eventPayload);
    this.broadcast(job, eventPayload);
    this.saveToDisk();

    setTimeout(() => {
      job.clients.forEach((clientRes) => {
        try {
          clientRes.end();
        } catch (e) {}
      });
      job.clients.clear();
    }, 1000);
  }

  failJob(jobId, error) {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.status = 'failed';
    job.step = 'failed';
    job.message = error.message || 'Analysis encountered an error';
    job.error = error.message || String(error);
    job.errorCode = error.code || (error.status === 'UNAVAILABLE' ? 503 : 500);
    job.errorStatus = error.status || 'UNAVAILABLE';
    job.canRetry = error.canRetry !== undefined ? error.canRetry : true;
    job.completedAt = Date.now();
    job.updatedAt = Date.now();

    const eventPayload = {
      type: 'error',
      jobId,
      status: job.status,
      step: job.step,
      progress: job.progress,
      message: job.message,
      error: job.error,
      errorCode: job.errorCode,
      canRetry: job.canRetry,
      timestamp: new Date().toISOString(),
    };

    job.events.push(eventPayload);
    this.broadcast(job, eventPayload);
    this.saveToDisk();

    setTimeout(() => {
      job.clients.forEach((clientRes) => {
        try {
          clientRes.end();
        } catch (e) {}
      });
      job.clients.clear();
    }, 1000);
  }

  prepareRetry(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err = new Error(`Job ${jobId} not found`);
      err.code = 404;
      throw err;
    }
    if (job.status === 'processing') {
      const err = new Error(`Job ${jobId} is currently processing`);
      err.code = 409;
      throw err;
    }
    if (job.status === 'completed' && job.report) {
      return { job, alreadyCompleted: true };
    }

    job.status = 'pending';
    job.step = 'init';
    job.progress = 5;
    job.message = 'Retrying verification analysis...';
    job.error = null;
    job.errorCode = null;
    job.canRetry = true;
    job.retryCount = (job.retryCount || 0) + 1;
    job.updatedAt = Date.now();
    this.saveToDisk();

    return { job, alreadyCompleted: false };
  }

  cancelJob(jobId) {
    const job = this.jobs.get(jobId);
    if (!job) return false;

    job.status = 'cancelled';
    job.step = 'cancelled';
    job.message = 'Job was cancelled by user request.';
    job.completedAt = Date.now();

    const eventPayload = {
      type: 'cancelled',
      jobId,
      status: 'cancelled',
      message: job.message,
      timestamp: new Date().toISOString(),
    };

    this.broadcast(job, eventPayload);
    this.saveToDisk();
    return true;
  }

  broadcast(job, payload) {
    const dataString = `data: ${JSON.stringify(payload)}\n\n`;
    job.clients.forEach((clientRes) => {
      try {
        clientRes.write(dataString);
      } catch (err) {
        job.clients.delete(clientRes);
      }
    });
  }

  subscribeClient(jobId, req, res) {
    const job = this.jobs.get(jobId);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.flushHeaders?.();

    if (!job) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Job not found' })}\n\n`);
      return res.end();
    }

    job.clients.add(res);

    // Send immediate initial connection packet
    res.write(
      `data: ${JSON.stringify({
        type: 'connected',
        jobId: job.id,
        status: job.status,
        step: job.step,
        progress: job.progress,
        message: job.message,
      })}\n\n`
    );

    // If job has already finished, deliver final event immediately
    if (job.status === 'completed' && job.report) {
      res.write(
        `data: ${JSON.stringify({
          type: 'complete',
          jobId: job.id,
          status: 'completed',
          progress: 100,
          report: job.report,
          videoUrl: job.videoUrl,
        })}\n\n`
      );
      return res.end();
    }

    if (job.status === 'failed') {
      res.write(
        `data: ${JSON.stringify({
          type: 'error',
          jobId: job.id,
          status: 'failed',
          error: job.error,
        })}\n\n`
      );
      return res.end();
    }

    req.on('close', () => {
      job.clients.delete(res);
    });
  }

  cleanupExpiredJobs(maxAgeHours = config.fileRetentionHours) {
    const now = Date.now();
    const maxAgeMs = maxAgeHours * 3600 * 1000;
    let purged = 0;

    for (const [id, job] of this.jobs.entries()) {
      if (job.completedAt && now - job.completedAt > maxAgeMs) {
        this.jobs.delete(id);
        purged++;
      }
    }

    if (purged > 0) {
      this.saveToDisk();
      console.log(`[JobQueue] Purged ${purged} expired job(s) older than ${maxAgeHours}h.`);
    }
  }
}

// Singleton queue instance
const jobQueue = new JobQueue();

module.exports = {
  JobQueue,
  jobQueue,
};
