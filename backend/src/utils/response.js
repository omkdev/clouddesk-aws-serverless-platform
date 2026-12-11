const createResponse = (statusCode, body, headers = {}) => {
  const defaultHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  };

  return {
    statusCode,
    headers: { ...defaultHeaders, ...headers },
    body: JSON.stringify(body),
  };
};

const successResponse = (data, message = 'Success', statusCode = 200) => {
  return createResponse(statusCode, {
    success: true,
    message,
    data,
  });
};

const errorResponse = (message = 'Internal server error', statusCode = 500, errors = null) => {
  const body = {
    success: false,
    message,
  };
  if (errors) {
    body.errors = errors;
  }
  return createResponse(statusCode, body);
};

const validationErrorResponse = (errors) => {
  return errorResponse('Validation failed', 400, errors);
};

const unauthorizedResponse = (message = 'Unauthorized') => {
  return errorResponse(message, 401);
};

const forbiddenResponse = (message = 'Forbidden') => {
  return errorResponse(message, 403);
};

const notFoundResponse = (message = 'Resource not found') => {
  return errorResponse(message, 404);
};

module.exports = {
  createResponse,
  successResponse,
  errorResponse,
  validationErrorResponse,
  unauthorizedResponse,
  forbiddenResponse,
  notFoundResponse,
};