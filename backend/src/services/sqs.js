const { SQSClient, SendMessageCommand, ReceiveMessageCommand, DeleteMessageCommand } = require('@aws-sdk/client-sqs');
const { config } = require('../config');
const { logger } = require('../utils/logger');
const { NOTIFICATION_TYPES } = require('../utils/constants');

const sqsClient = new SQSClient({ region: config.aws.region });

const sendNotification = async (notification) => {
  if (!config.sqs.notificationsQueueUrl) {
    logger.warn('Notifications queue URL not configured, skipping notification');
    return false;
  }

  const messageBody = {
    ...notification,
    timestamp: new Date().toISOString(),
    idempotencyKey: `${notification.type}-${notification.ticketId}-${notification.recipientId}-${Date.now()}`,
  };

  const command = new SendMessageCommand({
    QueueUrl: config.sqs.notificationsQueueUrl,
    MessageBody: JSON.stringify(messageBody),
    MessageAttributes: {
      notificationType: {
        DataType: 'String',
        StringValue: notification.type,
      },
    },
  });

  try {
    await sqsClient.send(command);
    logger.info('Notification sent', { type: notification.type, ticketId: notification.ticketId });
    return true;
  } catch (error) {
    logger.error('Failed to send notification', { error: error.message, notification });
    return false;
  }
};

const sendTicketCreatedNotification = async (ticket, recipientId) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.TICKET_CREATED,
    ticketId: ticket.ticketId,
    recipientId,
    subject: `New Ticket Created: ${ticket.title}`,
    message: `Your ticket "${ticket.title}" has been created with priority ${ticket.priority}.`,
  });
};

const sendTicketAssignedNotification = async (ticket, assigneeId) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.TICKET_ASSIGNED,
    ticketId: ticket.ticketId,
    recipientId: assigneeId,
    subject: `Ticket Assigned: ${ticket.title}`,
    message: `You have been assigned to ticket "${ticket.title}" (${ticket.priority} priority).`,
  });
};

const sendTicketUpdatedNotification = async (ticket, recipientId, changes) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.TICKET_UPDATED,
    ticketId: ticket.ticketId,
    recipientId,
    subject: `Ticket Updated: ${ticket.title}`,
    message: `Ticket "${ticket.title}" has been updated. Changes: ${Object.keys(changes).join(', ')}`,
  });
};

const sendCommentAddedNotification = async (ticket, comment, recipientId, authorName) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.COMMENT_ADDED,
    ticketId: ticket.ticketId,
    recipientId,
    subject: `New Comment on Ticket: ${ticket.title}`,
    message: `${authorName} added a comment to ticket "${ticket.title}".`,
  });
};

const sendSlaWarningNotification = async (ticket, recipientId) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.SLA_WARNING,
    ticketId: ticket.ticketId,
    recipientId,
    subject: `SLA Warning: ${ticket.title}`,
    message: `Ticket "${ticket.title}" is approaching its SLA deadline (${ticket.priority} priority).`,
  });
};

const sendSlaBreachedNotification = async (ticket, recipientId) => {
  return sendNotification({
    type: NOTIFICATION_TYPES.SLA_BREACHED,
    ticketId: ticket.ticketId,
    recipientId,
    subject: `SLA Breached: ${ticket.title}`,
    message: `Ticket "${ticket.title}" has breached its SLA deadline. Immediate attention required.`,
  });
};

const processNotifications = async (handler) => {
  if (!config.sqs.notificationsQueueUrl) {
    logger.warn('Notifications queue URL not configured');
    return { processed: 0, failed: 0 };
  }

  const command = new ReceiveMessageCommand({
    QueueUrl: config.sqs.notificationsQueueUrl,
    MaxNumberOfMessages: 10,
    WaitTimeSeconds: 20,
    VisibilityTimeout: 60,
  });

  try {
    const response = await sqsClient.send(command);
    const messages = response.Messages || [];

    let processed = 0;
    let failed = 0;

    for (const message of messages) {
      try {
        const notification = JSON.parse(message.Body);
        await handler(notification);
        await deleteMessage(message.ReceiptHandle);
        processed++;
      } catch (error) {
        logger.error('Failed to process notification', { error: error.message, messageId: message.MessageId });
        failed++;
      }
    }

    return { processed, failed };
  } catch (error) {
    logger.error('Error receiving notifications', { error: error.message });
    return { processed: 0, failed: 0 };
  }
};

const deleteMessage = async (receiptHandle) => {
  const command = new DeleteMessageCommand({
    QueueUrl: config.sqs.notificationsQueueUrl,
    ReceiptHandle: receiptHandle,
  });
  await sqsClient.send(command);
};

module.exports = {
  sendNotification,
  sendTicketCreatedNotification,
  sendTicketAssignedNotification,
  sendTicketUpdatedNotification,
  sendCommentAddedNotification,
  sendSlaWarningNotification,
  sendSlaBreachedNotification,
  processNotifications,
  deleteMessage,
};