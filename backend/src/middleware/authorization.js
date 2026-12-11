const { USER_ROLES } = require('../utils/constants');
const { ticketsRepository } = require('../repositories');

const ROLE_HIERARCHY = {
  [USER_ROLES.CUSTOMER]: 1,
  [USER_ROLES.SUPPORT_AGENT]: 2,
  [USER_ROLES.MANAGER]: 3,
  [USER_ROLES.ADMIN]: 4,
};

const hasRole = (userRole, requiredRole) => {
  return ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[requiredRole];
};

const canAccessTicket = async (user, ticketId) => {
  if (!user || !ticketId) return false;

  if (hasRole(user.role, USER_ROLES.ADMIN)) return true;
  if (hasRole(user.role, USER_ROLES.MANAGER)) return true;

  const ticket = await ticketsRepository.getById(ticketId);
  if (!ticket) return false;

  if (user.role === USER_ROLES.CUSTOMER) {
    return ticket.customerId === user.userId;
  }

  if (user.role === USER_ROLES.SUPPORT_AGENT) {
    return ticket.assigneeId === user.userId || ticket.assigneeId === null;
  }

  return false;
};

const canModifyTicket = async (user, ticketId) => {
  if (!user || !ticketId) return false;

  if (hasRole(user.role, USER_ROLES.ADMIN)) return true;
  if (hasRole(user.role, USER_ROLES.MANAGER)) return true;

  const ticket = await ticketsRepository.getById(ticketId);
  if (!ticket) return false;

  if (user.role === USER_ROLES.CUSTOMER) {
    return ticket.customerId === user.userId && [ 'OPEN', 'WAITING_FOR_CUSTOMER' ].includes(ticket.status);
  }

  if (user.role === USER_ROLES.SUPPORT_AGENT) {
    return ticket.assigneeId === user.userId || ticket.assigneeId === null;
  }

  return false;
};

const canAssignTicket = (user) => {
  return hasRole(user.role, USER_ROLES.SUPPORT_AGENT);
};

const canManageUsers = (user) => {
  return hasRole(user.role, USER_ROLES.MANAGER);
};

const canViewAllTickets = (user) => {
  return hasRole(user.role, USER_ROLES.MANAGER);
};

const canViewAnalytics = (user) => {
  return hasRole(user.role, USER_ROLES.MANAGER);
};

const requireRole = (...allowedRoles) => {
  return (user) => {
    if (!user) return false;
    return allowedRoles.includes(user.role);
  };
};

module.exports = {
  hasRole,
  canAccessTicket,
  canModifyTicket,
  canAssignTicket,
  canManageUsers,
  canViewAllTickets,
  canViewAnalytics,
  requireRole,
  USER_ROLES,
};