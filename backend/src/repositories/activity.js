const { v4: uuidv4 } = require('uuid');
const { BaseRepository } = require('./base');
const { config } = require('../config');

class ActivityRepository extends BaseRepository {
  constructor() {
    super(config.dynamodb.activityTable);
  }

  _activityKey(activityId) {
    return { PK: `ACTIVITY#${activityId}`, SK: `ACTIVITY#${activityId}` };
  }

  _ticketActivityKey(ticketId) {
    return { PK: `TICKET#${ticketId}`, SK: `ACTIVITY#` };
  }

  _userActivityKey(userId) {
    return { PK: `USER#${userId}`, SK: `ACTIVITY#` };
  }

  async create(activityData) {
    const activityId = uuidv4();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

    const item = {
      PK: `ACTIVITY#${activityId}`,
      SK: `ACTIVITY#${activityId}`,
      GSI1PK: `TICKET#${activityData.ticketId}`,
      GSI1SK: `ACTIVITY#${now}`,
      GSI2PK: `USER#${activityData.userId}`,
      GSI2SK: `ACTIVITY#${now}`,
      activityId,
      ticketId: activityData.ticketId,
      userId: activityData.userId,
      type: activityData.type,
      metadata: activityData.metadata || {},
      createdAt: now,
      expiresAt,
    };
    await this.put(item);
    return this._toActivity(item);
  }

  async getByTicket(ticketId, { limit = 50, lastKey = null } = {}) {
    const params = {
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `TICKET#${ticketId}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      activities: result.items.map(this._toActivity),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async getByUser(userId, { limit = 50, lastKey = null } = {}) {
    const params = {
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `USER#${userId}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      activities: result.items.map(this._toActivity),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  _toActivity(item) {
    return {
      activityId: item.activityId,
      ticketId: item.ticketId,
      userId: item.userId,
      type: item.type,
      metadata: item.metadata,
      createdAt: item.createdAt,
      expiresAt: item.expiresAt,
    };
  }
}

module.exports = { ActivityRepository };