const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store, seedIfEmpty } = require('../src/db');
const { createApp } = require('../src/app');
const { createHttpServer } = require('../src/server');

let counter = 0;

async function startTestServer({ seed = true, keepDir = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clouddesk-test-'));
  const dbPath = path.join(dir, 'test.db');
  const uploadsDir = path.join(dir, 'uploads');
  const store = new Store(dbPath);
  if (seed) seedIfEmpty(store);
  const app = createApp({ store, uploadsDir, devResetCode: true });
  const server = createHttpServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api`;

  async function close() {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    if (!keepDir) fs.rmSync(dir, { recursive: true, force: true });
  }

  return { base, store, dbPath, uploadsDir, dir, close, server, app };
}

function makeClient(base) {
  let token = null;

  async function call(method, urlPath, body, opts = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token !== undefined) {
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    } else if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(base + urlPath, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* non-JSON */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  return {
    call,
    setToken(t) { token = t; },
    getToken() { return token; },
    async login(email, password) {
      const r = await call('POST', '/auth/login', { email, password });
      if (r.status === 200 && r.body && r.body.data) token = r.body.data.token;
      return r;
    },
    async register(payload) {
      const r = await call('POST', '/auth/register', payload);
      if (r.status === 201 && r.body && r.body.data) token = r.body.data.token;
      return r;
    },
  };
}

function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}${Date.now()}x${counter}@test.local`;
}

const PASSWORD = 'Testpass123';

async function createUserViaAdmin(adminClient, { role = 'CUSTOMER', password = PASSWORD } = {}) {
  const email = uniqueEmail(role.toLowerCase());
  const r = await adminClient.call('POST', '/users', {
    name: `Test ${role} ${counter + 1}`,
    email,
    password,
    role,
  });
  if (r.status !== 201) throw new Error(`Failed to create ${role}: ${r.text}`);
  return { ...r.body.data.user, password };
}

async function loginAs(base, email, password) {
  const client = makeClient(base);
  const r = await client.login(email, password);
  if (r.status !== 200) throw new Error(`Login failed for ${email}: ${r.text}`);
  return { client, user: r.body.data.user, token: r.body.data.token };
}

async function seededUsers(base) {
  const admin = await loginAs(base, 'admin@clouddesk.local', 'Admin123!');
  const manager = await loginAs(base, 'manager@clouddesk.local', 'Manager123!');
  const agent = await loginAs(base, 'agent@clouddesk.local', 'Agent123!');
  const agent2 = await loginAs(base, 'agent2@clouddesk.local', 'Agent123!');
  const customer = await loginAs(base, 'customer@clouddesk.local', 'Customer123!');
  const customer2 = await loginAs(base, 'customer2@clouddesk.local', 'Customer123!');
  return { admin, manager, agent, agent2, customer, customer2 };
}

async function createTicket(customerClient, overrides = {}) {
  const payload = {
    title: 'Printer is not working',
    description: 'The office printer on floor 3 stopped responding this morning and shows an error light.',
    category: 'Technical',
    priority: 'MEDIUM',
    ...overrides,
  };
  const r = await customerClient.call('POST', '/tickets', payload);
  if (r.status !== 201) throw new Error(`Ticket creation failed: ${r.text}`);
  return r.body.data;
}

module.exports = {
  startTestServer,
  makeClient,
  uniqueEmail,
  PASSWORD,
  createUserViaAdmin,
  loginAs,
  seededUsers,
  createTicket,
};
