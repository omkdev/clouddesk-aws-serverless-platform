const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, seededUsers, createTicket, createUserViaAdmin, uniqueEmail, PASSWORD } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

describe('Manager workflow (Workflow D)', () => {
  it('views all team tickets and reassigns tickets', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});

    const all = await seeded.manager.client.call('GET', '/tickets?limit=100');
    assert.ok(all.body.data.tickets.some((t) => t.ticketId === ticket.ticketId));

    const reassigned = await seeded.manager.client.call('PUT', `/tickets/${ticket.ticketId}`, {
      assigneeId: seeded.agent2.user.userId,
    });
    assert.equal(reassigned.status, 200);
    assert.equal(reassigned.body.data.assigneeId, seeded.agent2.user.userId);

    const newAgentView = await seeded.agent2.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(newAgentView.status, 200);
    const oldAgentView = await seeded.agent.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(oldAgentView.status, 404);
  });

  it('dashboard shows agent workload and SLA data', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.manager.client.call('PUT', `/tickets/${ticket.ticketId}`, { assigneeId: seeded.agent.user.userId });

    const dash = await seeded.manager.client.call('GET', '/dashboard');
    assert.equal(dash.status, 200);
    assert.ok(dash.body.data.totalTickets >= 1);
    assert.ok(Array.isArray(dash.body.data.agentWorkload));
    const workload = dash.body.data.agentWorkload.find((a) => a.agentId === seeded.agent.user.userId);
    assert.ok(workload);
    assert.ok(workload.assigned >= 1);
    assert.equal(typeof dash.body.data.slaCompliancePct, 'number');
    assert.ok(dash.body.data.byPriority);
  });

  it('manager cannot create users or change settings (admin-only)', async () => {
    const create = await seeded.manager.client.call('POST', '/users', {
      name: 'Nope User', email: uniqueEmail('mgrnope'), password: PASSWORD, role: 'CUSTOMER',
    });
    assert.equal(create.status, 403);
    const settings = await seeded.manager.client.call('PUT', '/settings', { appName: 'Hijacked' });
    assert.equal(settings.status, 403);
  });
});

describe('Admin workflow (Workflow E)', () => {
  it('creates users of any role', async () => {
    const created = await createUserViaAdmin(seeded.admin.client, { role: 'SUPPORT_AGENT' });
    assert.equal(created.role, 'SUPPORT_AGENT');
    const login = await seeded.admin.client.call('GET', `/users/${created.userId}`);
    assert.equal(login.status, 200);
  });

  it('changes user roles with the dedicated endpoint and via update', async () => {
    const created = await createUserViaAdmin(seeded.admin.client, { role: 'CUSTOMER' });
    const viaEndpoint = await seeded.admin.client.call('PUT', `/users/${created.userId}/role`, { role: 'MANAGER' });
    assert.equal(viaEndpoint.status, 200);
    assert.equal(viaEndpoint.body.data.user.role, 'MANAGER');
    const viaUpdate = await seeded.admin.client.call('PUT', `/users/${created.userId}`, { role: 'SUPPORT_AGENT' });
    assert.equal(viaUpdate.status, 200);
    assert.equal(viaUpdate.body.data.user.role, 'SUPPORT_AGENT');
  });

  it('prevents removing the last active administrator', async () => {
    const { loginAs } = require('./helpers');
    const adminClient = seeded.admin.client;
    const adminId = seeded.admin.user.userId;
    const demote = await adminClient.call('PUT', `/users/${adminId}`, { role: 'CUSTOMER' });
    assert.equal(demote.status, 400);
    const deactivate = await adminClient.call('PUT', `/users/${adminId}`, { isActive: false });
    assert.equal(deactivate.status, 400);
    // With a second admin present, demotion is allowed (performed by the second admin,
    // since the first admin loses admin rights the moment it is demoted).
    const second = await createUserViaAdmin(adminClient, { role: 'ADMIN' });
    const secondAdmin = await loginAs(ctx.base, second.email, second.password);
    const demote2 = await secondAdmin.client.call('PUT', `/users/${adminId}`, { role: 'CUSTOMER' });
    assert.equal(demote2.status, 200);
    // Second admin is now the last admin and cannot be demoted by anyone.
    const demoteSecond = await secondAdmin.client.call('PUT', `/users/${second.userId}`, { role: 'CUSTOMER' });
    assert.equal(demoteSecond.status, 400);
    // Restore the original admin, then demote the second admin back to customer.
    const restore = await secondAdmin.client.call('PUT', `/users/${adminId}`, { role: 'ADMIN' });
    assert.equal(restore.status, 200);
    const cleanup = await adminClient.call('PUT', `/users/${second.userId}`, { role: 'CUSTOMER' });
    assert.equal(cleanup.status, 200);
  });

  it('lists and filters users; non-privileged roles are denied', async () => {
    const list = await seeded.admin.client.call('GET', '/users?limit=100');
    assert.equal(list.status, 200);
    assert.ok(list.body.data.users.length >= 6);
    const agentsOnly = await seeded.admin.client.call('GET', '/users?role=SUPPORT_AGENT');
    assert.ok(agentsOnly.body.data.users.every((u) => u.role === 'SUPPORT_AGENT'));
    const asCustomer = await seeded.customer.client.call('GET', '/users');
    assert.equal(asCustomer.status, 403);
    const asAgent = await seeded.agent.client.call('GET', '/users');
    assert.equal(asAgent.status, 403);
  });

  it('manages application settings and they affect new tickets', async () => {
    const beforeSettings = await seeded.admin.client.call('GET', '/settings');
    assert.ok(beforeSettings.body.data.settings.categories.includes('Technical'));

    const updated = await seeded.admin.client.call('PUT', '/settings', {
      categories: ['General', 'Technical', 'Billing', 'Account', 'Feature Request'],
      slaHours: { LOW: 100, MEDIUM: 24, HIGH: 8, URGENT: 2 },
    });
    assert.equal(updated.status, 200);
    assert.ok(updated.body.data.settings.categories.includes('Feature Request'));
    assert.equal(updated.body.data.settings.slaHours.URGENT, 2);

    const ticket = await createTicket(seeded.customer.client, { category: 'Feature Request', priority: 'URGENT' });
    const created = new Date(ticket.createdAt);
    const deadline = new Date(ticket.slaDeadline);
    const hours = (deadline - created) / 3600000;
    assert.ok(Math.abs(hours - 2) < 0.01, `expected ~2h SLA, got ${hours}`);

    // Invalid settings are rejected.
    const bad = await seeded.admin.client.call('PUT', '/settings', { categories: [] });
    assert.equal(bad.status, 400);
    const badSla = await seeded.admin.client.call('PUT', '/settings', { slaHours: { URGENT: -5 } });
    assert.equal(badSla.status, 400);
  });
});

describe('Dashboards', () => {
  it('customer dashboard only counts own tickets', async () => {
    await createTicket(seeded.customer.client);
    const dash = await seeded.customer.client.call('GET', '/dashboard');
    assert.equal(dash.body.data.role, 'CUSTOMER');
    const sum = Object.values(dash.body.data.byStatus).reduce((a, b) => a + b, 0);
    assert.equal(sum, dash.body.data.totalTickets);
    assert.ok(dash.body.data.totalTickets >= 1);
  });

  it('agent dashboard exposes assigned/unassigned/overdue/resolved stats', async () => {
    const dash = await seeded.agent.client.call('GET', '/dashboard');
    assert.equal(dash.body.data.role, 'SUPPORT_AGENT');
    assert.equal(typeof dash.body.data.assignedTickets, 'number');
    assert.equal(typeof dash.body.data.unassignedTickets, 'number');
    assert.equal(typeof dash.body.data.myResolved, 'number');
  });

  it('admin dashboard exposes user and ticket distribution', async () => {
    const dash = await seeded.admin.client.call('GET', '/dashboard');
    assert.equal(dash.body.data.role, 'ADMIN');
    assert.ok(dash.body.data.totalUsers >= 6);
    assert.ok(dash.body.data.activeUsers >= 6);
    assert.ok(dash.body.data.usersByRole.ADMIN >= 1);
    assert.ok(Array.isArray(dash.body.data.recentActivity));
  });
});

describe('Reports and analytics', () => {
  it('manager can view reports with real aggregates', async () => {
    const ticket = await createTicket(seeded.customer.client, { priority: 'HIGH', category: 'Billing' });
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'RESOLVED' });

    const reports = await seeded.manager.client.call('GET', '/reports');
    assert.equal(reports.status, 200);
    const data = reports.body.data;
    assert.ok(data.summary.totalTickets >= 1);
    assert.ok(data.summary.resolvedCount >= 1);
    assert.equal(typeof data.summary.avgResolutionHours, 'number');
    assert.equal(typeof data.summary.slaCompliancePct, 'number');
    assert.ok(data.byStatus.RESOLVED >= 1);
    assert.ok(data.byPriority.HIGH >= 1);
    assert.ok(data.createdOverTime.length >= 1);
    const perf = data.agentPerformance.find((a) => a.agentName);
    assert.ok(perf);
  });

  it('report filters narrow the dataset', async () => {
    await createTicket(seeded.customer.client, { title: 'Billing report probe', category: 'Billing' });
    const all = await seeded.manager.client.call('GET', '/reports');
    const billingOnly = await seeded.manager.client.call('GET', '/reports?category=Billing');
    assert.ok(billingOnly.body.data.summary.totalTickets <= all.body.data.summary.totalTickets);
    assert.ok(billingOnly.body.data.summary.totalTickets >= 1);
    assert.equal(billingOnly.body.data.byCategory.Technical || 0, 0);

    const future = await seeded.manager.client.call('GET', '/reports?from=2999-01-01');
    assert.equal(future.body.data.summary.totalTickets, 0);
  });

  it('exports a CSV report', async () => {
    const res = await seeded.manager.client.call('GET', '/reports/export.csv');
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type').includes('text/csv'));
    assert.ok(res.text.startsWith('Ticket ID,Title,Category'));
    assert.ok(res.text.includes('Technical') || res.text.includes('Billing'));
  });

  it('customers and agents cannot access reports', async () => {
    assert.equal((await seeded.customer.client.call('GET', '/reports')).status, 403);
    assert.equal((await seeded.agent.client.call('GET', '/reports')).status, 403);
    assert.equal((await seeded.customer.client.call('GET', '/reports/export.csv')).status, 403);
  });
});
