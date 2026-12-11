const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, seededUsers, createTicket, makeClient, uniqueEmail, PASSWORD } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

describe('End-to-end acceptance workflows', () => {
  it('Workflow A: Customer registers, logs in, creates ticket, views ticket', async () => {
    const email = uniqueEmail('wfA');
    const client = makeClient(ctx.base);
    const reg = await client.register({ name: 'Workflow A User', email, password: PASSWORD });
    assert.equal(reg.status, 201);

    const fresh = makeClient(ctx.base);
    const login = await fresh.login(email, PASSWORD);
    assert.equal(login.status, 200);

    const ticket = await createTicket(fresh);
    const viewed = await fresh.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(viewed.status, 200);
    assert.equal(viewed.body.data.title, 'Printer is not working');
  });

  it('Workflow B: Agent sees unassigned ticket, claims, updates status, replies', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Workflow B ticket' });
    const unassigned = await seeded.agent.client.call('GET', '/tickets?scope=unassigned&limit=100');
    assert.ok(unassigned.body.data.tickets.some((t) => t.ticketId === ticket.ticketId));

    const claimed = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    assert.equal(claimed.status, 200);

    const updated = await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'IN_PROGRESS' });
    assert.equal(updated.status, 200);

    const reply = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'We are working on your issue now.',
    });
    assert.equal(reply.status, 201);
  });

  it('Workflow C: Customer sees agent reply, responds, agent receives notification', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Workflow C ticket' });
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'Please check the cable connection.' });

    const customerView = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(customerView.body.data.comments.some((c) => c.content.includes('cable')));

    const agentBefore = await seeded.agent.client.call('GET', '/notifications/unread-count');
    await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'I checked, still not working.' });
    const agentAfter = await seeded.agent.client.call('GET', '/notifications/unread-count');
    assert.ok(agentAfter.body.data.unreadCount > agentBefore.body.data.unreadCount);
  });

  it('Workflow D: Manager views tickets, reassigns, checks workload and reports', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Workflow D ticket' });
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});

    const all = await seeded.manager.client.call('GET', '/tickets?limit=100');
    assert.ok(all.body.data.tickets.some((t) => t.ticketId === ticket.ticketId));

    const reassigned = await seeded.manager.client.call('PUT', `/tickets/${ticket.ticketId}`, {
      assigneeId: seeded.agent2.user.userId,
    });
    assert.equal(reassigned.status, 200);
    assert.equal(reassigned.body.data.assigneeId, seeded.agent2.user.userId);

    const dash = await seeded.manager.client.call('GET', '/dashboard');
    const workload = dash.body.data.agentWorkload.find((a) => a.agentId === seeded.agent2.user.userId);
    assert.ok(workload && workload.assigned >= 1);

    const reports = await seeded.manager.client.call('GET', '/reports');
    assert.equal(reports.status, 200);
    assert.ok(reports.body.data.agentPerformance.length >= 1);
  });

  it('Workflow E: Admin creates agent account, changes role, manages settings', async () => {
    const email = uniqueEmail('wfE');
    const created = await seeded.admin.client.call('POST', '/users', {
      name: 'Workflow E Agent', email, password: PASSWORD, role: 'SUPPORT_AGENT',
    });
    assert.equal(created.status, 201);
    const userId = created.body.data.user.userId;

    const roleChange = await seeded.admin.client.call('PUT', `/users/${userId}/role`, { role: 'MANAGER' });
    assert.equal(roleChange.status, 200);
    assert.equal(roleChange.body.data.user.role, 'MANAGER');

    const settings = await seeded.admin.client.call('PUT', '/settings', { appName: 'CloudDesk' });
    assert.equal(settings.status, 200);
  });

  it('Workflow F: Customer A ticket is inaccessible to Customer B', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Workflow F private ticket' });
    const attempt = await seeded.customer2.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(attempt.status, 404);
  });

  it('Workflow G: Agent internal note is invisible to the customer', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Workflow G ticket' });
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'WORKFLOW_G_SECRET', isInternal: true,
    });
    const view = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(!view.body.data.comments.some((c) => c.content.includes('WORKFLOW_G_SECRET')));
  });

  it('Workflow H: Logout blocks protected pages; login again restores access', async () => {
    const client = makeClient(ctx.base);
    const login = await client.login(seeded.customer.user.email, 'Customer123!');
    assert.equal(login.status, 200);
    const token = client.getToken();

    assert.equal((await client.call('GET', '/tickets')).status, 200);
    await client.call('POST', '/auth/logout', {});
    assert.equal((await client.call('GET', '/tickets', undefined, { token })).status, 401);
    assert.equal((await client.call('GET', '/dashboard', undefined, { token })).status, 401);

    const relogin = await client.login(seeded.customer.user.email, 'Customer123!');
    assert.equal(relogin.status, 200);
    assert.equal((await client.call('GET', '/tickets')).status, 200);
  });
});
