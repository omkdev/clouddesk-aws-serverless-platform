const config = {
  aws: {
    region: process.env.AWS_REGION || 'ap-south-1',
  },
  dynamodb: {
    usersTable: process.env.USERS_TABLE || 'clouddesk-users',
    ticketsTable: process.env.TICKETS_TABLE || 'clouddesk-tickets',
    commentsTable: process.env.COMMENTS_TABLE || 'clouddesk-comments',
    activityTable: process.env.ACTIVITY_TABLE || 'clouddesk-activity',
  },
  cognito: {
    userPoolId: process.env.USER_POOL_ID || '',
    clientId: process.env.CLIENT_ID || '',
    region: process.env.AWS_REGION || 'ap-south-1',
  },
  s3: {
    attachmentsBucket: process.env.ATTACHMENTS_BUCKET || 'clouddesk-attachments',
    presignedUrlExpiry: parseInt(process.env.PRESIGNED_URL_EXPIRY || '3600', 10),
  },
  sqs: {
    notificationsQueueUrl: process.env.NOTIFICATIONS_QUEUE_URL || '',
    dlqUrl: process.env.DLQ_URL || '',
  },
  eventbridge: {
    slaScheduleExpression: process.env.SLA_SCHEDULE_EXPRESSION || 'rate(5 minutes)',
  },
  app: {
    environment: process.env.NODE_ENV || 'development',
    corsOrigin: process.env.CORS_ORIGIN || '*',
  },
};

module.exports = { config };