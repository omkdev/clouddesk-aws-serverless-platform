const path = require('path');
const { Store, seedIfEmpty } = require('./src/db');
const { createApp } = require('./src/app');
const { createHttpServer } = require('./src/server');
const { logger } = require('./src/utils/logger');

const dbPath = process.env.CLOUDDESK_DB_PATH || path.join(__dirname, 'data', 'clouddesk.db');
const uploadsDir = process.env.CLOUDDESK_UPLOADS_DIR || path.join(__dirname, 'uploads');

const store = new Store(dbPath);
if (seedIfEmpty(store)) {
  logger.info('Seed data created (demo users and tickets)');
}

const app = createApp({
  store,
  uploadsDir,
  devResetCode: process.env.ALLOW_DEV_RESET !== 'false',
});

const server = createHttpServer(app);

const port = parseInt(process.env.PORT || '3000', 10);
server.listen(port, () => {
  logger.info(`CloudDesk backend listening on http://localhost:${port}`);
  console.log(`CloudDesk backend dev server on http://localhost:${port}`);
  console.log(`Database: ${dbPath}`);
});
