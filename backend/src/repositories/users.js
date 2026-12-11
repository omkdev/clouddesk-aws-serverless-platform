const { v4: uuidv4 } = require('uuid');
const { BaseRepository } = require('./base');
const { config } = require('../config');
const { USER_ROLES } = require('../utils/constants');

class UsersRepository extends BaseRepository {
  constructor() {
    super(config.dynamodb.usersTable);
  }

  _userKey(userId) {
    return { PK: `USER#${userId}`, SK: `USER#${userId}` };
  }

  _emailIndexKey(email) {
    return { PK: `EMAIL#${email.toLowerCase()}`, SK: `EMAIL#${email.toLowerCase()}` };
  }

  async create(userData) {
    const userId = uuidv4();
    const now = new Date().toISOString();
    const role = userData.role || USER_ROLES.CUSTOMER;
    const item = {
      PK: `USER#${userId}`,
      SK: `USER#${userId}`,
      GSI1PK: `EMAIL#${userData.email.toLowerCase()}`,
      GSI1SK: `EMAIL#${userData.email.toLowerCase()}`,
      GSI2PK: `ROLE#${role}`,
      GSI2SK: `USER#${userId}`,
      userId,
      email: userData.email.toLowerCase(),
      name: userData.name,
      role,
      passwordHash: userData.passwordHash,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    await this.put(item);
    return this._toUser(item);
  }

  async getById(userId) {
    const item = await this.get(this._userKey(userId));
    return item ? this._toUser(item) : null;
  }

  async getByEmail(email) {
    const result = await this.query({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `EMAIL#${email.toLowerCase()}` },
      Limit: 1,
    });
    return result.items.length > 0 ? this._toUser(result.items[0]) : null;
  }

  async update(userId, updates) {
    const now = new Date().toISOString();
    const updateExpressions = [];
    const expressionAttributeValues = { ':updatedAt': now };
    const expressionAttributeNames = {};

    if (updates.name !== undefined) {
      updateExpressions.push('#name = :name');
      expressionAttributeValues[':name'] = updates.name;
      expressionAttributeNames['#name'] = 'name';
    }
    if (updates.role !== undefined) {
      updateExpressions.push('#role = :role');
      expressionAttributeValues[':role'] = updates.role;
      expressionAttributeNames['#role'] = 'role';
      updateExpressions.push('GSI2PK = :gsi2pk');
      expressionAttributeValues[':gsi2pk'] = `ROLE#${updates.role}`;
    }
    if (updates.isActive !== undefined) {
      updateExpressions.push('#isActive = :isActive');
      expressionAttributeValues[':isActive'] = updates.isActive;
      expressionAttributeNames['#isActive'] = 'isActive';
    }
    if (updates.passwordHash !== undefined) {
      updateExpressions.push('passwordHash = :passwordHash');
      expressionAttributeValues[':passwordHash'] = updates.passwordHash;
    }

    if (updateExpressions.length === 0) {
      return this.getById(userId);
    }

    updateExpressions.push('#updatedAt = :updatedAt');
    expressionAttributeNames['#updatedAt'] = 'updatedAt';

    const item = await this.update(
      this._userKey(userId),
      `SET ${updateExpressions.join(', ')}`,
      expressionAttributeValues,
      expressionAttributeNames
    );
    return this._toUser(item);
  }

  async delete(userId) {
    return this.delete(this._userKey(userId));
  }

  async list({ limit = 20, lastKey = null, role = null, isActive = null } = {}) {
    let params;
    if (role) {
      params = {
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk',
        ExpressionAttributeValues: { ':pk': `ROLE#${role}` },
        Limit: limit,
      };
      if (isActive !== null) {
        params.FilterExpression = 'isActive = :isActive';
        params.ExpressionAttributeValues[':isActive'] = isActive;
      }
    } else {
      params = {
        Limit: limit,
      };
      const filters = [];
      if (isActive !== null) {
        filters.push('isActive = :isActive');
        params.ExpressionAttributeValues = { ':isActive': isActive };
      }
      if (filters.length > 0) {
        params.FilterExpression = filters.join(' AND ');
      }
    }

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      users: result.items.map(this._toUser),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  _toUser(item) {
    return {
      userId: item.userId,
      email: item.email,
      name: item.name,
      role: item.role,
      isActive: item.isActive,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }
}

module.exports = { UsersRepository };