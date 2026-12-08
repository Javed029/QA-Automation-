const assert = require('assert');
const http = require('http');
const app = require('../server/server');

async function runTests() {
  console.log('Testing Server API Endpoints & Route Handlers...');

  return new Promise((resolve, reject) => {
    // Spin up server on ephemeral port 0
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', async () => {
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        // Test 1: GET /api/health
        const healthRes = await fetch(`${baseUrl}/api/health`);
        assert.strictEqual(healthRes.status, 200);
        const healthData = await healthRes.json();
        assert.strictEqual(healthData.status, 'ok');
        assert(healthData.supportedFormats, 'Must return supportedFormats');
        assert(healthData.providers, 'Must return providers info');
        console.log('  ✓ GET /api/health returns 200 and system readiness info');

        // Test 2: GET /api/sample-demo
        const demoRes = await fetch(`${baseUrl}/api/sample-demo`);
        assert.strictEqual(demoRes.status, 200);
        const demoData = await demoRes.json();
        assert(demoData.script, 'Must return sample script');
        assert(demoData.report, 'Must return sample report');
        assert.strictEqual(demoData.report.assessment.overallAccuracyPercentage, 82);
        console.log('  ✓ GET /api/sample-demo returns 200 and complete demo dataset');

        // Test 3: GET /api/jobs/:jobId/status (nonexistent)
        const jobRes = await fetch(`${baseUrl}/api/jobs/nonexistent_job_123/status`);
        assert.strictEqual(jobRes.status, 404);
        const jobData = await jobRes.json();
        assert(jobData.error.includes('not found'));
        console.log('  ✓ GET /api/jobs/:id/status returns 404 for unknown job');

        // Test 4: Path traversal defense on /uploads/:filename
        const traversalRes = await fetch(`${baseUrl}/uploads/..%2F..%2Fetc%2Fpasswd`);
        assert(traversalRes.status === 400 || traversalRes.status === 404);
        console.log('  ✓ GET /uploads/:filename blocks path traversal attempts');

        // Test 5: POST /api/jobs/:jobId/retry for unknown job returns 404
        const retryRes = await fetch(`${baseUrl}/api/jobs/nonexistent_job_123/retry`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        assert.strictEqual(retryRes.status, 404);
        console.log('  ✓ POST /api/jobs/:id/retry returns 404 for unknown job');

        // Test 6: 404 handler for unknown API routes
        const unknownRes = await fetch(`${baseUrl}/api/v1/invalid-route`);
        assert.strictEqual(unknownRes.status, 404);
        console.log('  ✓ Unknown API routes return structured 404');

        server.close(() => {
          resolve(true);
        });
      } catch (err) {
        server.close(() => {
          reject(err);
        });
      }
    });
  });
}

module.exports = { runTests };
if (require.main === module) runTests();
