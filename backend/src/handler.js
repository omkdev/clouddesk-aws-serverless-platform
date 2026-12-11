const path = require('path');
const { Store, seedIfEmpty } = require('./db');
const { createApp } = require('./app');

let app = null;

function getApp() {
  if (!app) {
    const dbPath = process.env.CLOUDDESK_DB_PATH || path.join(__dirname, '..', 'data', 'clouddesk.db');
    const uploadsDir = process.env.CLOUDDESK_UPLOADS_DIR || path.join(__dirname, '..', 'uploads');
    const store = new Store(dbPath);
    seedIfEmpty(store);
    app = createApp({ store, uploadsDir, devResetCode: process.env.ALLOW_DEV_RESET !== 'false' });
  }
  return app;
}

const handler = async (event) => {
  const method = event.httpMethod || event.requestContext?.http?.method || 'GET';

  if (method === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      },
      body: '',
    };
  }

  let body = {};
  if (event.body) {
    try {
      body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch (_) {
      body = {};
    }
  }

  const rawPath = event.rawPath || event.path || '/';
  const normalizedPath = rawPath.startsWith('/api/') ? rawPath.slice(4) : rawPath;

  const result = await getApp().handle({
    method,
    path: normalizedPath,
    query: event.queryStringParameters || {},
    headers: event.headers || {},
    cookies: {},
    body,
  });

  if (result.bodyText !== undefined) {
    return { statusCode: result.status, headers: result.headers || {}, body: result.bodyText };
  }
  if (result.file) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ success: false, message: 'File downloads are supported by the local HTTP server (dev-server.js), not the Lambda adapter' }),
    };
  }

  return {
    statusCode: result.status,
    headers: { 'Content-Type': 'application/json', ...(result.headers || {}) },
    body: JSON.stringify(result.body),
  };
};

module.exports = { handler };
