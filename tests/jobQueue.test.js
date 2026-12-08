const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { JobQueue } = require('../server/jobQueue');

async function runTests() {
  console.log('Testing Job Queue Persistence & Life Cycle...');

  const tempStore = path.join(__dirname, 'temp_jobs_test.json');
  if (fs.existsSync(tempStore)) fs.unlinkSync(tempStore);

  const queue = new JobQueue({ storagePath: tempStore });

  // Test 1: Create Job
  const job = queue.createJob({
    videoOriginalName: 'test_product_video.mp4',
    videoUrl: '/uploads/test_product_video.mp4',
    scriptText: 'Test script text',
  });
  assert(job.id.startsWith('job_'));
  assert.strictEqual(job.status, 'pending');
  assert(fs.existsSync(tempStore), 'Job state must be persisted to disk');
  console.log('  ✓ createJob creates unique ID and writes to persistent storage');

  // Test 2: Progress Updates
  queue.updateProgress(job.id, { step: 'dsp', progress: 25, message: 'Processing audio DSP...' });
  const updatedJob = queue.getJob(job.id);
  assert.strictEqual(updatedJob.status, 'processing');
  assert.strictEqual(updatedJob.progress, 25);
  console.log('  ✓ updateProgress persists step and progress percentage');

  // Test 3: Recovery After Restart
  const queue2 = new JobQueue({ storagePath: tempStore });
  const recoveredJob = queue2.getJob(job.id);
  assert.strictEqual(recoveredJob.status, 'interrupted');
  assert(recoveredJob.message.includes('interrupted'));
  console.log('  ✓ Server restart recovers in-flight jobs and marks them as interrupted/retryable');

  // Test 4: Complete Job
  queue2.completeJob(job.id, { score: 95, verdict: 'Approved' });
  const completedJob = queue2.getJob(job.id);
  assert.strictEqual(completedJob.status, 'completed');
  assert.strictEqual(completedJob.progress, 100);
  console.log('  ✓ completeJob marks job as completed with report');

  // Cleanup
  queue.destroy();
  queue2.destroy();
  if (fs.existsSync(tempStore)) fs.unlinkSync(tempStore);

  return true;
}

module.exports = { runTests };
if (require.main === module) runTests();
