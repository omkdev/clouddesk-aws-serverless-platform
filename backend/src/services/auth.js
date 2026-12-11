const { CognitoIdentityProviderClient, AdminCreateUserCommand, AdminSetUserPasswordCommand, AdminDeleteUserCommand, AdminGetUserCommand, AdminAddUserToGroupCommand, AdminRemoveUserFromGroupCommand, ListUsersCommand } = require('@aws-sdk/client-cognito-identity-provider');
const { config } = require('../config');
const { logger } = require('../utils/logger');
const { USER_ROLES } = require('../utils/constants');

const cognitoClient = new CognitoIdentityProviderClient({ region: config.aws.region });

const ROLE_TO_GROUP = {
  [USER_ROLES.CUSTOMER]: 'customers',
  [USER_ROLES.SUPPORT_AGENT]: 'support-agents',
  [USER_ROLES.MANAGER]: 'managers',
  [USER_ROLES.ADMIN]: 'admins',
};

const createUser = async (email, password, name, role = USER_ROLES.CUSTOMER) => {
  try {
    await cognitoClient.send(new AdminCreateUserCommand({
      UserPoolId: config.cognito.userPoolId,
      Username: email,
      TemporaryPassword: password,
      UserAttributes: [
        { Name: 'email', Value: email },
        { Name: 'name', Value: name },
        { Name: 'email_verified', Value: 'true' },
      ],
      MessageAction: 'SUPPRESS',
    }));

    await cognitoClient.send(new AdminSetUserPasswordCommand({
      UserPoolId: config.cognito.userPoolId,
      Username: email,
      Password: password,
      Permanent: true,
    }));

    const groupName = ROLE_TO_GROUP[role];
    if (groupName) {
      await cognitoClient.send(new AdminAddUserToGroupCommand({
        UserPoolId: config.cognito.userPoolId,
        Username: email,
        GroupName: groupName,
      }));
    }

    const user = await getUser(email);
    return user;
  } catch (error) {
    logger.error('Failed to create Cognito user', { error: error.message, email });
    throw error;
  }
};

const getUser = async (email) => {
  try {
    const response = await cognitoClient.send(new AdminGetUserCommand({
      UserPoolId: config.cognito.userPoolId,
      Username: email,
    }));
    return {
      username: response.Username,
      email: response.UserAttributes?.find(a => a.Name === 'email')?.Value,
      name: response.UserAttributes?.find(a => a.Name === 'name')?.Value,
      status: response.UserStatus,
      enabled: response.Enabled,
      createdAt: response.UserCreateDate,
      lastModified: response.UserLastModifiedDate,
    };
  } catch (error) {
    if (error.name === 'UserNotFoundException') return null;
    logger.error('Failed to get Cognito user', { error: error.message, email });
    throw error;
  }
};

const updateUserRole = async (email, newRole) => {
  try {
    const currentUser = await getUser(email);
    if (!currentUser) throw new Error('User not found');

    const currentGroups = await listUserGroups(email);
    for (const group of currentGroups) {
      if (Object.values(ROLE_TO_GROUP).includes(group)) {
        await cognitoClient.send(new AdminRemoveUserFromGroupCommand({
          UserPoolId: config.cognito.userPoolId,
          Username: email,
          GroupName: group,
        }));
      }
    }

    const newGroup = ROLE_TO_GROUP[newRole];
    if (newGroup) {
      await cognitoClient.send(new AdminAddUserToGroupCommand({
        UserPoolId: config.cognito.userPoolId,
        Username: email,
        GroupName: newGroup,
      }));
    }

    return getUser(email);
  } catch (error) {
    logger.error('Failed to update user role', { error: error.message, email, newRole });
    throw error;
  }
};

const deleteUser = async (email) => {
  try {
    await cognitoClient.send(new AdminDeleteUserCommand({
      UserPoolId: config.cognito.userPoolId,
      Username: email,
    }));
    return true;
  } catch (error) {
    logger.error('Failed to delete Cognito user', { error: error.message, email });
    throw error;
  }
};

const listUserGroups = async (email) => {
  try {
    // This would require AdminListGroupsForUserCommand
    // For now return empty array - implement when needed
    return [];
  } catch (error) {
    logger.error('Failed to list user groups', { error: error.message, email });
    return [];
  }
};

const listUsers = async ({ limit = 50, paginationToken = null } = {}) => {
  try {
    const response = await cognitoClient.send(new ListUsersCommand({
      UserPoolId: config.cognito.userPoolId,
      Limit: limit,
      PaginationToken: paginationToken,
    }));
    return {
      users: response.Users?.map(u => ({
        username: u.Username,
        email: u.Attributes?.find(a => a.Name === 'email')?.Value,
        name: u.Attributes?.find(a => a.Name === 'name')?.Value,
        status: u.UserStatus,
        enabled: u.Enabled,
        createdAt: u.UserCreateDate,
        lastModified: u.UserLastModifiedDate,
      })) || [],
      paginationToken: response.PaginationToken || null,
    };
  } catch (error) {
    logger.error('Failed to list Cognito users', { error: error.message });
    throw error;
  }
};

module.exports = {
  createUser,
  getUser,
  updateUserRole,
  deleteUser,
  listUsers,
  ROLE_TO_GROUP,
};