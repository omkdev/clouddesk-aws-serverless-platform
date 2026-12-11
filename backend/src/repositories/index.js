const { UsersRepository } = require('./users');
const { TicketsRepository } = require('./tickets');
const { CommentsRepository } = require('./comments');
const { ActivityRepository } = require('./activity');

const usersRepository = new UsersRepository();
const ticketsRepository = new TicketsRepository();
const commentsRepository = new CommentsRepository();
const activityRepository = new ActivityRepository();

module.exports = {
  usersRepository,
  ticketsRepository,
  commentsRepository,
  activityRepository,
};