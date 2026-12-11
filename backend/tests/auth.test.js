const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, makeClient, uniqueEmail, PASSWORD, seededUsers } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

describe('Authentication', () => {
  it('registers a new customer and returns a session (Workflow A, part 1)', async () => {
    const client = makeClient(ctx.base);
    const email = uniqueEmail('newcustomer');
    const r = await client.register({ name: 'New Customer', email, password: PASSWORD });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.user.role, 'CUSTOMER');
    assert.ok(r.body.data.token);
    const me = await client.call('GET', '/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, email);
  });

  it('ignores a client-supplied role on registration (no privilege escalation)', async () => {
    const client = makeClient(ctx.base);
    const r = await client.register({ name: 'Sneaky User', email: uniqueEmail('sneaky'), password: PASSWORD, role: 'ADMIN' });
    assert.equal(r.status, 201);
    assert.equal(r.body.data.user.role, 'CUSTOMER');
  });

  it('rejects duplicate registration with 409', async () => {
    const client = makeClient(ctx.base);
    const email = uniqueEmail('dup');
    const first = await client.register({ name: 'Dup User', email, password: PASSWORD });
    assert.equal(first.status, 201);
    const second = await makeClient(ctx.base).register({ name: 'Dup User', email, password: PASSWORD });
    assert.equal(second.status, 409);
  });

  it('rejects weak passwords and invalid emails on registration', async () => {
    const client = makeClient(ctx.base);
    const weak = await client.call('POST', '/auth/register', { name: 'Weak Pass', email: uniqueEmail('weak'), password: 'abc' });
    assert.equal(weak.status, 400);
    const noNumber = await client.call('POST', '/auth/register', { name: 'No Number', email: uniqueEmail('nonum'), password: 'onlyletters' });
    assert.equal(noNumber.status, 400);
    const badEmail = await client.call('POST', '/auth/register', { name: 'Bad Email', email: 'not-an-email', password: PASSWORD });
    assert.equal(badEmail.status, 400);
  });

  it('logs in with the correct password and establishes a persistent session', async () => {
    const client = makeClient(ctx.base);
    const r = await client.login('customer@clouddesk.local', 'Customer123!');
    assert.equal(r.status, 200);
    assert.equal(r.body.data.user.role, 'CUSTOMER');
    // Session persistence: a brand-new client holding only the token can call /auth/me.
    const token = r.body.data.token;
    const resumed = makeClient(ctx.base);
    resumed.setToken(token);
    const me = await resumed.call('GET', '/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, 'customer@clouddesk.local');
  });

  it('also accepts the httpOnly session cookie', async () => {
    const res = await fetch(`${ctx.base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'customer@clouddesk.local', password: 'Customer123!' }),
    });
    const cookie = res.headers.get('set-cookie');
    assert.ok(cookie && cookie.includes('clouddesk_session='));
    assert.ok(cookie.includes('HttpOnly'));
    const meRes = await fetch(`${ctx.base}/auth/me`, { headers: { Cookie: cookie.split(';')[0] } });
    assert.equal(meRes.status, 200);
  });

  it('rejects login with an incorrect password', async () => {
    const r = await makeClient(ctx.base).login('customer@clouddesk.local', 'WrongPass123');
    assert.equal(r.status, 401);
    assert.equal(r.body.success, false);
  });

  it('rejects unknown accounts with a generic error', async () => {
    const r = await makeClient(ctx.base).login('nobody@test.local', PASSWORD);
    assert.equal(r.status, 401);
  });

  it('protects routes without a session (401)', async () => {
    const client = makeClient(ctx.base);
    for (const path of ['/tickets', '/dashboard', '/notifications', '/users', '/settings', '/reports', '/activity']) {
      const r = await client.call('GET', path);
      assert.equal(r.status, 401, `${path} should require auth`);
    }
  });

  it('logout invalidates the session (Workflow H)', async () => {
    const client = makeClient(ctx.base);
    const login = await client.login('customer@clouddesk.local', 'Customer123!');
    assert.equal(login.status, 200);
    const token = client.getToken();
    const out = await client.call('POST', '/auth/logout', {});
    assert.equal(out.status, 200);
    const me = await client.call('GET', '/auth/me', undefined, { token });
    assert.equal(me.status, 401);
    // User can log in again afterwards.
    const again = await client.login('customer@clouddesk.local', 'Customer123!');
    assert.equal(again.status, 200);
  });

  it('blocks login for deactivated accounts', async () => {
    const adminClient = seeded.admin.client;
    const created = await adminClient.call('POST', '/users', {
      name: 'To Deactivate', email: uniqueEmail('deact'), password: PASSWORD, role: 'CUSTOMER',
    });
    assert.equal(created.status, 201);
    const targetId = created.body.data.user.userId;
    const updated = await adminClient.call('PUT', `/users/${targetId}`, { isActive: false });
    assert.equal(updated.status, 200);
    const login = await makeClient(ctx.base).login(created.body.data.user.email, PASSWORD);
    assert.equal(login.status, 403);
  });

  it('updates profile name and changes password', async () => {
    const email = uniqueEmail('profile');
    const client = makeClient(ctx.base);
    await client.register({ name: 'Profile User', email, password: PASSWORD });
    const updated = await client.call('PUT', '/auth/profile', { name: 'Renamed User' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.user.name, 'Renamed User');

    const wrongCurrent = await client.call('POST', '/auth/change-password', { currentPassword: 'nope1234', newPassword: 'Newpass123' });
    assert.equal(wrongCurrent.status, 401);

    const changed = await client.call('POST', '/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Newpass123' });
    assert.equal(changed.status, 200);

    const relogin = await makeClient(ctx.base).login(email, 'Newpass123');
    assert.equal(relogin.status, 200);
    const oldLogin = await makeClient(ctx.base).login(email, PASSWORD);
    assert.equal(oldLogin.status, 401);
  });

  it('completes the forgot/reset password flow in local dev mode', async () => {
    const email = uniqueEmail('forgot');
    const client = makeClient(ctx.base);
    await client.register({ name: 'Forgot User', email, password: PASSWORD });

    const forgot = await makeClient(ctx.base).call('POST', '/auth/forgot-password', { email });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.body.data.resetToken, 'local dev mode returns the reset token');

    const reset = await makeClient(ctx.base).call('POST', '/auth/reset-password', {
      token: forgot.body.data.resetToken, password: 'Resetpass123',
    });
    assert.equal(reset.status, 200);

    const relogin = await makeClient(ctx.base).login(email, 'Resetpass123');
    assert.equal(relogin.status, 200);

    // Token cannot be reused.
    const reuse = await makeClient(ctx.base).call('POST', '/auth/reset-password', {
      token: forgot.body.data.resetToken, password: 'Another123',
    });
    assert.equal(reuse.status, 400);
  });
});
