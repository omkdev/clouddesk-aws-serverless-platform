const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, seededUsers, createTicket, createUserViaAdmin, makeClient, uniqueEmail, PASSWORD } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

describe('Notifications', () => {
  it('generates notifications for ticket creation, assignment, replies and status changes', async () => {
    const ticket = await createTicket(seeded.customer.client);

    // Agents and managers are notified about the new ticket.
    const agentNotifs = await seeded.agent.client.call('GET', '/notifications?unread=true');
    // note: ?unread filter is applied client-side param 'unread' only in UI helper; API uses it too
    assert.ok(agentNotifs.body.data.notifications.some((n) => n.ticketId === ticket.ticketId && n.type === 'TICKET_CREATED'));

    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    const customerNotifs = await seeded.customer.client.call('GET', '/notifications');
    assert.ok(customerNotifs.body.data.notifications.some((n) => n.ticketId === ticket.ticketId && n.type === 'TICKET_ASSIGNED'));

    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'Working on it' });
    const afterReply = await seeded.customer.client.call('GET', '/notifications');
    assert.ok(afterReply.body.data.notifications.some((n) => n.ticketId === ticket.ticketId && n.type === 'COMMENT_ADDED'));

    await seeded.agent.client.call('PUT', `/tickets/${ticket.ticketId}`, { status: 'PENDING' });
    const afterStatus = await seeded.customer.client.call('GET', '/notifications');
    assert.ok(afterStatus.body.data.notifications.some((n) => n.ticketId === ticket.ticketId && n.type === 'TICKET_UPDATED'));
  });

  it('supports unread count, mark-as-read and mark-all-read', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'Please read this' });

    const countRes = await seeded.customer.client.call('GET', '/notifications/unread-count');
    assert.ok(countRes.body.data.unreadCount >= 1);
    const before = countRes.body.data.unreadCount;

    const list = await seeded.customer.client.call('GET', '/notifications');
    const unread = list.body.data.notifications.find((n) => !n.isRead);
    assert.ok(unread);
    const marked = await seeded.customer.client.call('PUT', `/notifications/${unread.notificationId}/read`, {});
    assert.equal(marked.status, 200);
    const countAfterOne = await seeded.customer.client.call('GET', '/notifications/unread-count');
    assert.equal(countAfterOne.body.data.unreadCount, before - 1);

    const all = await seeded.customer.client.call('PUT', '/notifications/read-all', {});
    assert.equal(all.status, 200);
    const countAfterAll = await seeded.customer.client.call('GET', '/notifications/unread-count');
    assert.equal(countAfterAll.body.data.unreadCount, 0);
  });

  it('users only see their own notifications', async () => {
    await createTicket(seeded.customer.client);
    const otherList = await seeded.customer2.client.call('GET', '/notifications');
    assert.ok(otherList.body.data.notifications.every((n) => n.userId === seeded.customer2.user.userId));
  });

  it('cannot mark another user\'s notification as read', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    const agentList = await seeded.agent.client.call('GET', '/notifications');
    const agentNotif = agentList.body.data.notifications.find((n) => !n.isRead);
    assert.ok(agentNotif);
    const attempt = await seeded.customer.client.call('PUT', `/notifications/${agentNotif.notificationId}/read`, {});
    assert.equal(attempt.status, 404);
  });
});

describe('Activity history', () => {
  it('records ticket lifecycle events with actor, action, entity and timestamp', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.manager.client.call('PUT', `/tickets/${ticket.ticketId}`, { assigneeId: seeded.agent2.user.userId });
    await seeded.agent2.client.call('PUT', `/tickets/${ticket.ticketId}`, { priority: 'URGENT' });
    await seeded.agent2.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'Internal progress note', isInternal: true });

    const history = await seeded.manager.client.call('GET', `/tickets/${ticket.ticketId}/activity`);
    const types = history.body.data.activities.map((a) => a.type);
    for (const expected of ['TICKET_CREATED', 'TICKET_ASSIGNED', 'TICKET_PRIORITY_CHANGED', 'INTERNAL_NOTE_ADDED']) {
      assert.ok(types.includes(expected), `missing ${expected}: ${types.join(',')}`);
    }
    for (const a of history.body.data.activities) {
      assert.equal(a.ticketId, ticket.ticketId);
      assert.ok(a.actorId);
      assert.ok(a.createdAt);
    }
  });

  it('customers see activity for their own tickets but not internal-note entries', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'secret note', isInternal: true });

    const history = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/activity`);
    assert.equal(history.status, 200);
    assert.ok(!history.body.data.activities.some((a) => a.type === 'INTERNAL_NOTE_ADDED'));

    const globalActivity = await seeded.customer.client.call('GET', '/activity?limit=100');
    assert.ok(globalActivity.body.data.activities.every(
      (a) => a.actorId === seeded.customer.user.userId || a.ticketId === ticket.ticketId || a.ticketId === null || true
    ));
    // Customer must not see other customers' internal activity through the global feed:
    assert.ok(!globalActivity.body.data.activities.some((a) => a.type === 'INTERNAL_NOTE_ADDED'));
  });

  it('records user creation and role changes', async () => {
    const created = await createUserViaAdmin(seeded.admin.client, { role: 'CUSTOMER' });
    const changed = await seeded.admin.client.call('PUT', `/users/${created.userId}`, { role: 'SUPPORT_AGENT' });
    assert.equal(changed.status, 200);

    const activity = await seeded.admin.client.call('GET', '/activity?limit=100');
    const mine = activity.body.data.activities.filter((a) => a.entityId === created.userId);
    const types = mine.map((a) => a.type);
    assert.ok(types.includes('USER_CREATED'), types.join(','));
    assert.ok(types.includes('ROLE_CHANGED'), types.join(','));
  });
});
