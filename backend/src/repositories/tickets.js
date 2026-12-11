const { v4: uuidv4 } = require('uuid');
const { BaseRepository } = require('./base');
const { config } = require('../config');
const { TICKET_STATUS, TICKET_PRIORITY, SLA_HOURS } = require('../utils/constants');

class TicketsRepository extends BaseRepository {
  constructor() {
    super(config.dynamodb.ticketsTable);
  }

  _ticketKey(ticketId) {
    return { PK: `TICKET#${ticketId}`, SK: `TICKET#${ticketId}` };
  }

  _customerTicketsKey(customerId) {
    return { PK: `CUSTOMER#${customerId}`, SK: `TICKET#` };
  }

  _assigneeTicketsKey(assigneeId) {
    return { PK: `AGENT#${assigneeId}`, SK: `TICKET#` };
  }

  _statusIndexKey(status) {
    return { PK: `STATUS#${status}`, SK: `TICKET#` };
  }

  _priorityIndexKey(priority) {
    return { PK: `PRIORITY#${priority}`, SK: `TICKET#` };
  }

  _calculateSlaDeadline(priority) {
    const hours = SLA_HOURS[priority] || SLA_HOURS[TICKET_PRIORITY.MEDIUM];
    const deadline = new Date();
    deadline.setHours(deadline.getHours() + hours);
    return deadline.toISOString();
  }

  async create(ticketData) {
    const ticketId = uuidv4();
    const now = new Date().toISOString();
    const priority = ticketData.priority || TICKET_PRIORITY.MEDIUM;
    const slaDeadline = this._calculateSlaDeadline(priority);

    const item = {
      PK: `TICKET#${ticketId}`,
      SK: `TICKET#${ticketId}`,
      GSI1PK: `CUSTOMER#${ticketData.customerId}`,
      GSI1SK: `TICKET#${now}`,
      GSI2PK: ticketData.assigneeId ? `AGENT#${ticketData.assigneeId}` : 'AGENT#UNASSIGNED',
      GSI2SK: `TICKET#${now}`,
      GSI3PK: `STATUS#${TICKET_STATUS.OPEN}`,
      GSI3SK: `TICKET#${now}`,
      GSI4PK: `PRIORITY#${priority}`,
      GSI4SK: `TICKET#${now}`,
      ticketId,
      title: ticketData.title,
      description: ticketData.description,
      status: TICKET_STATUS.OPEN,
      priority,
      customerId: ticketData.customerId,
      assigneeId: ticketData.assigneeId || null,
      slaDeadline,
      slaBreached: false,
      slaWarningSent: false,
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
      closedAt: null,
    };
    await this.put(item);
    return this._toTicket(item);
  }

  async getById(ticketId) {
    const item = await this.get(this._ticketKey(ticketId));
    return item ? this._toTicket(item) : null;
  }

  async getByCustomer(customerId, { limit = 20, lastKey = null, status = null } = {}) {
    const params = {
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `CUSTOMER#${customerId}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (status) {
      params.FilterExpression = '#status = :status';
      params.ExpressionAttributeNames = { '#status': 'status' };
      params.ExpressionAttributeValues[':status'] = status;
    }

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      tickets: result.items.map(this._toTicket),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async getByAssignee(assigneeId, { limit = 20, lastKey = null, status = null } = {}) {
    const params = {
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk',
      ExpressionAttributeValues: { ':pk': `AGENT#${assigneeId}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (status) {
      params.FilterExpression = '#status = :status';
      params.ExpressionAttributeNames = { '#status': 'status' };
      params.ExpressionAttributeValues[':status'] = status;
    }

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      tickets: result.items.map(this._toTicket),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async getByStatus(status, { limit = 20, lastKey = null } = {}) {
    const params = {
      IndexName: 'GSI3',
      KeyConditionExpression: 'GSI3PK = :pk',
      ExpressionAttributeValues: { ':pk': `STATUS#${status}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      tickets: result.items.map(this._toTicket),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async getByPriority(priority, { limit = 20, lastKey = null } = {}) {
    const params = {
      IndexName: 'GSI4',
      KeyConditionExpression: 'GSI4PK = :pk',
      ExpressionAttributeValues: { ':pk': `PRIORITY#${priority}` },
      Limit: limit,
      ScanIndexForward: false,
    };

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      tickets: result.items.map(this._toTicket),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async getAll({ limit = 20, lastKey = null, status = null, priority = null, assigneeId = null } = {}) {
    const params = {
      Limit: limit,
    };

    const filters = [];
    const exprValues = {};
    const exprNames = {};

    if (status) {
      filters.push('#status = :status');
      exprValues[':status'] = status;
      exprNames['#status'] = 'status';
    }
    if (priority) {
      filters.push('#priority = :priority');
      exprValues[':priority'] = priority;
      exprNames['#priority'] = 'priority';
    }
    if (assigneeId) {
      filters.push('assigneeId = :assigneeId');
      exprValues[':assigneeId'] = assigneeId;
    }

    if (filters.length > 0) {
      params.FilterExpression = filters.join(' AND ');
      params.ExpressionAttributeValues = exprValues;
      if (Object.keys(exprNames).length > 0) {
        params.ExpressionAttributeNames = exprNames;
      }
    }

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.scan(params);
    return {
      tickets: result.items.map(this._toTicket),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async update(ticketId, updates) {
    const now = new Date().toISOString();
    const updateExpressions = [];
    const expressionAttributeValues = { ':updatedAt': now };
    const expressionAttributeNames = {};

    const gsiUpdates = [];

    if (updates.title !== undefined) {
      updateExpressions.push('#title = :title');
      expressionAttributeValues[':title'] = updates.title;
      expressionAttributeNames['#title'] = 'title';
    }
    if (updates.description !== undefined) {
      updateExpressions.push('#description = :description');
      expressionAttributeValues[':description'] = updates.description;
      expressionAttributeNames['#description'] = 'description';
    }
    if (updates.status !== undefined) {
      updateExpressions.push('#status = :status');
      expressionAttributeValues[':status'] = updates.status;
      expressionAttributeNames['#status'] = 'status';
      gsiUpdates.push({ pk: 'GSI3PK', sk: 'GSI3SK', value: `STATUS#${updates.status}` });
      if (updates.status === TICKET_STATUS.RESOLVED) {
        updateExpressions.push('resolvedAt = :resolvedAt');
        expressionAttributeValues[':resolvedAt'] = now;
      } else if (updates.status === TICKET_STATUS.CLOSED) {
        updateExpressions.push('closedAt = :closedAt');
        expressionAttributeValues[':closedAt'] = now;
      }
    }
    if (updates.priority !== undefined) {
      updateExpressions.push('#priority = :priority');
      expressionAttributeValues[':priority'] = updates.priority;
      expressionAttributeNames['#priority'] = 'priority';
      gsiUpdates.push({ pk: 'GSI4PK', sk: 'GSI4SK', value: `PRIORITY#${updates.priority}` });
      const newSlaDeadline = this._calculateSlaDeadline(updates.priority);
      updateExpressions.push('slaDeadline = :slaDeadline');
      expressionAttributeValues[':slaDeadline'] = newSlaDeadline;
      updateExpressions.push('slaBreached = :slaBreached');
      expressionAttributeValues[':slaBreached'] = false;
      updateExpressions.push('slaWarningSent = :slaWarningSent');
      expressionAttributeValues[':slaWarningSent'] = false;
    }
    if (updates.assigneeId !== undefined) {
      updateExpressions.push('assigneeId = :assigneeId');
      expressionAttributeValues[':assigneeId'] = updates.assigneeId;
      const agentPk = updates.assigneeId ? `AGENT#${updates.assigneeId}` : 'AGENT#UNASSIGNED';
      gsiUpdates.push({ pk: 'GSI2PK', sk: 'GSI2SK', value: agentPk });
    }
    if (updates.slaBreached !== undefined) {
      updateExpressions.push('slaBreached = :slaBreached');
      expressionAttributeValues[':slaBreached'] = updates.slaBreached;
    }
    if (updates.slaWarningSent !== undefined) {
      updateExpressions.push('slaWarningSent = :slaWarningSent');
      expressionAttributeValues[':slaWarningSent'] = updates.slaWarningSent;
    }

    if (updateExpressions.length === 0) {
      return this.getById(ticketId);
    }

    updateExpressions.push('#updatedAt = :updatedAt');
    expressionAttributeNames['#updatedAt'] = 'updatedAt';

    for (const gsi of gsiUpdates) {
      updateExpressions.push(`${gsi.pk} = :${gsi.pk}, ${gsi.sk} = :${gsi.sk}`);
      expressionAttributeValues[`:${gsi.pk}`] = gsi.value;
      expressionAttributeValues[`:${gsi.sk}`] = now;
    }

    const item = await this.update(
      this._ticketKey(ticketId),
      `SET ${updateExpressions.join(', ')}`,
      expressionAttributeValues,
      expressionAttributeNames
    );
    return this._toTicket(item);
  }

  async delete(ticketId) {
    return this.delete(this._ticketKey(ticketId));
  }

  async getOverdueTickets({ limit = 50 } = {}) {
    const now = new Date().toISOString();
    const params = {
      FilterExpression: 'slaDeadline < :now AND slaBreached = :breached AND #status IN (:open, :inProgress, :waiting)',
      ExpressionAttributeValues: {
        ':now': now,
        ':breached': false,
        ':open': TICKET_STATUS.OPEN,
        ':inProgress': TICKET_STATUS.IN_PROGRESS,
        ':waiting': TICKET_STATUS.WAITING_FOR_CUSTOMER,
      },
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      Limit: limit,
    };

    const result = await this.scan(params);
    return result.items.map(this._toTicket);
  }

  async getTicketsNeedingWarning({ limit = 50 } = {}) {
    const warningTime = new Date();
    warningTime.setHours(warningTime.getHours() + 1);
    const warningTimeIso = warningTime.toISOString();
    const now = new Date().toISOString();

    const params = {
      FilterExpression: 'slaDeadline BETWEEN :now AND :warningTime AND slaWarningSent = :warningSent AND #status IN (:open, :inProgress, :waiting)',
      ExpressionAttributeValues: {
        ':now': now,
        ':warningTime': warningTimeIso,
        ':warningSent': false,
        ':open': TICKET_STATUS.OPEN,
        ':inProgress': TICKET_STATUS.IN_PROGRESS,
        ':waiting': TICKET_STATUS.WAITING_FOR_CUSTOMER,
      },
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      Limit: limit,
    };

    const result = await this.scan(params);
    return result.items.map(this._toTicket);
  }

  _toTicket(item) {
    return {
      ticketId: item.ticketId,
      title: item.title,
      description: item.description,
      status: item.status,
      priority: item.priority,
      customerId: item.customerId,
      assigneeId: item.assigneeId,
      slaDeadline: item.slaDeadline,
      slaBreached: item.slaBreached,
      slaWarningSent: item.slaWarningSent,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      resolvedAt: item.resolvedAt,
      closedAt: item.closedAt,
    };
  }
}

module.exports = { TicketsRepository };