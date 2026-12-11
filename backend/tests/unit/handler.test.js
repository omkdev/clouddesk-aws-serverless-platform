const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clouddesk-handler-'));
process.env.CLOUDDESK_DB_PATH = path.join(tmpDir, 'handler.db');
process.env.CLOUDDESK_UPLOADS_DIR = path.join(tmpDir, 'uploads');

const { handler } = require('../../src/handler');

before(async () => {
  // Warm the adapter (creates DB + seeds) via a health request.
  await handler({ rawPath: '/health', httpMethod: 'GET', headers: {} });
});

after(() => {
  // The SQLite database stays open for the lifetime of the adapter; on Windows
  // its files cannot be deleted while open, so cleanup is best-effort.
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* temp dir left for OS cleanup */ }
});

describe('Lambda handler adapter', () => {
  it('should return health check response', async () => {
    const response = await handler({ rawPath: '/health', httpMethod: 'GET', headers: {} });
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.success, true);
    assert.equal(body.message, 'CloudDesk API is running');
  });

  it('should return 401 for missing token on protected route', async () => {
    const response = await handler({ rawPath: '/tickets', httpMethod: 'GET', headers: {} });
    assert.equal(response.statusCode, 401);
    assert.equal(JSON.parse(response.body).success, false);
  });

  it('should handle OPTIONS request', async () => {
    const response = await handler({ rawPath: '/tickets', httpMethod: 'OPTIONS', headers: {} });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['Access-Control-Allow-Origin'], '*');
  });

  it('logs in a seeded user through the adapter', async () => {
    const response = await handler({
      rawPath: '/auth/login',
      httpMethod: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'agent@clouddesk.local', password: 'Agent123!' }),
    });
    assert.equal(response.statusCode, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.data.user.role, 'SUPPORT_AGENT');
  });
});
