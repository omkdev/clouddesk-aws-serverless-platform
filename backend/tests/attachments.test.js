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

const HELLO_B64 = Buffer.from('hello attachment world').toString('base64');

describe('Attachments', () => {
  it('uploads a file, lists it, and downloads identical content', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const upload = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'notes.txt', contentType: 'text/plain', dataBase64: HELLO_B64,
    });
    assert.equal(upload.status, 201);
    const attachment = upload.body.data;
    assert.equal(attachment.fileName, 'notes.txt');
    assert.equal(attachment.size, Buffer.from('hello attachment world').length);

    const list = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/attachments`);
    assert.ok(list.body.data.attachments.some((a) => a.attachmentId === attachment.attachmentId));

    const download = await fetch(`${ctx.base}/attachments/${attachment.attachmentId}/download`, {
      headers: { Authorization: `Bearer ${seeded.customer.client.getToken()}` },
    });
    assert.equal(download.status, 200);
    const text = await download.text();
    assert.equal(text, 'hello attachment world');
  });

  it('associates attachments with comments', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});
    const upload = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'screenshot.png', contentType: 'image/png',
      dataBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'),
    });
    assert.equal(upload.status, 201);

    const comment = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'Here is the screenshot', attachmentIds: [upload.body.data.attachmentId],
    });
    assert.equal(comment.status, 201);

    const view = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/comments`);
    const withAttachment = view.body.data.comments.find((c) => c.commentId === comment.body.data.commentId);
    assert.ok(withAttachment.attachments.some((a) => a.fileName === 'screenshot.png'));
  });

  it('validates file type and extension mismatch', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const badType = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'virus.exe', contentType: 'application/octet-stream', dataBase64: HELLO_B64,
    });
    assert.equal(badType.status, 400);

    const mismatch = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'photo.png', contentType: 'text/plain', dataBase64: HELLO_B64,
    });
    assert.equal(mismatch.status, 400);
  });

  it('rejects files over the 10MB limit', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const big = Buffer.alloc(10 * 1024 * 1024 + 1, 65).toString('base64');
    const res = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'big.txt', contentType: 'text/plain', dataBase64: big,
    });
    assert.equal(res.status, 400);
    assert.match(res.body.message, /10MB/);
  });

  it('prevents unauthorized downloads', async () => {
    const ticket = await createTicket(seeded.customer.client);
    const upload = await seeded.customer.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'private.txt', contentType: 'text/plain', dataBase64: HELLO_B64,
    });
    assert.equal(upload.status, 201);
    const attId = upload.body.data.attachmentId;

    const otherCustomer = await fetch(`${ctx.base}/attachments/${attId}/download`, {
      headers: { Authorization: `Bearer ${seeded.customer2.client.getToken()}` },
    });
    assert.equal(otherCustomer.status, 404);

    const unauthenticated = await fetch(`${ctx.base}/attachments/${attId}/download`);
    assert.equal(unauthenticated.status, 401);
  });

  it('never exposes attachments belonging to internal notes to customers', async () => {
    const ticket = await createTicket(seeded.customer.client);
    await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/claim`, {});

    const upload = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/attachments`, {
      fileName: 'internal-evidence.txt', contentType: 'text/plain', dataBase64: HELLO_B64,
    });
    assert.equal(upload.status, 201);
    const comment = await seeded.agent.client.call('POST', `/tickets/${ticket.ticketId}/comments`, {
      content: 'internal only note', isInternal: true, attachmentIds: [upload.body.data.attachmentId],
    });
    assert.equal(comment.status, 201);

    const customerTicket = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}`);
    assert.ok(!customerTicket.body.data.attachments.some((a) => a.fileName === 'internal-evidence.txt'));

    const customerList = await seeded.customer.client.call('GET', `/tickets/${ticket.ticketId}/attachments`);
    assert.ok(!customerList.body.data.attachments.some((a) => a.fileName === 'internal-evidence.txt'));

    const download = await fetch(`${ctx.base}/attachments/${upload.body.data.attachmentId}/download`, {
      headers: { Authorization: `Bearer ${seeded.customer.client.getToken()}` },
    });
    assert.equal(download.status, 404);

    const agentDownload = await fetch(`${ctx.base}/attachments/${upload.body.data.attachmentId}/download`, {
      headers: { Authorization: `Bearer ${seeded.agent.client.getToken()}` },
    });
    assert.equal(agentDownload.status, 200);
  });
});
