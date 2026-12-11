const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { hashPassword, verifyPassword, generateToken, hashToken, validatePassword } = require('./utils/password');
const { logger } = require('./utils/logger');

const ROLES = ['CUSTOMER', 'SUPPORT_AGENT', 'MANAGER', 'ADMIN'];
const STATUSES = ['OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

const ALLOWED_ATTACHMENT_TYPES = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
};

function isStaff(user) {
  return user.role === 'SUPPORT_AGENT' || user.role === 'MANAGER' || user.role === 'ADMIN';
}

function isPrivileged(user) {
  return user.role === 'MANAGER' || user.role === 'ADMIN';
}

function parsePagination(query) {
  let page = parseInt(query.page, 10);
  if (Number.isNaN(page) || page < 1) page = 1;
  let limit = parseInt(query.limit, 10);
  if (Number.isNaN(limit) || limit < 1) limit = 20;
  if (limit > 100) limit = 100;
  return { page, limit };
}

function paginate(items, page, limit) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: { page, limit, total, totalPages },
  };
}

function validateEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function slaDeadlineFor(settings, priority, createdAtIso) {
  const hours = (settings.slaHours && settings.slaHours[priority]) || 24;
  const base = createdAtIso ? new Date(createdAtIso) : new Date();
  base.setHours(base.getHours() + hours);
  return base.toISOString();
}

function isOverdue(ticket) {
  return !['RESOLVED', 'CLOSED'].includes(ticket.status) && new Date(ticket.slaDeadline) < new Date();
}

function createApp({ store, uploadsDir, devResetCode = true }) {
  const ok = (data, message = 'Success', status = 200, headers = undefined) => ({ status, body: { success: true, message, data }, headers });
  const fail = (status, message, errors = undefined) => ({ status, body: { success: false, message, ...(errors ? { errors } : {}) } });
  const validationFail = (errors) => fail(400, 'Validation failed', errors);

  function notify(userId, type, title, message, ticketId) {
    if (!userId) return null;
    try {
      return store.createNotification({ userId, type, title, message, ticketId: ticketId || null });
    } catch (e) {
      logger.error('Failed to create notification', { error: e.message, userId, type });
      return null;
    }
  }

  function logActivity(actor, type, ticketId, entityId, details) {
    try {
      return store.createActivity({
        actorId: actor ? actor.userId : null,
        actorName: actor ? actor.name : null,
        type,
        ticketId: ticketId || null,
        entityId: entityId || ticketId || null,
        details: details || {},
      });
    } catch (e) {
      logger.error('Failed to write activity', { error: e.message, type });
      return null;
    }
  }

  function extractToken(req) {
    const headers = req.headers || {};
    const auth = headers.authorization || headers.Authorization;
    if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
    if (req.cookies && req.cookies.clouddesk_session) return req.cookies.clouddesk_session;
    return null;
  }

  function authenticate(req) {
    const token = extractToken(req);
    if (!token) return null;
    const session = store.getSessionByTokenHash(hashToken(token));
    if (!session) return null;
    if (new Date(session.expires_at) < new Date()) {
      store.deleteSessionByTokenHash(hashToken(token));
      return null;
    }
    const user = store.getUserById(session.user_id);
    if (!user || !user.isActive) return null;
    return { user, token };
  }

  function createSessionFor(user) {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    store.createSession(user.userId, hashToken(token), expiresAt);
    return token;
  }

  function sessionHeaders(token) {
    return { 'Set-Cookie': `clouddesk_session=${token}; HttpOnly; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; SameSite=Lax` };
  }

  function canAccessTicket(user, ticket) {
    if (!ticket) return false;
    if (user.role === 'CUSTOMER') return ticket.customerId === user.userId;
    if (user.role === 'SUPPORT_AGENT') return ticket.assigneeId === user.userId || ticket.assigneeId === null;
    return true; // MANAGER, ADMIN
  }

  function enrichTickets(tickets) {
    const ids = tickets.map((t) => t.ticketId);
    const commentCounts = store.countComments(ids);
    const attachmentCounts = store.countAttachments(ids);
    return tickets.map((t) => {
      const customer = store.getUserById(t.customerId);
      const assignee = t.assigneeId ? store.getUserById(t.assigneeId) : null;
      return {
        ...t,
        customerName: customer ? customer.name : null,
        customerEmail: customer ? customer.email : null,
        assigneeName: assignee ? assignee.name : null,
        commentCount: commentCounts[t.ticketId] || 0,
        attachmentCount: attachmentCounts[t.ticketId] || 0,
        isOverdue: isOverdue(t),
      };
    });
  }

  function checkSla(ticket) {
    if (['RESOLVED', 'CLOSED'].includes(ticket.status)) return;
    const now = new Date();
    const deadline = new Date(ticket.slaDeadline);
    if (deadline < now && !ticket.slaBreached) {
      store.updateTicket(ticket.ticketId, { slaBreached: true });
      const recipients = new Set();
      if (ticket.assigneeId) recipients.add(ticket.assigneeId);
      for (const u of store.listUsers({ role: 'MANAGER' })) recipients.add(u.userId);
      for (const r of recipients) {
        notify(r, 'SLA_BREACHED', 'SLA deadline breached', `Ticket "${ticket.title}" has passed its SLA deadline.`, ticket.ticketId);
      }
      logActivity(null, 'SLA_BREACHED', ticket.ticketId, ticket.ticketId, { slaDeadline: ticket.slaDeadline });
    } else if (!ticket.slaWarningSent) {
      const diffMs = deadline.getTime() - now.getTime();
      if (diffMs > 0 && diffMs <= 60 * 60 * 1000) {
        store.updateTicket(ticket.ticketId, { slaWarningSent: true });
        const recipients = new Set();
        if (ticket.assigneeId) recipients.add(ticket.assigneeId);
        else for (const u of store.listUsers({ role: 'SUPPORT_AGENT' })) recipients.add(u.userId);
        for (const r of recipients) {
          notify(r, 'SLA_WARNING', 'SLA deadline approaching', `Ticket "${ticket.title}" is approaching its SLA deadline.`, ticket.ticketId);
        }
        logActivity(null, 'SLA_WARNING', ticket.ticketId, ticket.ticketId, { slaDeadline: ticket.slaDeadline });
      }
    }
  }

  function checkSlaForTickets(tickets) {
    for (const t of tickets) {
      try { checkSla(t); } catch (e) { logger.error('SLA check failed', { error: e.message }); }
    }
  }

  function visibleAttachments(user, ticketId, attachments) {
    if (user.role !== 'CUSTOMER') return attachments;
    return attachments.filter((a) => {
      if (!a.commentId) return true;
      const comment = store.getCommentById(a.commentId);
      return comment && !comment.isInternal;
    });
  }

  function scopedTickets(user, query) {
    let tickets = store.listTickets();
    if (user.role === 'CUSTOMER') {
      tickets = tickets.filter((t) => t.customerId === user.userId);
    } else if (user.role === 'SUPPORT_AGENT') {
      const scope = query.scope || 'all';
      if (scope === 'mine') tickets = tickets.filter((t) => t.assigneeId === user.userId);
      else if (scope === 'unassigned') tickets = tickets.filter((t) => t.assigneeId === null);
      else tickets = tickets.filter((t) => t.assigneeId === user.userId || t.assigneeId === null);
    }
    return tickets;
  }

  function applyTicketFilters(tickets, query) {
    let result = tickets;
    if (query.status) result = result.filter((t) => t.status === query.status);
    if (query.priority) result = result.filter((t) => t.priority === query.priority);
    if (query.category) result = result.filter((t) => t.category === query.category);
    if (query.agentId) result = result.filter((t) => t.assigneeId === query.agentId);
    if (query.from) result = result.filter((t) => t.createdAt >= query.from);
    if (query.to) {
      const end = query.to.includes('T') ? query.to : `${query.to}T23:59:59.999Z`;
      result = result.filter((t) => t.createdAt <= end);
    }
    if (query.search) {
      const q = query.search.toLowerCase();
      result = result.filter((t) => t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
    }
    const sort = query.sort || 'createdAt';
    const order = query.order === 'asc' ? 1 : -1;
    const priorityRank = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    result = [...result].sort((a, b) => {
      let cmp = 0;
      if (sort === 'priority') cmp = (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
      else if (sort === 'slaDeadline') cmp = new Date(a.slaDeadline) - new Date(b.slaDeadline);
      else if (sort === 'updatedAt') cmp = new Date(a.updatedAt) - new Date(b.updatedAt);
      else cmp = new Date(a.createdAt) - new Date(b.createdAt);
      return cmp * order;
    });
    return result;
  }

  // ---------------- route handlers ----------------

  async function handle(req) {
    const method = req.method;
    const segments = req.path.split('/').filter(Boolean).map(decodeURIComponent);
    const query = req.query || {};
    const body = req.body || {};

    try {
      if (segments.length === 1 && segments[0] === 'health' && method === 'GET') {
        return ok({ status: 'healthy' }, 'CloudDesk API is running');
      }

      // ---------- auth ----------
      if (segments[0] === 'auth') {
        if (segments[1] === 'register' && method === 'POST') {
          const errors = [];
          if (!body.name || String(body.name).trim().length < 2) errors.push({ field: 'name', message: 'Name must be at least 2 characters' });
          if (!validateEmail(body.email)) errors.push({ field: 'email', message: 'A valid email is required' });
          for (const m of validatePassword(body.password || '')) errors.push({ field: 'password', message: m });
          if (errors.length) return validationFail(errors);
          if (store.getUserByEmail(body.email)) return fail(409, 'An account with this email already exists');
          const user = store.createUser({
            name: String(body.name).trim(),
            email: String(body.email).toLowerCase(),
            passwordHash: hashPassword(body.password),
            role: 'CUSTOMER',
          });
          const token = createSessionFor(user);
          logActivity(user, 'USER_CREATED', null, user.userId, { email: user.email, role: user.role });
          return ok({ token, user }, 'Registered successfully', 201, sessionHeaders(token));
        }

        if (segments[1] === 'login' && method === 'POST') {
          const errors = [];
          if (!validateEmail(body.email)) errors.push({ field: 'email', message: 'A valid email is required' });
          if (!body.password) errors.push({ field: 'password', message: 'Password is required' });
          if (errors.length) return validationFail(errors);
          const authUser = store.getUserAuthByEmail(body.email);
          if (!authUser || !verifyPassword(body.password, authUser.passwordHash)) {
            return fail(401, 'Invalid email or password');
          }
          if (!authUser.isActive) return fail(403, 'This account has been deactivated. Contact an administrator.');
          const { passwordHash, ...user } = authUser;
          const token = createSessionFor(user);
          return ok({ token, user }, 'Logged in successfully', 200, sessionHeaders(token));
        }

        if (segments[1] === 'logout' && method === 'POST') {
          const token = extractToken(req);
          if (token) store.deleteSessionByTokenHash(hashToken(token));
          return ok({}, 'Logged out successfully', 200, { 'Set-Cookie': 'clouddesk_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax' });
        }

        if (segments[1] === 'forgot-password' && method === 'POST') {
          const message = 'If an account with that email exists, a password reset link has been sent.';
          if (!validateEmail(body.email)) return ok({ message });
          const user = store.getUserByEmail(body.email);
          if (!user) return ok({ message });
          const token = generateToken();
          const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
          store.createPasswordReset(user.userId, hashToken(token), expiresAt);
          logger.info('Password reset requested (local dev)', { email: user.email, resetToken: devResetCode ? token : undefined });
          const data = { message };
          if (devResetCode) data.resetToken = token;
          return ok(data, message);
        }

        if (segments[1] === 'reset-password' && method === 'POST') {
          const errors = [];
          if (!body.token) errors.push({ field: 'token', message: 'Reset token is required' });
          for (const m of validatePassword(body.password || '')) errors.push({ field: 'password', message: m });
          if (errors.length) return validationFail(errors);
          const reset = store.getPasswordReset(hashToken(body.token));
          if (!reset || reset.used || new Date(reset.expires_at) < new Date()) {
            return fail(400, 'This reset link is invalid or has expired');
          }
          store.updateUser(reset.user_id, { passwordHash: hashPassword(body.password) });
          store.markPasswordResetUsed(reset.id);
          store.deleteUserSessions(reset.user_id);
          return ok({}, 'Password has been reset. Please log in with your new password.');
        }

        if (segments[1] === 'me' && method === 'GET') {
          const auth = authenticate(req);
          if (!auth) return fail(401, 'Unauthorized');
          return ok({ user: auth.user });
        }

        if (segments[1] === 'profile' && (method === 'PUT' || method === 'PATCH')) {
          const auth = authenticate(req);
          if (!auth) return fail(401, 'Unauthorized');
          if (!body.name || String(body.name).trim().length < 2) {
            return validationFail([{ field: 'name', message: 'Name must be at least 2 characters' }]);
          }
          const updated = store.updateUser(auth.user.userId, { name: String(body.name).trim() });
          logActivity(updated, 'USER_UPDATED', null, updated.userId, { fields: ['name'] });
          return ok({ user: updated }, 'Profile updated successfully');
        }

        if (segments[1] === 'change-password' && method === 'POST') {
          const auth = authenticate(req);
          if (!auth) return fail(401, 'Unauthorized');
          const current = store.getUserAuthById(auth.user.userId);
          if (!verifyPassword(body.currentPassword || '', current.passwordHash)) {
            return fail(401, 'Current password is incorrect');
          }
          const errors = validatePassword(body.newPassword || '').map((m) => ({ field: 'newPassword', message: m }));
          if (errors.length) return validationFail(errors);
          store.updateUser(auth.user.userId, { passwordHash: hashPassword(body.newPassword) });
          logActivity(auth.user, 'PASSWORD_CHANGED', null, auth.user.userId, {});
          return ok({}, 'Password changed successfully');
        }

        return fail(404, 'Route not found');
      }

      // everything below requires authentication
      const auth = authenticate(req);
      if (!auth) return fail(401, 'Unauthorized');
      const user = auth.user;

      // ---------- tickets ----------
      if (segments[0] === 'tickets') {
        if (segments.length === 1 && method === 'POST') {
          if (user.role !== 'CUSTOMER') return fail(403, 'Only customers can create tickets');
          const settings = store.getSettings();
          const errors = [];
          if (!body.title || String(body.title).trim().length < 3) errors.push({ field: 'title', message: 'Title must be at least 3 characters' });
          if (!body.description || String(body.description).trim().length < 10) errors.push({ field: 'description', message: 'Description must be at least 10 characters' });
          const priority = body.priority || 'MEDIUM';
          if (!PRIORITIES.includes(priority)) errors.push({ field: 'priority', message: `Priority must be one of ${PRIORITIES.join(', ')}` });
          const category = body.category || settings.categories[0] || 'General';
          if (!settings.categories.includes(category)) errors.push({ field: 'category', message: 'Invalid category' });
          if (errors.length) return validationFail(errors);

          const ticket = store.createTicket({
            title: String(body.title).trim(),
            description: String(body.description).trim(),
            category,
            priority,
            status: 'OPEN',
            customerId: user.userId,
            assigneeId: null,
            slaDeadline: slaDeadlineFor(settings, priority, null),
          });

          logActivity(user, 'TICKET_CREATED', ticket.ticketId, ticket.ticketId, { title: ticket.title, priority, category });

          const recipients = new Set();
          for (const u of store.listUsers({ role: 'SUPPORT_AGENT' })) if (u.isActive) recipients.add(u.userId);
          for (const u of store.listUsers({ role: 'MANAGER' })) if (u.isActive) recipients.add(u.userId);
          for (const u of store.listUsers({ role: 'ADMIN' })) if (u.isActive) recipients.add(u.userId);
          for (const r of recipients) {
            if (r !== user.userId) notify(r, 'TICKET_CREATED', 'New ticket created', `A new ${priority} priority ticket "${ticket.title}" was created.`, ticket.ticketId);
          }
          notify(user.userId, 'TICKET_CREATED', 'Ticket created', `Your ticket "${ticket.title}" has been created.`, ticket.ticketId);

          return ok(enrichTickets([ticket])[0], 'Ticket created successfully', 201);
        }

        if (segments.length === 1 && method === 'GET') {
          const scoped = scopedTickets(user, query);
          checkSlaForTickets(scoped);
          const filtered = applyTicketFilters(scopedTickets(user, query), query);
          const { page, limit } = parsePagination(query);
          const { items, pagination } = paginate(enrichTickets(filtered), page, limit);
          return ok({ tickets: items, pagination });
        }

        const ticketId = segments[1];
        if (!ticketId) return fail(404, 'Route not found');

        const loadAccessibleTicket = () => {
          const ticket = store.getTicketById(ticketId);
          if (!ticket || !canAccessTicket(user, ticket)) return null;
          return ticket;
        };

        if (segments.length === 2 && method === 'GET') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          checkSla(ticket);
          const fresh = store.getTicketById(ticketId);
          const attachments = visibleAttachments(user, ticketId, store.listAttachmentsByTicket(ticketId)).map((a) => ({
            ...a,
            downloadUrl: `/api/attachments/${a.attachmentId}/download`,
          }));
          return ok({ ...enrichTickets([fresh])[0], attachments });
        }

        if (segments.length === 2 && (method === 'PUT' || method === 'PATCH')) {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          const settings = store.getSettings();
          const updates = {};
          const errors = [];

          if (body.title !== undefined) {
            if (!isPrivileged(user)) return fail(403, 'You do not have permission to edit this ticket');
            if (String(body.title).trim().length < 3) errors.push({ field: 'title', message: 'Title must be at least 3 characters' });
            else updates.title = String(body.title).trim();
          }
          if (body.description !== undefined) {
            if (!isPrivileged(user)) return fail(403, 'You do not have permission to edit this ticket');
            if (String(body.description).trim().length < 10) errors.push({ field: 'description', message: 'Description must be at least 10 characters' });
            else updates.description = String(body.description).trim();
          }
          if (body.category !== undefined) {
            if (!isPrivileged(user) && user.role !== 'SUPPORT_AGENT') return fail(403, 'You do not have permission to change the category');
            if (!settings.categories.includes(body.category)) errors.push({ field: 'category', message: 'Invalid category' });
            else updates.category = body.category;
          }
          if (body.priority !== undefined) {
            if (!isStaff(user)) return fail(403, 'Only support staff can change priority');
            if (user.role === 'SUPPORT_AGENT' && ticket.assigneeId !== user.userId) return fail(403, 'Agents can only modify tickets assigned to them');
            if (!PRIORITIES.includes(body.priority)) errors.push({ field: 'priority', message: `Priority must be one of ${PRIORITIES.join(', ')}` });
            else updates.priority = body.priority;
          }
          if (body.status !== undefined) {
            if (!STATUSES.includes(body.status)) errors.push({ field: 'status', message: `Status must be one of ${STATUSES.join(', ')}` });
            else if (user.role === 'CUSTOMER') {
              if (!(ticket.status === 'RESOLVED' && body.status === 'OPEN')) {
                return fail(403, 'Customers can only reopen a resolved ticket');
              }
              updates.status = body.status;
            } else if (user.role === 'SUPPORT_AGENT') {
              if (ticket.assigneeId !== user.userId) return fail(403, 'Agents can only modify tickets assigned to them');
              updates.status = body.status;
            } else {
              updates.status = body.status;
            }
          }
          if (body.assigneeId !== undefined) {
            if (!isPrivileged(user)) return fail(403, 'Only managers and administrators can assign tickets');
            if (body.assigneeId === null) {
              updates.assigneeId = null;
            } else {
              const target = store.getUserById(body.assigneeId);
              if (!target) return fail(400, 'Assignee not found');
              if (!['SUPPORT_AGENT', 'MANAGER'].includes(target.role)) return fail(400, 'Tickets can only be assigned to a support agent or manager');
              if (!target.isActive) return fail(400, 'Cannot assign tickets to an inactive user');
              updates.assigneeId = target.userId;
            }
          }
          if (errors.length) return validationFail(errors);
          if (Object.keys(updates).length === 0) return validationFail([{ field: 'body', message: 'No updatable fields provided' }]);

          if (updates.priority !== undefined && updates.priority !== ticket.priority) {
            updates.slaDeadline = slaDeadlineFor(settings, updates.priority, ticket.createdAt);
            updates.slaBreached = false;
            updates.slaWarningSent = false;
          }
          if (updates.status !== undefined) {
            if (updates.status === 'RESOLVED') updates.resolvedAt = new Date().toISOString();
            if (updates.status === 'OPEN' && ticket.status === 'RESOLVED') updates.resolvedAt = null;
          }

          const updated = store.updateTicket(ticketId, updates);

          if (updates.status !== undefined && updates.status !== ticket.status) {
            logActivity(user, updates.status === 'RESOLVED' ? 'TICKET_RESOLVED' : 'TICKET_STATUS_CHANGED', ticketId, ticketId, { previousStatus: ticket.status, status: updates.status });
            if (updates.status === 'RESOLVED') {
              notify(ticket.customerId, 'TICKET_RESOLVED', 'Ticket resolved', `Your ticket "${ticket.title}" has been resolved.`, ticketId);
            } else {
              if (ticket.customerId !== user.userId) notify(ticket.customerId, 'TICKET_UPDATED', 'Ticket status updated', `Ticket "${ticket.title}" status changed from ${ticket.status} to ${updates.status}.`, ticketId);
              if (ticket.assigneeId && ticket.assigneeId !== user.userId) notify(ticket.assigneeId, 'TICKET_UPDATED', 'Ticket status updated', `Ticket "${ticket.title}" status changed from ${ticket.status} to ${updates.status}.`, ticketId);
            }
          }
          if (updates.priority !== undefined && updates.priority !== ticket.priority) {
            logActivity(user, 'TICKET_PRIORITY_CHANGED', ticketId, ticketId, { previousPriority: ticket.priority, priority: updates.priority });
            if (ticket.customerId !== user.userId) notify(ticket.customerId, 'TICKET_UPDATED', 'Ticket priority updated', `Ticket "${ticket.title}" priority changed to ${updates.priority}.`, ticketId);
            if (ticket.assigneeId && ticket.assigneeId !== user.userId) notify(ticket.assigneeId, 'TICKET_UPDATED', 'Ticket priority updated', `Ticket "${ticket.title}" priority changed to ${updates.priority}.`, ticketId);
          }
          if (updates.assigneeId !== undefined && updates.assigneeId !== ticket.assigneeId) {
            logActivity(user, 'TICKET_ASSIGNED', ticketId, ticketId, { previousAssigneeId: ticket.assigneeId, assigneeId: updates.assigneeId });
            if (updates.assigneeId) notify(updates.assigneeId, 'TICKET_ASSIGNED', 'Ticket assigned to you', `Ticket "${ticket.title}" has been assigned to you.`, ticketId);
            if (ticket.customerId !== user.userId) notify(ticket.customerId, 'TICKET_ASSIGNED', 'Ticket assigned', `Your ticket "${ticket.title}" has been assigned to a support agent.`, ticketId);
          }
          if (updates.title !== undefined || updates.description !== undefined || updates.category !== undefined) {
            logActivity(user, 'TICKET_UPDATED', ticketId, ticketId, { fields: Object.keys(updates) });
          }

          return ok(enrichTickets([updated])[0], 'Ticket updated successfully');
        }

        if (segments.length === 3 && segments[2] === 'claim' && method === 'POST') {
          if (user.role !== 'SUPPORT_AGENT') return fail(403, 'Only support agents can claim tickets');
          const ticket = store.getTicketById(ticketId);
          if (!ticket) return fail(404, 'Ticket not found');
          if (ticket.assigneeId) return fail(409, 'This ticket is already assigned and cannot be claimed');
          const updates = { assigneeId: user.userId };
          if (ticket.status === 'OPEN') updates.status = 'IN_PROGRESS';
          const updated = store.updateTicket(ticketId, updates);
          logActivity(user, 'TICKET_CLAIMED', ticketId, ticketId, { assigneeId: user.userId });
          logActivity(user, 'TICKET_ASSIGNED', ticketId, ticketId, { assigneeId: user.userId });
          notify(ticket.customerId, 'TICKET_ASSIGNED', 'Ticket assigned', `Your ticket "${ticket.title}" is now being handled by ${user.name}.`, ticketId);
          return ok(enrichTickets([updated])[0], 'Ticket claimed successfully');
        }

        if (segments.length === 3 && segments[2] === 'reopen' && method === 'POST') {
          const ticket = store.getTicketById(ticketId);
          if (!ticket) return fail(404, 'Ticket not found');
          if (user.role !== 'CUSTOMER' || ticket.customerId !== user.userId) return fail(403, 'Only the ticket owner can reopen it');
          if (ticket.status !== 'RESOLVED') return fail(409, 'Only resolved tickets can be reopened');
          const updated = store.updateTicket(ticketId, { status: 'OPEN', resolvedAt: null });
          logActivity(user, 'TICKET_REOPENED', ticketId, ticketId, { previousStatus: 'RESOLVED' });
          if (ticket.assigneeId) notify(ticket.assigneeId, 'TICKET_UPDATED', 'Ticket reopened', `Ticket "${ticket.title}" was reopened by the customer.`, ticketId);
          return ok(enrichTickets([updated])[0], 'Ticket reopened successfully');
        }

        if (segments.length === 3 && segments[2] === 'comments' && method === 'GET') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          const includeInternal = isStaff(user);
          const comments = store.listCommentsByTicket(ticketId, { includeInternal });
          const attachmentsByComment = {};
          for (const a of store.listAttachmentsByTicket(ticketId)) {
            const item = { ...a, downloadUrl: `/api/attachments/${a.attachmentId}/download` };
            if (a.commentId) {
              if (!attachmentsByComment[a.commentId]) attachmentsByComment[a.commentId] = [];
              attachmentsByComment[a.commentId].push(item);
            }
          }
          return ok({
            comments: comments.map((c) => ({ ...c, attachments: attachmentsByComment[c.commentId] || [] })),
            ticketAttachments: store.listAttachmentsByTicket(ticketId)
              .filter((a) => !a.commentId)
              .map((a) => ({ ...a, downloadUrl: `/api/attachments/${a.attachmentId}/download` })),
          });
        }

        if (segments.length === 3 && segments[2] === 'comments' && method === 'POST') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          const content = body.content !== undefined ? String(body.content).trim() : '';
          if (content.length < 1) return validationFail([{ field: 'content', message: 'Comment content is required' }]);
          if (content.length > 5000) return validationFail([{ field: 'content', message: 'Comment must be at most 5000 characters' }]);
          const isInternal = body.isInternal === true && isStaff(user);
          if (body.isInternal === true && user.role === 'CUSTOMER') {
            return fail(403, 'Customers cannot add internal notes');
          }
          if (user.role === 'SUPPORT_AGENT' && ticket.assigneeId && ticket.assigneeId !== user.userId) {
            return fail(403, 'Agents can only comment on tickets assigned to them');
          }
          const comment = store.createComment({ ticketId, authorId: user.userId, content, isInternal });

          if (Array.isArray(body.attachmentIds)) {
            for (const attId of body.attachmentIds) {
              const att = store.getAttachmentById(attId);
              if (att && att.ticketId === ticketId && att.uploaderId === user.userId) store.setAttachmentComment(attId, comment.commentId);
            }
          }

          logActivity(user, isInternal ? 'INTERNAL_NOTE_ADDED' : 'COMMENT_ADDED', ticketId, comment.commentId, { isInternal });

          if (isInternal) {
            if (ticket.assigneeId && ticket.assigneeId !== user.userId) {
              notify(ticket.assigneeId, 'COMMENT_ADDED', 'Internal note added', `An internal note was added to ticket "${ticket.title}".`, ticketId);
            }
            for (const u of store.listUsers({ role: 'MANAGER' })) {
              if (u.userId !== user.userId) notify(u.userId, 'COMMENT_ADDED', 'Internal note added', `An internal note was added to ticket "${ticket.title}".`, ticketId);
            }
          } else if (user.role === 'CUSTOMER') {
            if (ticket.assigneeId) {
              if (ticket.assigneeId !== user.userId) notify(ticket.assigneeId, 'COMMENT_ADDED', 'New customer reply', `The customer replied to ticket "${ticket.title}".`, ticketId);
            } else {
              for (const u of store.listUsers({ role: 'SUPPORT_AGENT' })) {
                if (u.isActive) notify(u.userId, 'COMMENT_ADDED', 'New customer reply', `The customer replied to ticket "${ticket.title}".`, ticketId);
              }
            }
          } else {
            if (ticket.customerId !== user.userId) notify(ticket.customerId, 'COMMENT_ADDED', 'New reply from support', `Support replied to your ticket "${ticket.title}".`, ticketId);
          }

          const saved = store.getCommentById(comment.commentId);
          return ok({ ...saved, attachments: [] }, isInternal ? 'Internal note added' : 'Comment added successfully', 201);
        }

        if (segments.length === 3 && segments[2] === 'activity' && method === 'GET') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          let activities = store.listActivity({ ticketId });
          if (user.role === 'CUSTOMER') {
            activities = activities.filter((a) => a.type !== 'INTERNAL_NOTE_ADDED' && a.type !== 'SLA_WARNING' && a.type !== 'SLA_BREACHED');
          }
          const { page, limit } = parsePagination(query);
          const { items, pagination } = paginate(activities, page, limit);
          return ok({ activities: items, pagination });
        }

        if (segments.length === 3 && segments[2] === 'attachments' && method === 'GET') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          const attachments = visibleAttachments(user, ticketId, store.listAttachmentsByTicket(ticketId)).map((a) => ({
            ...a,
            downloadUrl: `/api/attachments/${a.attachmentId}/download`,
          }));
          return ok({ attachments });
        }

        if (segments.length === 3 && segments[2] === 'attachments' && method === 'POST') {
          const ticket = loadAccessibleTicket();
          if (!ticket) return fail(404, 'Ticket not found');
          const errors = [];
          const fileName = body.fileName ? String(body.fileName) : '';
          const contentType = body.contentType ? String(body.contentType) : '';
          if (!fileName) errors.push({ field: 'fileName', message: 'File name is required' });
          if (!contentType) errors.push({ field: 'contentType', message: 'Content type is required' });
          if (!body.dataBase64) errors.push({ field: 'dataBase64', message: 'File data is required' });
          if (errors.length) return validationFail(errors);

          const ext = path.extname(fileName).toLowerCase();
          const allowedExts = ALLOWED_ATTACHMENT_TYPES[contentType];
          if (!allowedExts) return fail(400, `File type not allowed: ${contentType}`);
          if (!allowedExts.includes(ext)) return fail(400, 'File extension does not match its content type');

          let buffer;
          try {
            buffer = Buffer.from(String(body.dataBase64), 'base64');
          } catch (_) {
            return fail(400, 'Invalid file data');
          }
          if (buffer.length === 0) return fail(400, 'File is empty');
          if (buffer.length > MAX_ATTACHMENT_SIZE) return fail(400, 'File size exceeds the 10MB limit');

          const attachmentId = uuidv4();
          const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
          const storagePath = path.join(ticketId, `${attachmentId}-${safeName}`);
          fs.mkdirSync(path.join(uploadsDir, ticketId), { recursive: true });
          fs.writeFileSync(path.join(uploadsDir, storagePath), buffer);

          let commentId = null;
          if (body.commentId) {
            const c = store.getCommentById(body.commentId);
            if (c && c.ticketId === ticketId && (isStaff(user) || !c.isInternal)) commentId = body.commentId;
          }

          const attachment = store.createAttachment({
            ticketId, commentId, uploaderId: user.userId, fileName, contentType,
            size: buffer.length, storagePath,
          });
          // store.createAttachment generates its own id; storage path embeds a pre-generated id, which is fine.
          logActivity(user, 'ATTACHMENT_UPLOADED', ticketId, attachment.attachmentId, { fileName, size: buffer.length });
          return ok({ ...attachment, downloadUrl: `/api/attachments/${attachment.attachmentId}/download` }, 'Attachment uploaded successfully', 201);
        }

        return fail(404, 'Route not found');
      }

      // ---------- attachments download ----------
      if (segments[0] === 'attachments' && segments.length === 3 && segments[2] === 'download' && method === 'GET') {
        const row = store.getAttachmentRow(segments[1]);
        if (!row) return fail(404, 'Attachment not found');
        if (user.role === 'CUSTOMER' && row.comment_id) {
          const comment = store.getCommentById(row.comment_id);
          if (comment && comment.isInternal) return fail(404, 'Attachment not found');
        }
        const ticket = store.getTicketById(row.ticket_id);
        if (!ticket || !canAccessTicket(user, ticket)) return fail(404, 'Attachment not found');
        const filePath = path.join(uploadsDir, row.storage_path);
        if (!fs.existsSync(filePath)) return fail(404, 'Attachment file not found');
        return {
          status: 200,
          file: { path: filePath, fileName: row.file_name, contentType: row.content_type },
        };
      }

      // ---------- users ----------
      if (segments[0] === 'users') {
        if (segments.length === 1 && method === 'GET') {
          if (!isPrivileged(user)) return fail(403, 'Insufficient permissions');
          const users = store.listUsers({
            role: query.role || null,
            isActive: query.isActive !== undefined ? query.isActive === 'true' : null,
            search: query.search || null,
          });
          return ok({ users });
        }

        if (segments.length === 1 && method === 'POST') {
          if (user.role !== 'ADMIN') return fail(403, 'Only administrators can create users');
          const errors = [];
          if (!body.name || String(body.name).trim().length < 2) errors.push({ field: 'name', message: 'Name must be at least 2 characters' });
          if (!validateEmail(body.email)) errors.push({ field: 'email', message: 'A valid email is required' });
          for (const m of validatePassword(body.password || '')) errors.push({ field: 'password', message: m });
          if (!ROLES.includes(body.role)) errors.push({ field: 'role', message: `Role must be one of ${ROLES.join(', ')}` });
          if (errors.length) return validationFail(errors);
          if (store.getUserByEmail(body.email)) return fail(409, 'An account with this email already exists');
          const created = store.createUser({
            name: String(body.name).trim(),
            email: String(body.email).toLowerCase(),
            passwordHash: hashPassword(body.password),
            role: body.role,
          });
          logActivity(user, 'USER_CREATED', null, created.userId, { email: created.email, role: created.role });
          return ok({ user: created }, 'User created successfully', 201);
        }

        const targetId = segments[1];
        if (!targetId) return fail(404, 'Route not found');

        if (segments.length === 2 && method === 'GET') {
          if (!isPrivileged(user) && user.userId !== targetId) return fail(403, 'Insufficient permissions');
          const target = store.getUserById(targetId);
          if (!target) return fail(404, 'User not found');
          return ok({ user: target });
        }

        if (segments.length === 2 && (method === 'PUT' || method === 'PATCH')) {
          const isSelf = user.userId === targetId;
          if (!isPrivileged(user) && !isSelf) return fail(403, 'Insufficient permissions');
          const target = store.getUserById(targetId);
          if (!target) return fail(404, 'User not found');
          const updates = {};
          if (body.name !== undefined) {
            if (String(body.name).trim().length < 2) return validationFail([{ field: 'name', message: 'Name must be at least 2 characters' }]);
            updates.name = String(body.name).trim();
          }
          if (body.role !== undefined || body.isActive !== undefined) {
            if (user.role !== 'ADMIN') return fail(403, 'Only administrators can change roles or account status');
          }
          if (body.role !== undefined) {
            if (!ROLES.includes(body.role)) return validationFail([{ field: 'role', message: `Role must be one of ${ROLES.join(', ')}` }]);
            const removingAdmin = target.role === 'ADMIN' && body.role !== 'ADMIN' && target.isActive;
            if (removingAdmin && store.countActiveAdmins(targetId) === 0) {
              return fail(400, 'Cannot remove the last active administrator');
            }
            updates.role = body.role;
          }
          if (body.isActive !== undefined) {
            const deactivatingAdmin = target.role === 'ADMIN' && body.isActive === false;
            if (deactivatingAdmin && store.countActiveAdmins(targetId) === 0) {
              return fail(400, 'Cannot deactivate the last active administrator');
            }
            updates.isActive = body.isActive === true;
          }
          const updated = store.updateUser(targetId, updates);
          if (updates.role !== undefined && updates.role !== target.role) {
            logActivity(user, 'ROLE_CHANGED', null, targetId, { previousRole: target.role, role: updates.role });
          }
          logActivity(user, 'USER_UPDATED', null, targetId, { fields: Object.keys(updates) });
          return ok({ user: updated }, 'User updated successfully');
        }

        if (segments.length === 3 && segments[2] === 'role' && method === 'PUT') {
          if (user.role !== 'ADMIN') return fail(403, 'Only administrators can change user roles');
          const target = store.getUserById(targetId);
          if (!target) return fail(404, 'User not found');
          if (!ROLES.includes(body.role)) return validationFail([{ field: 'role', message: `Role must be one of ${ROLES.join(', ')}` }]);
          if (target.role === 'ADMIN' && body.role !== 'ADMIN' && target.isActive && store.countActiveAdmins(targetId) === 0) {
            return fail(400, 'Cannot remove the last active administrator');
          }
          const updated = store.updateUser(targetId, { role: body.role });
          logActivity(user, 'ROLE_CHANGED', null, targetId, { previousRole: target.role, role: body.role });
          return ok({ user: updated }, 'User role updated successfully');
        }

        return fail(404, 'Route not found');
      }

      // ---------- notifications ----------
      if (segments[0] === 'notifications') {
        if (segments.length === 1 && method === 'GET') {
          const notifications = store.listNotifications(user.userId, {
            unreadOnly: query.unread === 'true',
            limit: 200,
          });
          return ok({ notifications, unreadCount: store.countUnread(user.userId) });
        }
        if (segments.length === 2 && segments[1] === 'unread-count' && method === 'GET') {
          return ok({ unreadCount: store.countUnread(user.userId) });
        }
        if (segments.length === 2 && segments[1] === 'read-all' && method === 'PUT') {
          const changed = store.markAllNotificationsRead(user.userId);
          return ok({ updated: changed, unreadCount: 0 }, 'All notifications marked as read');
        }
        if (segments.length === 3 && segments[2] === 'read' && method === 'PUT') {
          const existing = store.getNotificationById(segments[1]);
          if (!existing || existing.userId !== user.userId) return fail(404, 'Notification not found');
          const updated = store.markNotificationRead(segments[1], user.userId);
          return ok({ notification: updated, unreadCount: store.countUnread(user.userId) });
        }
        return fail(404, 'Route not found');
      }

      // ---------- activity ----------
      if (segments[0] === 'activity' && segments.length === 1 && method === 'GET') {
        let activities = store.listActivity({ ticketId: query.ticketId || null, actorId: query.actorId || null });
        if (user.role === 'CUSTOMER') {
          const ownTicketIds = new Set(store.listTickets().filter((t) => t.customerId === user.userId).map((t) => t.ticketId));
          activities = activities.filter((a) => (a.ticketId && ownTicketIds.has(a.ticketId)) || a.actorId === user.userId);
          activities = activities.filter((a) => a.type !== 'INTERNAL_NOTE_ADDED');
        } else if (user.role === 'SUPPORT_AGENT') {
          const assignedIds = new Set(store.listTickets().filter((t) => t.assigneeId === user.userId).map((t) => t.ticketId));
          activities = activities.filter((a) => a.actorId === user.userId || (a.ticketId && assignedIds.has(a.ticketId)));
        }
        const actorNames = {};
        for (const a of activities) {
          if (a.actorId && !actorNames[a.actorId]) {
            const u = store.getUserById(a.actorId);
            actorNames[a.actorId] = u ? u.name : a.actorName;
          }
        }
        activities = activities.map((a) => ({ ...a, actorName: actorNames[a.actorId] || a.actorName }));
        const { page, limit } = parsePagination(query);
        const { items, pagination } = paginate(activities, page, limit);
        return ok({ activities: items, pagination });
      }

      // ---------- dashboard ----------
      if (segments[0] === 'dashboard' && method === 'GET') {
        const scoped = scopedTickets(user, {});
        checkSlaForTickets(scoped);
        const all = store.listTickets();
        const byStatus = {};
        for (const s of STATUSES) byStatus[s] = 0;
        for (const t of scoped) byStatus[t.status] = (byStatus[t.status] || 0) + 1;
        const overdueTickets = scoped.filter(isOverdue);
        const recent = [...scoped].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);

        const data = {
          role: user.role,
          totalTickets: scoped.length,
          byStatus,
          openTickets: byStatus.OPEN || 0,
          inProgressTickets: byStatus.IN_PROGRESS || 0,
          pendingTickets: byStatus.PENDING || 0,
          resolvedTickets: byStatus.RESOLVED || 0,
          closedTickets: byStatus.CLOSED || 0,
          overdueTickets: overdueTickets.length,
          overdueList: enrichTickets(overdueTickets.slice(0, 10)),
          recentTickets: enrichTickets(recent),
        };

        if (user.role === 'SUPPORT_AGENT') {
          data.assignedTickets = all.filter((t) => t.assigneeId === user.userId).length;
          data.unassignedTickets = all.filter((t) => t.assigneeId === null && !['RESOLVED', 'CLOSED'].includes(t.status)).length;
          data.myResolved = all.filter((t) => t.assigneeId === user.userId && t.status === 'RESOLVED').length;
          data.myOverdue = all.filter((t) => t.assigneeId === user.userId && isOverdue(t)).length;
        }

        if (isPrivileged(user)) {
          const agents = store.listUsers({ role: 'SUPPORT_AGENT' });
          data.agentWorkload = agents.map((a) => {
            const mine = all.filter((t) => t.assigneeId === a.userId);
            return {
              agentId: a.userId,
              agentName: a.name,
              assigned: mine.length,
              open: mine.filter((t) => t.status === 'OPEN').length,
              inProgress: mine.filter((t) => t.status === 'IN_PROGRESS').length,
              resolved: mine.filter((t) => t.status === 'RESOLVED').length,
              overdue: mine.filter(isOverdue).length,
            };
          });
          const byPriority = {};
          for (const p of PRIORITIES) byPriority[p] = all.filter((t) => t.priority === p).length;
          data.byPriority = byPriority;
          const resolved = all.filter((t) => t.resolvedAt);
          const compliant = resolved.filter((t) => new Date(t.resolvedAt) <= new Date(t.slaDeadline)).length;
          data.slaCompliancePct = resolved.length ? Math.round((compliant / resolved.length) * 1000) / 10 : 100;
          data.unassignedTickets = all.filter((t) => t.assigneeId === null && !['RESOLVED', 'CLOSED'].includes(t.status)).length;
        }

        if (user.role === 'ADMIN') {
          const users = store.listUsers();
          data.totalUsers = users.length;
          data.activeUsers = users.filter((u) => u.isActive).length;
          const usersByRole = {};
          for (const r of ROLES) usersByRole[r] = users.filter((u) => u.role === r).length;
          data.usersByRole = usersByRole;
          data.agentCount = usersByRole.SUPPORT_AGENT || 0;
          const agentStats = users.filter((u) => u.role === 'SUPPORT_AGENT').map((a) => {
            const mine = all.filter((t) => t.assigneeId === a.userId);
            return { agentId: a.userId, agentName: a.name, assigned: mine.length, resolved: mine.filter((t) => t.status === 'RESOLVED').length };
          });
          data.agentStats = agentStats;
          data.recentActivity = store.listActivity({}).slice(0, 10);
        }

        return ok(data);
      }

      // ---------- reports ----------
      if (segments[0] === 'reports') {
        if (!isPrivileged(user)) return fail(403, 'Reports are available to managers and administrators');
        const all = store.listTickets();
        const filtered = applyTicketFilters(all, query);
        const usersById = {};
        for (const u of store.listUsers()) usersById[u.userId] = u;

        const byStatus = {};
        for (const s of STATUSES) byStatus[s] = filtered.filter((t) => t.status === s).length;
        const byPriority = {};
        for (const p of PRIORITIES) byPriority[p] = filtered.filter((t) => t.priority === p).length;
        const categories = [...new Set(filtered.map((t) => t.category))];
        const byCategory = {};
        for (const c of categories) byCategory[c] = filtered.filter((t) => t.category === c).length;

        const groupByDay = (dates) => {
          const map = {};
          for (const d of dates) {
            const day = d.slice(0, 10);
            map[day] = (map[day] || 0) + 1;
          }
          return Object.keys(map).sort().map((date) => ({ date, count: map[date] }));
        };
        const createdOverTime = groupByDay(filtered.map((t) => t.createdAt));
        const resolvedOverTime = groupByDay(filtered.filter((t) => t.resolvedAt).map((t) => t.resolvedAt));

        const resolvedTickets = filtered.filter((t) => t.resolvedAt);
        const avgResolutionHours = resolvedTickets.length
          ? resolvedTickets.reduce((sum, t) => sum + (new Date(t.resolvedAt) - new Date(t.createdAt)) / 3600000, 0) / resolvedTickets.length
          : 0;
        const compliant = resolvedTickets.filter((t) => new Date(t.resolvedAt) <= new Date(t.slaDeadline)).length;
        const slaCompliancePct = resolvedTickets.length ? Math.round((compliant / resolvedTickets.length) * 1000) / 10 : 100;
        const overdue = filtered.filter(isOverdue);

        const agentPerformance = store.listUsers({ role: 'SUPPORT_AGENT' }).map((a) => {
          const mine = filtered.filter((t) => t.assigneeId === a.userId);
          const mineResolved = mine.filter((t) => t.resolvedAt);
          const avg = mineResolved.length
            ? mineResolved.reduce((s, t) => s + (new Date(t.resolvedAt) - new Date(t.createdAt)) / 3600000, 0) / mineResolved.length
            : 0;
          return {
            agentId: a.userId,
            agentName: a.name,
            assigned: mine.length,
            resolved: mineResolved.length,
            overdue: mine.filter(isOverdue).length,
            avgResolutionHours: Math.round(avg * 10) / 10,
          };
        });

        if (segments.length === 2 && segments[1] === 'export.csv' && method === 'GET') {
          const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
          const header = ['Ticket ID', 'Title', 'Category', 'Priority', 'Status', 'Customer', 'Assignee', 'Created At', 'Updated At', 'SLA Deadline', 'Resolved At', 'Overdue'];
          const lines = [header.join(',')];
          for (const t of filtered) {
            lines.push([
              t.ticketId, t.title, t.category, t.priority, t.status,
              usersById[t.customerId] ? usersById[t.customerId].email : t.customerId,
              t.assigneeId ? (usersById[t.assigneeId] ? usersById[t.assigneeId].email : t.assigneeId) : '',
              t.createdAt, t.updatedAt, t.slaDeadline, t.resolvedAt || '', isOverdue(t) ? 'Yes' : 'No',
            ].map(esc).join(','));
          }
          return {
            status: 200,
            bodyText: lines.join('\n'),
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="clouddesk-report.csv"',
            },
          };
        }

        if (segments.length === 1 && method === 'GET') {
          return ok({
            filters: {
              from: query.from || null, to: query.to || null,
              status: query.status || null, priority: query.priority || null,
              category: query.category || null, agentId: query.agentId || null,
            },
            summary: {
              totalTickets: filtered.length,
              avgResolutionHours: Math.round(avgResolutionHours * 10) / 10,
              slaCompliancePct,
              overdueCount: overdue.length,
              resolvedCount: resolvedTickets.length,
            },
            byStatus,
            byPriority,
            byCategory,
            createdOverTime,
            resolvedOverTime,
            agentPerformance,
            overdueTickets: enrichTickets(overdue),
            agents: store.listUsers({ role: 'SUPPORT_AGENT' }).map((a) => ({ userId: a.userId, name: a.name })),
          });
        }
        return fail(404, 'Route not found');
      }

      // ---------- settings ----------
      if (segments[0] === 'settings') {
        if (segments.length === 1 && method === 'GET') {
          return ok({ settings: store.getSettings() });
        }
        if (segments.length === 1 && (method === 'PUT' || method === 'PATCH')) {
          if (user.role !== 'ADMIN') return fail(403, 'Only administrators can change settings');
          const errors = [];
          const updates = {};
          if (body.categories !== undefined) {
            if (!Array.isArray(body.categories) || body.categories.length === 0 || body.categories.some((c) => typeof c !== 'string' || !c.trim())) {
              errors.push({ field: 'categories', message: 'Categories must be a non-empty list of names' });
            } else updates.categories = body.categories.map((c) => c.trim());
          }
          if (body.priorities !== undefined) {
            if (!Array.isArray(body.priorities) || body.priorities.length === 0 || body.priorities.some((p) => !PRIORITIES.includes(p))) {
              errors.push({ field: 'priorities', message: `Priorities must be a non-empty subset of ${PRIORITIES.join(', ')}` });
            } else updates.priorities = [...new Set(body.priorities)];
          }
          if (body.slaHours !== undefined) {
            if (typeof body.slaHours !== 'object' || body.slaHours === null) {
              errors.push({ field: 'slaHours', message: 'SLA hours must be an object keyed by priority' });
            } else {
              const current = store.getSettings();
              const merged = { ...current.slaHours };
              for (const p of PRIORITIES) {
                if (body.slaHours[p] !== undefined) {
                  const v = Number(body.slaHours[p]);
                  if (!Number.isFinite(v) || v <= 0 || v > 24 * 90) errors.push({ field: `slaHours.${p}`, message: 'SLA hours must be a positive number' });
                  else merged[p] = v;
                }
              }
              updates.slaHours = merged;
            }
          }
          if (body.appName !== undefined) {
            if (!body.appName || String(body.appName).trim().length < 1) errors.push({ field: 'appName', message: 'App name is required' });
            else updates.appName = String(body.appName).trim();
          }
          if (errors.length) return validationFail(errors);
          const settings = store.setSettings(updates);
          logActivity(user, 'SETTINGS_UPDATED', null, null, { fields: Object.keys(updates) });
          return ok({ settings }, 'Settings updated successfully');
        }
        return fail(404, 'Route not found');
      }

      return fail(404, 'Route not found');
    } catch (error) {
      logger.error('Request failed', { error: error.message, path: req.path, method });
      return fail(500, 'Internal server error');
    }
  }

  return { handle };
}

module.exports = { createApp, ROLES, STATUSES, PRIORITIES };
