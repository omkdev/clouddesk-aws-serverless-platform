const { v4: uuidv4 } = require('uuid');
const { BaseRepository } = require('./base');
const { config } = require('../config');

class CommentsRepository extends BaseRepository {
  constructor() {
    super(config.dynamodb.commentsTable);
  }

  _commentKey(commentId) {
    return { PK: `COMMENT#${commentId}`, SK: `COMMENT#${commentId}` };
  }

  _ticketCommentsKey(ticketId) {
    return { PK: `TICKET#${ticketId}`, SK: `COMMENT#` };
  }

  async create(commentData) {
    const commentId = uuidv4();
    const now = new Date().toISOString();

    const item = {
      PK: `COMMENT#${commentId}`,
      SK: `COMMENT#${commentId}`,
      GSI1PK: `TICKET#${commentData.ticketId}`,
      GSI1SK: `COMMENT#${now}`,
      commentId,
      ticketId: commentData.ticketId,
      authorId: commentData.authorId,
      content: commentData.content,
      isInternal: commentData.isInternal || false,
      createdAt: now,
      updatedAt: now,
    };
    await this.put(item);
    return this._toComment(item);
  }

  async getById(commentId) {
    const item = await this.get(this._commentKey(commentId));
    return item ? this._toComment(item) : null;
  }

  async getByTicket(ticketId, { limit = 50, lastKey = null, includeInternal = false } = {}) {
    const params = {
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': `TICKET#${ticketId}` },
      Limit: limit,
      ScanIndexForward: true,
    };

    if (!includeInternal) {
      params.FilterExpression = 'isInternal = :isInternal';
      params.ExpressionAttributeValues[':isInternal'] = false;
    }

    if (lastKey) {
      params.ExclusiveStartKey = JSON.parse(decodeURIComponent(lastKey));
    }

    const result = await this.query(params);
    return {
      comments: result.items.map(this._toComment),
      lastKey: result.lastEvaluatedKey ? encodeURIComponent(JSON.stringify(result.lastEvaluatedKey)) : null,
    };
  }

  async update(commentId, content) {
    const now = new Date().toISOString();
    const item = await this.update(
      this._commentKey(commentId),
      'SET content = :content, updatedAt = :updatedAt',
      { ':content': content, ':updatedAt': now },
      { '#content': 'content' }
    );
    return this._toComment(item);
  }

  async delete(commentId) {
    return this.delete(this._commentKey(commentId));
  }

  _toComment(item) {
    return {
      commentId: item.commentId,
      ticketId: item.ticketId,
      authorId: item.authorId,
      content: item.content,
      isInternal: item.isInternal,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    };
  }
}

module.exports = { CommentsRepository };