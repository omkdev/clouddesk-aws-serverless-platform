const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, seededUsers, createTicket } = require('./helpers');

let ctx;
let seeded;

before(async () => {
  ctx = await startTestServer();
  seeded = await seededUsers(ctx.base);
});

after(async () => { await ctx.close(); });

async function claimedTicket() {
  const ticket = await createTicket(seeded.customer.client);
  const claim = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
  assert.equal(claim.status, 200);
  return ticket;
}

describe('Conversations', () => {
  it('agent reply is visible to the customer and notifies them (Workflow C, part 1)', async () => {
    const ticket = await claimedTicket();
    const beforeRes = await seeded.customer.client.call('GET', '/notifications/unread-count');
    const beforeCount = beforeRes.body.data.unreadCount;

    const reply = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'Hi, I am looking into this now and will update you shortly.',
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.body.data.isInternal, false);

    const customerView = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(customerView.body.data.comments.some((c) => c.content.includes('looking into this')));
    assert.ok(customerView.body.data.comments[0].authorName);

    const afterRes = await seeded.customer.client.call('GET', '/notifications/unread-count');
    assert.ok(afterRes.body.data.unreadCount > beforeCount);
  });

  it('customer reply notifies the assigned agent (Workflow C, part 2)', async () => {
    const ticket = await claimedTicket();
    const beforeRes = await seeded.agent.client.call('GET', '/notifications/unread-count');
    const beforeCount = beforeRes.body.data.unreadCount;

    const reply = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'Thanks! Here is some extra information.',
    });
    assert.equal(reply.status, 201);

    const afterRes = await seeded.agent.client.call('GET', '/notifications/unread-count');
    assert.ok(afterRes.body.data.unreadCount > beforeCount);

    const agentView = await seeded.agent.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    const contents = agentView.body.data.comments.map((c) => c.content);
    assert.ok(contents.includes('Thanks! Here is some extra information.'));
  });

  it('internal notes are never visible to customers (Workflow G)', async () => {
    const ticket = await claimedTicket();
    const note = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'INTERNAL_SECRET_NOTE escalate to tier 2',
      isInternal: true,
    });
    assert.equal(note.status, 201);
    assert.equal(note.body.data.isInternal, true);

    const customerView = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(!customerView.body.data.comments.some((c) => c.content.includes('INTERNAL_SECRET_NOTE')));
    assert.ok(customerView.body.data.comments.every((c) => c.isInternal === false));

    const agentView = await seeded.agent.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(agentView.body.data.comments.some((c) => c.content.includes('INTERNAL_SECRET_NOTE')));

    const managerView = await seeded.manager.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    assert.ok(managerView.body.data.comments.some((c) => c.isInternal === true));
  });

  it('customers cannot post internal notes', async () => {
    const ticket = await claimedTicket();
    const res = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'Trying to sneak a note', isInternal: true,
    });
    assert.equal(res.status, 403);
  });

  it('another agent cannot comment on someone else\'s ticket', async () => {
    const ticket = await claimedTicket();
    const res = await seeded.agent2.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'Me too!' });
    assert.equal(res.status, 404);
  });

  it('comments are returned in chronological order with author info', async () => {
    const ticket = await claimedTicket();
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'FIRST_MESSAGE' });
    await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'SECOND_MESSAGE' });
    const view = await seeded.agent.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    const contents = view.body.data.comments.map((c) => c.content);
    assert.ok(contents.indexOf('FIRST_MESSAGE') < contents.indexOf('SECOND_MESSAGE'));
    for (const c of view.body.data.comments) {
      assert.ok(c.authorName);
      assert.ok(c.createdAt);
    }
  });

  it('rejects empty comments', async () => {
    const ticket = await claimedTicket();
    const res = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: '   ' });
    assert.equal(res.status, 400);
  });

  it('ticket history records conversation events', async () => {
    const ticket = await claimedTicket();
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, { content: 'History check reply' });
    const history = await seeded.agent.client.call('GET', `/tickets/${ticket.ticketId}/activity`);
    assert.equal(history.status, 200);
    const types = history.body.data.activities.map((a) => a.type);
    assert.ok(types.includes('TICKET_CREATED'));
    assert.ok(types.includes('COMMENT_ADDED'));
    for (const a of history.body.data.activities) {
      assert.ok(a.actorName, 'activity has an actor');
      assert.ok(a.createdAt, 'activity has a timestamp');
    }
  });
});
