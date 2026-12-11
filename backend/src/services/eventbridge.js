const { EventBridgeClient, PutRuleCommand, PutTargetsCommand, RemoveTargetsCommand, DeleteRuleCommand } = require('@aws-sdk/client-eventbridge');
const { config } = require('../config');
const { logger } = require('../utils/logger');

const eventBridgeClient = new EventBridgeClient({ region: config.aws.region });

const SLA_RULE_NAME = 'clouddesk-sla-monitoring';
const SLA_LAMBDA_ARN = process.env.SLA_LAMBDA_ARN;

const createSlaMonitoringRule = async () => {
  if (!SLA_LAMBDA_ARN) {
    logger.warn('SLA Lambda ARN not configured, skipping EventBridge rule creation');
    return false;
  }

  try {
    await eventBridgeClient.send(new PutRuleCommand({
      Name: SLA_RULE_NAME,
      ScheduleExpression: config.eventbridge.slaScheduleExpression,
      State: 'ENABLED',
      Description: 'CloudDesk SLA monitoring - checks for overdue tickets and sends warnings',
    }));

    await eventBridgeClient.send(new PutTargetsCommand({
      Rule: SLA_RULE_NAME,
      Targets: [
        {
          Id: 'sla-monitor-lambda',
          Arn: SLA_LAMBDA_ARN,
        },
      ],
    }));

    logger.info('SLA monitoring EventBridge rule created');
    return true;
  } catch (error) {
    logger.error('Failed to create SLA monitoring rule', { error: error.message });
    return false;
  }
};

const deleteSlaMonitoringRule = async () => {
  try {
    await eventBridgeClient.send(new RemoveTargetsCommand({
      Rule: SLA_RULE_NAME,
      Ids: ['sla-monitor-lambda'],
    }));
    await eventBridgeClient.send(new DeleteRuleCommand({
      Name: SLA_RULE_NAME,
    }));
    logger.info('SLA monitoring EventBridge rule deleted');
    return true;
  } catch (error) {
    logger.error('Failed to delete SLA monitoring rule', { error: error.message });
    return false;
  }
};

module.exports = {
  createSlaMonitoringRule,
  deleteSlaMonitoringRule,
  SLA_RULE_NAME,
};