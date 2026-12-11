export const ROLES = {
  CUSTOMER: 'CUSTOMER',
  SUPPORT_AGENT: 'SUPPORT_AGENT',
  MANAGER: 'MANAGER',
  ADMIN: 'ADMIN',
};

export const ROLE_LABELS = {
  CUSTOMER: 'Customer',
  SUPPORT_AGENT: 'Support Agent',
  MANAGER: 'Manager',
  ADMIN: 'Admin',
};

export const STATUSES = ['OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED'];
export const STATUS_LABELS = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  PENDING: 'Pending',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
};

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const PRIORITY_LABELS = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status || '—';
}

export function priorityLabel(priority) {
  return PRIORITY_LABELS[priority] || priority || '—';
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || role || '—';
}

export function statusColor(status) {
  switch (status) {
    case 'OPEN': return 'blue';
    case 'IN_PROGRESS': return 'yellow';
    case 'PENDING': return 'yellow';
    case 'RESOLVED': return 'green';
    case 'CLOSED': return 'gray';
    default: return 'gray';
  }
}

export function priorityColor(priority) {
  switch (priority) {
    case 'URGENT': return 'red';
    case 'HIGH': return 'red';
    case 'MEDIUM': return 'yellow';
    case 'LOW': return 'gray';
    default: return 'gray';
  }
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatHours(hours) {
  if (hours === null || hours === undefined || Number.isNaN(Number(hours))) return '—';
  const h = Number(hours);
  if (h < 24) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

export const ACTIVITY_LABELS = {
  TICKET_CREATED: 'Ticket created',
  TICKET_UPDATED: 'Ticket updated',
  TICKET_ASSIGNED: 'Ticket assigned',
  TICKET_CLAIMED: 'Ticket claimed',
  TICKET_REOPENED: 'Ticket reopened',
  TICKET_STATUS_CHANGED: 'Status changed',
  TICKET_PRIORITY_CHANGED: 'Priority changed',
  TICKET_RESOLVED: 'Ticket resolved',
  COMMENT_ADDED: 'Comment added',
  INTERNAL_NOTE_ADDED: 'Internal note added',
  ATTACHMENT_UPLOADED: 'Attachment uploaded',
  SLA_WARNING: 'SLA warning',
  SLA_BREACHED: 'SLA breached',
  USER_CREATED: 'User created',
  USER_UPDATED: 'User updated',
  ROLE_CHANGED: 'Role changed',
  PASSWORD_CHANGED: 'Password changed',
  SETTINGS_UPDATED: 'Settings updated',
};

export function activityLabel(type) {
  return ACTIVITY_LABELS[type] || type || 'Activity';
}
