const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, seedIfEmpty } = require('../src/db');
const { createApp } = require('../src/app');
const { createHttpServer } = require('../src/server');
const { makeClient, PASSWORD, uniqueEmail } = require('./helpers');

async function boot(dbPath, uploadsDir) {
  const store = new Store(dbPath);
  seedIfEmpty(store);
  const app = createApp({ store, uploadsDir, devResetCode: true });
  const server = createHttpServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { store, server, base: `http://127.0.0.1:${server.address().port}/api` };
}

async function shutdown({ store, server }) {
  await new Promise((resolve) => server.close(resolve));
  store.close();
}

describe('Data persistence', () => {
  it('data survives a full server restart (same SQLite file)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clouddesk-persist-'));
    const dbPath = path.join(dir, 'persist.db');
    const uploadsDir = path.join(dir, 'uploads');
    const email = uniqueEmail('persist');

    try {
      // First boot: register a user, create a ticket, add an attachment.
      const first = await boot(dbPath, uploadsDir);
      const customer = makeClient(first.base);
      const reg = await customer.register({ name: 'Persist User', email, password: PASSWORD });
      assert.equal(reg.status, 201);

      const created = await customer.call('POST', '/tickets', {
        title: 'Persistence verification ticket',
        description: 'This ticket must survive a server restart completely intact.',
        category: 'General', priority: 'LOW',
      });
      assert.equal(created.status, 201);
      const ticketId = created.body.data.ticketId;

      const upload = await customer.call('POST', `/tickets/${ticketId}/attachments`, {
        fileName: 'persist.txt', contentType: 'text/plain',
        dataBase64: Buffer.from('persisted file contents').toString('base64'),
      });
      assert.equal(upload.status, 201);
      const attachmentId = upload.body.data.attachmentId;
      await shutdown(first);

      // Second boot on the same DB file: same user can log in, ticket + file intact.
      const second = await boot(dbPath, uploadsDir);
      try {
        const relogin = makeClient(second.base);
        const login = await relogin.login(email, PASSWORD);
        assert.equal(login.status, 200);

        const viewed = await relogin.call('GET', `/tickets/${ticketId}`);
        assert.equal(viewed.status, 200);
        assert.equal(viewed.body.data.title, 'Persistence verification ticket');
        assert.ok(viewed.body.data.attachments.some((a) => a.attachmentId === attachmentId));

        const download = await fetch(`${second.base}/attachments/${attachmentId}/download`, {
          headers: { Authorization: `Bearer ${relogin.getToken()}` },
        });
        assert.equal(download.status, 200);
        assert.equal(await download.text(), 'persisted file contents');

        // Seeded accounts also still work after restart.
        const adminLogin = await makeClient(second.base).login('admin@clouddesk.local', 'Admin123!');
        assert.equal(adminLogin.status, 200);
      } finally {
        await shutdown(second);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
