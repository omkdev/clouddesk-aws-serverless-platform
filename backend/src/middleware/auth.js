const { CognitoJwtVerifier } = require('aws-jwt-verify');
const { config } = require('../config');
const { logger } = require('../utils/logger');
const { usersRepository } = require('../repositories');

let verifier = null;

const getVerifier = () => {
  if (!verifier && config.cognito.userPoolId && config.cognito.clientId) {
    verifier = CognitoJwtVerifier.create({
      userPoolId: config.cognito.userPoolId,
      tokenUse: 'access',
      clientId: config.cognito.clientId,
    });
  }
  return verifier;
};

const extractToken = (event) => {
  const authHeader = event.headers?.Authorization || event.headers?.authorization;
  if (!authHeader) return null;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1];
};

const authenticate = async (event) => {
  const token = extractToken(event);
  if (!token) {
    return { authenticated: false, error: 'Missing authorization token' };
  }

  const jwtVerifier = getVerifier();
  if (!jwtVerifier) {
    logger.error('Cognito verifier not configured');
    return { authenticated: false, error: 'Authentication not configured' };
  }

  try {
    const payload = await jwtVerifier.verify(token);
    const user = await usersRepository.getById(payload.sub);
    if (!user || !user.isActive) {
      return { authenticated: false, error: 'User not found or inactive' };
    }
    return { authenticated: true, user, token: payload };
  } catch (error) {
    logger.warn('Token verification failed', { error: error.message });
    return { authenticated: false, error: 'Invalid or expired token' };
  }
};

module.exports = { authenticate, extractToken };