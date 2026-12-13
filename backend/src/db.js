const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { v4: uuidv4 } = require('uuid');
const { hashPassword } = require('./utils/password');

const DEFAULT_SETTINGS = {
  categories: ['General', 'Technical', 'Billing', 'Account'],
  slaHours: { LOW: 72, MEDIUM: 24, HIGH: 8, URGENT: 4 },
  appName: 'CloudDesk',
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  priority TEXT NOT NULL DEFAULT 'MEDIUM',
  status TEXT NOT NULL DEFAULT 'OPEN',
  customer_id TEXT NOT NULL REFERENCES users(id),
  assignee_id TEXT REFERENCES users(id),
  sla_deadline TEXT NOT NULL,
  sla_warning_sent INTEGER NOT NULL DEFAULT 0,
  sla_breached INTEGER NOT NULL DEFAULT 0,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  is_internal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  comment_id TEXT REFERENCES comments(id) ON DELETE SET NULL,
  uploader_id TEXT NOT NULL REFERENCES users(id),
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  ticket_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_name TEXT,
  type TEXT NOT NULL,
  ticket_id TEXT,
  entity_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tickets_customer ON tickets(customer_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_comments_ticket ON comments(ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_attachments_ticket ON attachments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_activity_ticket ON activity(ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
`;

function toUser(row) {
  if (!row) return null;
  return {
    userId: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toTicket(row) {
  if (!row) return null;
  return {
    ticketId: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    customerId: row.customer_id,
    assigneeId: row.assignee_id || null,
    slaDeadline: row.sla_deadline,
    slaBreached: !!row.sla_breached,
    slaWarningSent: !!row.sla_warning_sent,
    resolvedAt: row.resolved_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toComment(row) {
  if (!row) return null;
  return {
    commentId: row.id,
    ticketId: row.ticket_id,
    authorId: row.author_id,
    authorName: row.author_name || null,
    authorRole: row.author_role || null,
    content: row.content,
    isInternal: !!row.is_internal,
    createdAt: row.created_at,
  };
}

function toAttachment(row) {
  if (!row) return null;
  return {
    attachmentId: row.id,
    ticketId: row.ticket_id,
    commentId: row.comment_id || null,
    uploaderId: row.uploader_id,
    fileName: row.file_name,
    contentType: row.content_type,
    size: row.size,
    createdAt: row.created_at,
  };
}

function toNotification(row) {
  if (!row) return null;
  return {
    notificationId: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message: row.message,
    ticketId: row.ticket_id || null,
    isRead: !!row.is_read,
    createdAt: row.created_at,
  };
}

function toActivity(row) {
  if (!row) return null;
  let details = {};
  try { details = JSON.parse(row.details || '{}'); } catch (_) { details = {}; }
  return {
    activityId: row.id,
    actorId: row.actor_id || null,
    actorName: row.actor_name || null,
    type: row.type,
    ticketId: row.ticket_id || null,
    entityId: row.entity_id || null,
    details,
    createdAt: row.created_at,
  };
}

class Store {
  constructor(dbPath) {
    this.path = dbPath || ':memory:';
    if (this.path !== ':memory:') {
      fs.mkdirSync(path.dirname(this.path), { recursive: true });
    }
    this.db = new DatabaseSync(this.path);
    if (this.path !== ':memory:') {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    }
    this.db.exec(SCHEMA);
  }

  close() {
    try { this.db.close(); } catch (_) { /* ignore */ }
  }

  // ---------- users ----------
  createUser({ name, email, passwordHash, role }) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare(
      'INSERT INTO users (id, name, email, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
    ).run(id, name, email.toLowerCase(), passwordHash, role, now, now);
    return this.getUserById(id);
  }

  getUserById(id) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    return toUser(row);
  }

  getUserAuthById(id) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!row) return null;
    return { ...toUser(row), passwordHash: row.password_hash };
  }

  getUserByEmail(email) {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(String(email).toLowerCase());
    return toUser(row);
  }

  getUserAuthByEmail(email) {
    const row = this.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(String(email).toLowerCase());
    if (!row) return null;
    return { ...toUser(row), passwordHash: row.password_hash };
  }

  listUsers({ role = null, isActive = null, search = null } = {}) {
    const where = [];
    const params = [];
    if (role) { where.push('role = ?'); params.push(role); }
    if (isActive !== null) { where.push('is_active = ?'); params.push(isActive ? 1 : 0); }
    if (search) { where.push('(name LIKE ? OR email LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
    const sql = `SELECT * FROM users ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at ASC`;
    return this.db.prepare(sql).all(...params).map(toUser);
  }

  updateUser(id, updates) {
    const sets = [];
    const params = [];
    if (updates.name !== undefined) { sets.push('name = ?'); params.push(updates.name); }
    if (updates.email !== undefined) { sets.push('email = ?'); params.push(updates.email.toLowerCase()); }
    if (updates.role !== undefined) { sets.push('role = ?'); params.push(updates.role); }
    if (updates.isActive !== undefined) { sets.push('is_active = ?'); params.push(updates.isActive ? 1 : 0); }
    if (updates.passwordHash !== undefined) { sets.push('password_hash = ?'); params.push(updates.passwordHash); }
    if (!sets.length) return this.getUserById(id);
    sets.push('updated_at = ?'); params.push(new Date().toISOString());
    params.push(id);
    this.db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getUserById(id);
  }

  countActiveAdmins(excludeUserId = null) {
    const row = excludeUserId
      ? this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id != ?").get(excludeUserId)
      : this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'ADMIN' AND is_active = 1").get();
    return row.c;
  }

  // ---------- sessions ----------
  createSession(userId, tokenHash, expiresAt) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, userId, tokenHash, expiresAt, now);
    return id;
  }

  getSessionByTokenHash(tokenHash) {
    return this.db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash) || null;
  }

  deleteSessionByTokenHash(tokenHash) {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  deleteUserSessions(userId, exceptTokenHash = null) {
    if (exceptTokenHash) {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptTokenHash);
    } else {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }
  }

  // ---------- password resets ----------
  createPasswordReset(userId, tokenHash, expiresAt) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare('UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0').run(userId);
    this.db.prepare('INSERT INTO password_resets (id, user_id, token_hash, expires_at, used, created_at) VALUES (?, ?, ?, ?, 0, ?)')
      .run(id, userId, tokenHash, expiresAt, now);
    return id;
  }

  getPasswordReset(tokenHash) {
    return this.db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(tokenHash) || null;
  }

  markPasswordResetUsed(id) {
    this.db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(id);
  }

  // ---------- tickets ----------
  createTicket(data) {
    const id = uuidv4();
    const now = data.createdAt || new Date().toISOString();
    this.db.prepare(
      `INSERT INTO tickets (id, title, description, category, priority, status, customer_id, assignee_id, sla_deadline, sla_warning_sent, sla_breached, resolved_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
    ).run(
      id, data.title, data.description, data.category || 'General', data.priority,
      data.status || 'OPEN', data.customerId, data.assigneeId || null, data.slaDeadline,
      data.resolvedAt || null, now, data.updatedAt || now
    );
    return this.getTicketById(id);
  }

  getTicketById(id) {
    const row = this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    return toTicket(row);
  }

  listTickets() {
    return this.db.prepare('SELECT * FROM tickets ORDER BY created_at DESC').all().map(toTicket);
  }

  updateTicket(id, updates) {
    const sets = [];
    const params = [];
    const map = {
      title: 'title', description: 'description', category: 'category', priority: 'priority',
      status: 'status', assigneeId: 'assignee_id', slaDeadline: 'sla_deadline',
      slaWarningSent: 'sla_warning_sent', slaBreached: 'sla_breached', resolvedAt: 'resolved_at',
    };
    for (const [key, col] of Object.entries(map)) {
      if (updates[key] !== undefined) {
        sets.push(`${col} = ?`);
        let v = updates[key];
        if (key === 'slaWarningSent' || key === 'slaBreached') v = v ? 1 : 0;
        params.push(v);
      }
    }
    sets.push('updated_at = ?'); params.push(new Date().toISOString());
    params.push(id);
    this.db.prepare(`UPDATE tickets SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return this.getTicketById(id);
  }

  countComments(ticketIds) {
    const counts = {};
    if (!ticketIds.length) return counts;
    const placeholders = ticketIds.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT ticket_id, COUNT(*) AS c FROM comments WHERE ticket_id IN (${placeholders}) GROUP BY ticket_id`
    ).all(...ticketIds);
    for (const r of rows) counts[r.ticket_id] = r.c;
    return counts;
  }

  countAttachments(ticketIds) {
    const counts = {};
    if (!ticketIds.length) return counts;
    const placeholders = ticketIds.map(() => '?').join(',');
    const rows = this.db.prepare(
      `SELECT ticket_id, COUNT(*) AS c FROM attachments WHERE ticket_id IN (${placeholders}) GROUP BY ticket_id`
    ).all(...ticketIds);
    for (const r of rows) counts[r.ticket_id] = r.c;
    return counts;
  }

  // ---------- comments ----------
  createComment({ ticketId, authorId, content, isInternal }) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO comments (id, ticket_id, author_id, content, is_internal, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, ticketId, authorId, content, isInternal ? 1 : 0, now);
    return this.getCommentById(id);
  }

  getCommentById(id) {
    const row = this.db.prepare(
      `SELECT c.*, u.name AS author_name, u.role AS author_role
       FROM comments c JOIN users u ON u.id = c.author_id WHERE c.id = ?`
    ).get(id);
    return toComment(row);
  }

  listCommentsByTicket(ticketId, { includeInternal = false } = {}) {
    const sql = includeInternal
      ? `SELECT c.*, u.name AS author_name, u.role AS author_role FROM comments c JOIN users u ON u.id = c.author_id
         WHERE c.ticket_id = ? ORDER BY c.created_at ASC`
      : `SELECT c.*, u.name AS author_name, u.role AS author_role FROM comments c JOIN users u ON u.id = c.author_id
         WHERE c.ticket_id = ? AND c.is_internal = 0 ORDER BY c.created_at ASC`;
    return this.db.prepare(sql).all(ticketId).map(toComment);
  }

  // ---------- attachments ----------
  createAttachment(data) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare(
      `INSERT INTO attachments (id, ticket_id, comment_id, uploader_id, file_name, content_type, size, storage_path, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, data.ticketId, data.commentId || null, data.uploaderId, data.fileName, data.contentType, data.size, data.storagePath, now);
    return this.getAttachmentById(id);
  }

  getAttachmentById(id) {
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
    return toAttachment(row);
  }

  getAttachmentRow(id) {
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id);
    return row || null;
  }

  listAttachmentsByTicket(ticketId) {
    return this.db.prepare('SELECT * FROM attachments WHERE ticket_id = ? ORDER BY created_at ASC').all(ticketId).map(toAttachment);
  }

  setAttachmentComment(attachmentId, commentId) {
    this.db.prepare('UPDATE attachments SET comment_id = ? WHERE id = ?').run(commentId, attachmentId);
  }

  // ---------- notifications ----------
  createNotification({ userId, type, title, message, ticketId }) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO notifications (id, user_id, type, title, message, ticket_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
      .run(id, userId, type, title, message, ticketId || null, now);
    return this.getNotificationById(id);
  }

  getNotificationById(id) {
    const row = this.db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
    return toNotification(row);
  }

  listNotifications(userId, { unreadOnly = false, limit = 100 } = {}) {
    const sql = unreadOnly
      ? 'SELECT * FROM notifications WHERE user_id = ? AND is_read = 0 ORDER BY created_at DESC LIMIT ?'
      : 'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?';
    return this.db.prepare(sql).all(userId, limit).map(toNotification);
  }

  countUnread(userId) {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0').get(userId);
    return row.c;
  }

  markNotificationRead(id, userId) {
    this.db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, userId);
    return this.getNotificationById(id);
  }

  markAllNotificationsRead(userId) {
    const res = this.db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(userId);
    return res.changes;
  }

  // ---------- activity ----------
  createActivity({ actorId, actorName, type, ticketId, entityId, details }) {
    const id = uuidv4();
    const now = new Date().toISOString();
    this.db.prepare('INSERT INTO activity (id, actor_id, actor_name, type, ticket_id, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, actorId || null, actorName || null, type, ticketId || null, entityId || null, JSON.stringify(details || {}), now);
    return toActivity(this.db.prepare('SELECT * FROM activity WHERE id = ?').get(id));
  }

  listActivity({ ticketId = null, actorId = null } = {}) {
    const where = [];
    const params = [];
    if (ticketId) { where.push('ticket_id = ?'); params.push(ticketId); }
    if (actorId) { where.push('actor_id = ?'); params.push(actorId); }
    const sql = `SELECT * FROM activity ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT 500`;
    return this.db.prepare(sql).all(...params).map(toActivity);
  }

  // ---------- settings ----------
  getSettings() {
    const rows = this.db.prepare('SELECT key, value FROM settings').all();
    const result = { ...DEFAULT_SETTINGS };
    for (const r of rows) {
      if (r.key === 'priorities') continue;
      try { result[r.key] = JSON.parse(r.value); } catch (_) { /* keep default */ }
    }
    return result;
  }

  setSettings(partial) {
    const stmt = this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [k, v] of Object.entries(partial)) {
      if (k === 'priorities') continue;
      stmt.run(k, JSON.stringify(v));
    }
    return this.getSettings();
  }
}

function seedIfEmpty(store) {
  const existing = store.listUsers();
  if (existing.length > 0) return false;

  const users = [
    { name: 'Alex Admin', email: 'admin@clouddesk.local', password: 'Admin123!', role: 'ADMIN' },
    { name: 'Maya Manager', email: 'manager@clouddesk.local', password: 'Manager123!', role: 'MANAGER' },
    { name: 'Sam Support', email: 'agent@clouddesk.local', password: 'Agent123!', role: 'SUPPORT_AGENT' },
    { name: 'Jamie Agent', email: 'agent2@clouddesk.local', password: 'Agent123!', role: 'SUPPORT_AGENT' },
    { name: 'Casey Customer', email: 'customer@clouddesk.local', password: 'Customer123!', role: 'CUSTOMER' },
    { name: 'Robin Reader', email: 'customer2@clouddesk.local', password: 'Customer123!', role: 'CUSTOMER' },
  ];
  const byEmail = {};
  for (const u of users) {
    byEmail[u.email] = store.createUser({
      name: u.name, email: u.email, passwordHash: hashPassword(u.password), role: u.role,
    });
  }

  const settings = store.getSettings();
  const slaFor = (priority, createdAt) => {
    const hours = settings.slaHours[priority] || 24;
    const d = new Date(createdAt);
    d.setHours(d.getHours() + hours);
    return d.toISOString();
  };
  const daysAgo = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString();
  };

  const t1 = store.createTicket({
    title: 'Cannot log in to my account',
    description: 'I keep getting a password error even with the correct password. This started yesterday after a password reset.',
    category: 'Account', priority: 'HIGH', status: 'OPEN',
    customerId: byEmail['customer@clouddesk.local'].userId, assigneeId: null,
    slaDeadline: slaFor('HIGH', daysAgo(0)), createdAt: daysAgo(0),
  });
  const t2 = store.createTicket({
    title: 'Question about my invoice',
    description: 'My latest invoice shows a higher amount than expected. Could you explain the additional charge?',
    category: 'Billing', priority: 'MEDIUM', status: 'IN_PROGRESS',
    customerId: byEmail['customer@clouddesk.local'].userId, assigneeId: byEmail['agent@clouddesk.local'].userId,
    slaDeadline: slaFor('MEDIUM', daysAgo(1)), createdAt: daysAgo(1),
  });
  const t3 = store.createTicket({
    title: 'App crashes when uploading a file',
    description: 'Whenever I upload a PDF larger than 1MB the page freezes and eventually shows an error.',
    category: 'Technical', priority: 'URGENT', status: 'OPEN',
    customerId: byEmail['customer2@clouddesk.local'].userId, assigneeId: null,
    slaDeadline: slaFor('URGENT', daysAgo(2)), createdAt: daysAgo(2),
  });
  const t4 = store.createTicket({
    title: 'How do I change my notification settings?',
    description: 'I would like to stop receiving email notifications for minor updates. Where can I change this?',
    category: 'General', priority: 'LOW', status: 'RESOLVED',
    customerId: byEmail['customer@clouddesk.local'].userId, assigneeId: byEmail['agent@clouddesk.local'].userId,
    slaDeadline: slaFor('LOW', daysAgo(5)), resolvedAt: daysAgo(4), createdAt: daysAgo(5),
  });
  store.createTicket({
    title: 'Slow dashboard loading',
    description: 'The dashboard takes over 30 seconds to load since Monday. Other pages seem normal.',
    category: 'Technical', priority: 'MEDIUM', status: 'PENDING',
    customerId: byEmail['customer2@clouddesk.local'].userId, assigneeId: byEmail['agent2@clouddesk.local'].userId,
    slaDeadline: slaFor('MEDIUM', daysAgo(3)), createdAt: daysAgo(3),
  });

  store.createComment({
    ticketId: t2.ticketId, authorId: byEmail['agent@clouddesk.local'].userId,
    content: 'Hi Casey, thanks for reaching out. The extra charge is for the additional storage you enabled last month. I have sent you a detailed breakdown.',
    isInternal: false,
  });
  store.createComment({
    ticketId: t2.ticketId, authorId: byEmail['agent@clouddesk.local'].userId,
    content: 'Customer seems confused about storage pricing. Watch for a follow-up.',
    isInternal: true,
  });
  store.createComment({
    ticketId: t4.ticketId, authorId: byEmail['agent@clouddesk.local'].userId,
    content: 'You can update this under Settings > Profile. Let us know if you need anything else!',
    isInternal: false,
  });

  const created = (ticket, actor, type, details) => store.createActivity({
    actorId: actor.userId, actorName: actor.name, type,
    ticketId: ticket.ticketId, entityId: ticket.ticketId, details,
  });
  created(t1, byEmail['customer@clouddesk.local'], 'TICKET_CREATED', { title: t1.title });
  created(t2, byEmail['customer@clouddesk.local'], 'TICKET_CREATED', { title: t2.title });
  created(t2, byEmail['agent@clouddesk.local'], 'TICKET_ASSIGNED', { assigneeId: byEmail['agent@clouddesk.local'].userId });
  created(t3, byEmail['customer2@clouddesk.local'], 'TICKET_CREATED', { title: t3.title });
  created(t4, byEmail['customer@clouddesk.local'], 'TICKET_CREATED', { title: t4.title });
  created(t4, byEmail['agent@clouddesk.local'], 'TICKET_RESOLVED', { status: 'RESOLVED' });

  store.createNotification({
    userId: byEmail['agent@clouddesk.local'].userId, type: 'TICKET_CREATED',
    title: 'New ticket created', message: `New ticket: "${t3.title}" is waiting to be claimed.`, ticketId: t3.ticketId,
  });
  store.createNotification({
    userId: byEmail['customer@clouddesk.local'].userId, type: 'TICKET_RESOLVED',
    title: 'Ticket resolved', message: `Your ticket "${t4.title}" was resolved.`, ticketId: t4.ticketId,
  });

  return true;
}

module.exports = { Store, DEFAULT_SETTINGS, seedIfEmpty };
