const { z } = require('zod');

const validate = (schema, data) => {
  const result = schema.safeParse(data);
  if (!result.success) {
    const errors = result.error.errors.map((err) => ({
      field: err.path.join('.'),
      message: err.message,
    }));
    return { success: false, errors };
  }
  return { success: true, data: result.data };
};

const schemas = {
  createTicket: z.object({
    title: z.string().min(5).max(200),
    description: z.string().min(10).max(5000),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  }),
  updateTicket: z.object({
    title: z.string().min(5).max(200).optional(),
    description: z.string().min(10).max(5000).optional(),
    status: z.enum(['OPEN', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'RESOLVED', 'CLOSED']).optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
    assigneeId: z.string().uuid().optional().nullable(),
  }),
  createComment: z.object({
    content: z.string().min(1).max(5000),
    isInternal: z.boolean().optional(),
  }),
  updateComment: z.object({
    content: z.string().min(1).max(5000),
  }),
  getPresignedUrl: z.object({
    fileName: z.string().min(1).max(255),
    contentType: z.string().min(1).max(100),
    ticketId: z.string().uuid(),
  }),
  registerUser: z.object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    name: z.string().min(2).max(100),
  }),
  loginUser: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),
  updateUserRole: z.object({
    userId: z.string().uuid(),
    role: z.enum(['CUSTOMER', 'SUPPORT_AGENT', 'MANAGER', 'ADMIN']),
  }),
  pagination: z.object({
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    lastKey: z.string().optional(),
  }),
};

module.exports = { validate, schemas };