const { EventEmitter } = require('events');

/**
 * Phase 2.4: Asynchronous Task Queue & Server-Sent Events (SSE) Streaming Engine
 * Enables long-form video processing (5m - 60m+) without HTTP connection timeouts.
 */

class JobQueue extends EventEmitter {
  constructor() {
    super();
    this.jobs = new Map();

    // Auto-clean old jobs older than 3 hours
    setInterval(() => {
      const now = Date.now();
      for (const [id, job] of this.jobs.entries()) {
        if (job.completedAt && now - job.completedAt > 3 * 3600 * 1000) {
          this.jobs.delete(id);
        }
      }
    }, 15 * 60 * 1000);
  }

  createJob({ videoOriginalName, videoUrl, scriptText, model, strictness }) {
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const job = {
      id: jobId,
      status: 'pending', // pending | processing | completed | failed
      step: 'init',
      progress: 0,
      message: 'Job queued for verification...',
      videoOriginalName,
      videoUrl,
      scriptText,
      model,
      strictness,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      report: null,
      error: null,
      clients: new Set(),
      events: [],
    };

    this.jobs.set(jobId, job);
    return job;
  }

  getJob(jobId) {
    return this.jobs.get(jobId);
  }

  updateProgress(jobId, { step, progress, message, stageData = null }) {
    const job = this.jobs.get(jobId);
    if (!job) return;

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
  }

  completeJob(jobId, report) {
    const job = this.jobs.get(jobId);
    if (!job) return;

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

    // Close client connections after sending completion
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
      timestamp: new Date().toISOString(),
    };

    job.events.push(eventPayload);
    this.broadcast(job, eventPayload);

    setTimeout(() => {
      job.clients.forEach((clientRes) => {
        try {
          clientRes.end();
        } catch (e) {}
      });
      job.clients.clear();
    }, 1000);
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
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    // Set Server-Sent Events headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    res.write(': connected\n\n');

    // Flush current state to new subscriber
    const currentState = {
      type: job.status === 'completed' ? 'complete' : job.status === 'failed' ? 'error' : 'progress',
      jobId: job.id,
      status: job.status,
      step: job.step,
      progress: job.progress,
      message: job.message,
      report: job.report,
      videoUrl: job.videoUrl,
      scriptText: job.scriptText,
      error: job.error,
      timestamp: new Date().toISOString(),
    };

    res.write(`data: ${JSON.stringify(currentState)}\n\n`);

    if (job.status === 'completed' || job.status === 'failed') {
      res.end();
      return;
    }

    job.clients.add(res);

    req.on('close', () => {
      job.clients.delete(res);
    });
  }
}

const globalJobQueue = new JobQueue();

module.exports = {
  JobQueue,
  jobQueue: globalJobQueue,
};
