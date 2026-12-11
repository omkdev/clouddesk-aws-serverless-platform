const { usersRepository } = require('../repositories');
const { ticketsRepository } = require('../repositories');
const { commentsRepository } = require('../repositories');
const { activityRepository } = require('../repositories');

const { validate, schemas } = require('../utils/validation');
const { logger } = require('../utils/logger');
const { successResponse, errorResponse, validationErrorResponse, unauthorizedResponse, forbiddenResponse, notFoundResponse } = require('../utils/response');
const { authenticate } = require('../middleware/auth');
const { canAccessTicket, canModifyTicket, canAssignTicket, canManageUsers, canViewAllTickets, USER_ROLES } = require('../middleware/authorization');
const { TICKET_STATUS, TICKET_PRIORITY, ACTIVITY_TYPES } = require('../utils/constants');
const { v4: uuidv4 } = require('uuid');

const {
  generatePresignedUploadUrl,
  generatePresignedDownloadUrl,
  validateAttachment,
} = require('../services/s3');

const {
  sendTicketCreatedNotification,
  sendTicketAssignedNotification,
  sendTicketUpdatedNotification,
  sendCommentAddedNotification,
} = require('../services/sqs');

module.exports = {
  usersRepository,
  ticketsRepository,
  commentsRepository,
  activityRepository,
  validate,
  schemas,
  logger,
  successResponse,
  errorResponse,
  validationErrorResponse,
  unauthorizedResponse,
  forbiddenResponse,
  notFoundResponse,
  authenticate,
  canAccessTicket,
  canModifyTicket,
  canAssignTicket,
  canManageUsers,
  canViewAllTickets,
  USER_ROLES,
  TICKET_STATUS,
  TICKET_PRIORITY,
  ACTIVITY_TYPES,
  uuidv4,
  generatePresignedUploadUrl,
  generatePresignedDownloadUrl,
  validateAttachment,
  sendTicketCreatedNotification,
  sendTicketAssignedNotification,
  sendTicketUpdatedNotification,
  sendCommentAddedNotification,
};