const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, GetCommand, UpdateCommand, DeleteCommand, QueryCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { config } = require('../config');
const { logger } = require('../utils/logger');

const client = new DynamoDBClient({ region: config.aws.region });
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

class BaseRepository {
  constructor(tableName) {
    this.tableName = tableName;
  }

  async put(item) {
    try {
      await docClient.send(new PutCommand({
        TableName: this.tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK)',
      }));
      return item;
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        throw new Error('Item already exists');
      }
      logger.error('DynamoDB put error', { table: this.tableName, error: error.message });
      throw error;
    }
  }

  async get(key) {
    try {
      const result = await docClient.send(new GetCommand({
        TableName: this.tableName,
        Key: key,
      }));
      return result.Item || null;
    } catch (error) {
      logger.error('DynamoDB get error', { table: this.tableName, error: error.message });
      throw error;
    }
  }

  async update(key, updateExpression, expressionAttributeValues, expressionAttributeNames = {}) {
    try {
      const result = await docClient.send(new UpdateCommand({
        TableName: this.tableName,
        Key: key,
        UpdateExpression: updateExpression,
        ExpressionAttributeValues: expressionAttributeValues,
        ExpressionAttributeNames: expressionAttributeNames,
        ReturnValues: 'ALL_NEW',
      }));
      return result.Attributes;
    } catch (error) {
      logger.error('DynamoDB update error', { table: this.tableName, error: error.message });
      throw error;
    }
  }

  async delete(key, conditionExpression = null) {
    try {
      const params = {
        TableName: this.tableName,
        Key: key,
      };
      if (conditionExpression) {
        params.ConditionExpression = conditionExpression;
      }
      await docClient.send(new DeleteCommand(params));
      return true;
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        return false;
      }
      logger.error('DynamoDB delete error', { table: this.tableName, error: error.message });
      throw error;
    }
  }

  async query(params) {
    try {
      const result = await docClient.send(new QueryCommand({
        TableName: this.tableName,
        ...params,
      }));
      return {
        items: result.Items || [],
        lastEvaluatedKey: result.LastEvaluatedKey || null,
      };
    } catch (error) {
      logger.error('DynamoDB query error', { table: this.tableName, error: error.message });
      throw error;
    }
  }

  async scan(params = {}) {
    try {
      const result = await docClient.send(new ScanCommand({
        TableName: this.tableName,
        ...params,
      }));
      return {
        items: result.Items || [],
        lastEvaluatedKey: result.LastEvaluatedKey || null,
      };
    } catch (error) {
      logger.error('DynamoDB scan error', { table: this.tableName, error: error.message });
      throw error;
    }
  }
}

module.exports = { BaseRepository, docClient };