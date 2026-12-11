const logLevels = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
};

const currentLevel = logLevels[process.env.LOG_LEVEL?.toUpperCase()] ?? logLevels.INFO;

const formatMessage = (level, message, meta = {}) => {
  const timestamp = new Date().toISOString();
  const base = { timestamp, level, message, ...meta };
  return JSON.stringify(base);
};

const logger = {
  debug: (message, meta) => {
    if (currentLevel <= logLevels.DEBUG) {
      console.log(formatMessage('DEBUG', message, meta));
    }
  },
  info: (message, meta) => {
    if (currentLevel <= logLevels.INFO) {
      console.log(formatMessage('INFO', message, meta));
    }
  },
  warn: (message, meta) => {
    if (currentLevel <= logLevels.WARN) {
      console.warn(formatMessage('WARN', message, meta));
    }
  },
  error: (message, meta) => {
    if (currentLevel <= logLevels.ERROR) {
      console.error(formatMessage('ERROR', message, meta));
    }
  },
};

module.exports = { logger };