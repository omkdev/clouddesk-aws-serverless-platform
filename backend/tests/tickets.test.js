const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, uniqueEmail, PASSWORD, seededUsers, createUserViaAdmin, createTicket } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

describe('Customer tickets', () => {
  it('creates a ticket with computed SLA deadline (Workflow A)', async () => {
    const ticket = await createTicket(seeded.customer.client, { priority: 'HIGH' });
    assert.equal(ticket.status, 'OPEN');
    assert.equal(ticket.customerId, seeded.customer.user.userId);
    assert.equal(ticket.assigneeId, null);
    assert.ok(ticket.slaDeadline);
    assert.ok(new Date(ticket.slaDeadline) > new Date());
    const viewed = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(viewed.status, 200);
    assert.equal(viewed.body.data.ticketId, ticket.ticketId);
  });

  it('validates ticket creation input', async () => {
    const shortTitle = await seeded.customer.client.call('POST', '/tickets', {
      title: 'ab', description: 'A sufficiently long description for validation', priority: 'LOW',
    });
    assert.equal(shortTitle.status, 400);
    const shortDesc = await seeded.customer.client.call('POST', '/tickets', {
      title: 'Valid title here', description: 'too short', priority: 'LOW',
    });
    assert.equal(shortDesc.status, 400);
    const badPriority = await seeded.customer.client.call('POST', '/tickets', {
      title: 'Valid title here', description: 'A sufficiently long description for validation', priority: 'MEGA',
    });
    assert.equal(badPriority.status, 400);
    const badCategory = await seeded.customer.client.call('POST', '/tickets', {
      title: 'Valid title here', description: 'A sufficiently long description for validation', category: 'Nope', priority: 'LOW',
    });
    assert.equal(badCategory.status, 400);
  });

  it('only customers can create tickets', async () => {
    const payload = { title: 'Agent ticket attempt', description: 'Agents should not be able to create tickets here', priority: 'LOW' };
    const asAgent = await seeded.agent.client.call('POST', '/tickets', payload);
    assert.equal(asAgent.status, 403);
    const asManager = await seeded.manager.client.call('POST', '/tickets', payload);
    assert.equal(asManager.status, 403);
  });

  it('lists only the customer\'s own tickets', async () => {
    const mine = await createTicket(seeded.customer.client, { title: 'Visibility check ticket' });
    const list = await seeded.customer.client.call('GET', '/tickets?limit=100');
    assert.equal(list.status, 200);
    assert.ok(list.body.data.tickets.some((t) => t.ticketId === mine.ticketId));
    assert.ok(list.body.data.tickets.every((t) => t.customerId === seeded.customer.user.userId));
  });

  it('customer B cannot view customer A\'s ticket (Workflow F)', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const sneak = await seeded.customer2.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(sneak.status, 404);
    const sneakComments = await seeded.customer2.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.equal(sneakComments.status, 404);
    const sneakReply = await seeded.customer2.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'I can see this?' });
    assert.equal(sneakReply.status, 404);
  });

  it('supports search, status/priority/category/date filters, sorting and pagination', async () => {
    await createTicket(seeded.customer.client, { title: 'Zebra billing issue', category: 'Billing', priority: 'URGENT' });
    await createTicket(seeded.customer.client, { title: 'Alpha tech issue', category: 'Technical', priority: 'LOW' });

    const search = await seeded.customer.client.call('GET', '/tickets?search=zebra');
    assert.ok(search.body.data.tickets.length >= 1);
    assert.ok(search.body.data.tickets.every((t) => t.title.toLowerCase().includes('zebra')));

    const byPriority = await seeded.customer.client.call('GET', '/tickets?priority=URGENT&limit=100');
    assert.ok(byPriority.body.data.tickets.every((t) => t.priority === 'URGENT'));

    const byCategory = await seeded.customer.client.call('GET', '/tickets?category=Technical&limit=100');
    assert.ok(byCategory.body.data.tickets.every((t) => t.category === 'Technical'));

    const byStatus = await seeded.customer.client.call('GET', '/tickets?status=CLOSED&limit=100');
    assert.ok(byStatus.body.data.tickets.every((t) => t.status === 'CLOSED'));

    const byDate = await seeded.customer.client.call('GET', '/tickets?from=2999-01-01');
    assert.equal(byDate.body.data.tickets.length, 0);

    const sorted = await seeded.customer.client.call('GET', '/tickets?sort=priority&order=asc&limit=100');
    const ranks = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    const values = sorted.body.data.tickets.map((t) => ranks[t.priority]);
    const isSorted = values.every((v, i) => i === 0 || values[i - 1] <= v);
    assert.ok(isSorted);

    const page1 = await seeded.customer.client.call('GET', '/tickets?page=1&limit=2');
    assert.equal(page1.body.data.tickets.length, 2);
    assert.ok(page1.body.data.pagination.total >= 2);
    assert.ok(page1.body.data.pagination.totalPages >= 1);
  });

  it('customer can reopen only their own resolved ticket', async () => {
    const ticket = await createTicket(seeded.customer.client);
    // Resolve via manager.
    const claim = await seeded.manager.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'RESOLVED' });
    assert.equal(claim.status, 200);
    const reopenOther = await seeded.customer2.client.call('POST', `/tickets/${ticket.ticketId}/reopen`, {});
    assert.equal(reopenOther.status, 403);
    const reopen = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/reopen`, {});
    assert.equal(reopen.status, 200);
    assert.equal(reopen.body.data.status, 'OPEN');
    const reopenAgain = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/reopen`, {});
    assert.equal(reopenAgain.status, 409);
  });

  it('customer cannot change status or priority', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const res = await seeded.customer.client.call('PUT', `/tickets/${ticket.ticketId}`, { priority: 'URGENT' });
    assert.equal(res.status, 403);
  });
});

describe('Support agent ticket workflow (Workflow B)', () => {
  it('sees unassigned tickets and can claim one', async () => {
    const ticket = await createTicket(seeded.customer.client, { title: 'Claimable ticket' });
    const unassigned = await seeded.agent.client.call('GET', '/tickets?scope=unassigned&limit=100');
    assert.ok(unassigned.body.data.tickets.some((t) => t.ticketId === ticket.ticketId));

    const claimed = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    assert.equal(claimed.status, 200);
    assert.equal(claimed.body.data.assigneeId, seeded.agent.user.userId);
    assert.equal(claimed.body.data.status, 'IN_PROGRESS');

    const mine = await seeded.agent.client.call('GET', '/tickets?scope=mine&limit=100');
    assert.ok(mine.body.data.tickets.some((t) => t.ticketId === ticket.ticketId));
  });

  it('cannot claim an already-assigned ticket', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const first = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    assert.equal(first.status, 200);
    const second = await seeded.agent2.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    assert.equal(second.status, 409);
  });

  it('assignee can update status and priority; another agent cannot see or modify it', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});

    const updated = await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'PENDING', priority: 'HIGH' });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.data.status, 'PENDING');
    assert.equal(updated.body.data.priority, 'HIGH');

    const otherView = await seeded.agent2.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.equal(otherView.status, 404);
    const otherModify = await seeded.agent2.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'CLOSED' });
    assert.equal(otherModify.status, 404);
  });

  it('agent cannot update an unassigned ticket without claiming it first', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const res = await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'IN_PROGRESS' });
    assert.equal(res.status, 403);
  });

  it('agent cannot assign tickets to other people', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    const res = await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { assigneeId: seeded.agent2.user.userId });
    assert.equal(res.status, 403);
  });

  it('resolving a ticket records resolvedAt and notifies the customer', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    const before = await seeded.customer.client.call('GET', '/notifications');
    const beforeCount = before.body.data.notifications.length;
    const resolved = await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'RESOLVED' });
    assert.equal(resolved.status, 200);
    assert.ok(resolved.body.data.resolvedAt);
    const after = await seeded.customer.client.call('GET', '/notifications');
    assert.ok(after.body.data.notifications.length > beforeCount);
    assert.ok(after.body.data.notifications.some((n) => n.type === 'TICKET_RESOLVED' && n.ticketId === ticket.ticketId));
  });
});
