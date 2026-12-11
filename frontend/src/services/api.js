import { api, tokenStore } from "../api/client";

function unwrap(response) {
  return response.data ? response.data.data : response.data;
}

function paramsToQuery(params = {}) {
  const filtered = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") filtered[k] = v;
  }
  return filtered;
}

export const authService = {
  register: async ({ name, email, password }) => {
    const data = unwrap(await api.post("/auth/register", { name, email, password }));
    if (data.token) tokenStore.set(data.token);
    return data;
  },
  login: async ({ email, password }) => {
    const data = unwrap(await api.post("/auth/login", { email, password }));
    if (data.token) tokenStore.set(data.token);
    return data;
  },
  logout: async () => {
    try { await api.post("/auth/logout", {}); } catch { /* ignore */ }
    tokenStore.clear();
  },
  me: async () => unwrap(await api.get("/auth/me")),
  updateProfile: async ({ name }) => unwrap(await api.put("/auth/profile", { name })),
  changePassword: async ({ currentPassword, newPassword }) =>
    unwrap(await api.post("/auth/change-password", { currentPassword, newPassword })),
  forgotPassword: async ({ email }) => unwrap(await api.post("/auth/forgot-password", { email })),
  resetPassword: async ({ token, password }) => unwrap(await api.post("/auth/reset-password", { token, password })),
};

export const ticketService = {
  list: async (params = {}) => unwrap(await api.get("/tickets", { params: paramsToQuery(params) })),
  get: async (id) => unwrap(await api.get(`/tickets/${id}`)),
  create: async (data) => unwrap(await api.post("/tickets", data)),
  update: async (id, data) => unwrap(await api.put(`/tickets/${id}`, data)),
  claim: async (id) => unwrap(await api.post(`/tickets/${id}/claim`, {})),
  reopen: async (id) => unwrap(await api.post(`/tickets/${id}/reopen`, {})),
};

export const commentService = {
  list: async (ticketId) => unwrap(await api.get(`/tickets/${ticketId}/comments`)),
  create: async (ticketId, data) => unwrap(await api.post(`/tickets/${ticketId}/comments`, data)),
};

export const attachmentService = {
  list: async (ticketId) => unwrap(await api.get(`/tickets/${ticketId}/attachments`)),
  upload: async (ticketId, data) => unwrap(await api.post(`/tickets/${ticketId}/attachments`, data)),
  downloadUrl: (attachmentId) => `/api/attachments/${attachmentId}/download`,
};

export const notificationService = {
  list: async () => unwrap(await api.get("/notifications")),
  unreadCount: async () => unwrap(await api.get("/notifications/unread-count")),
  markRead: async (id) => unwrap(await api.put(`/notifications/${id}/read`, {})),
  markAllRead: async () => unwrap(await api.put("/notifications/read-all", {})),
};

export const activityService = {
  list: async (params = {}) => unwrap(await api.get("/activity", { params: paramsToQuery(params) })),
};

export const dashboardService = {
  get: async () => unwrap(await api.get("/dashboard")),
};

export const reportService = {
  get: async (params = {}) => unwrap(await api.get("/reports", { params: paramsToQuery(params) })),
  exportCsv: async (params = {}) => {
    const response = await api.get("/reports/export.csv", {
      params: paramsToQuery(params),
      responseType: "blob",
    });
    return response.data;
  },
};

export const userService = {
  list: async (params = {}) => unwrap(await api.get("/users", { params: paramsToQuery(params) })),
  get: async (id) => unwrap(await api.get(`/users/${id}`)),
  create: async (data) => unwrap(await api.post("/users", data)),
  update: async (id, data) => unwrap(await api.put(`/users/${id}`, data)),
};

export const settingsService = {
  get: async () => unwrap(await api.get("/settings")),
  update: async (data) => unwrap(await api.put("/settings", data)),
};

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read the selected file"));
    reader.readAsDataURL(file);
  });
}

export const ATTACHMENT_RULES = {
  maxSize: 10 * 1024 * 1024,
  types: {
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/gif": [".gif"],
    "image/webp": [".webp"],
    "application/pdf": [".pdf"],
    "text/plain": [".txt"],
    "text/csv": [".csv"],
    "application/msword": [".doc"],
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
    "application/vnd.ms-excel": [".xls"],
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
  },
};

export function validateAttachmentFile(file) {
  if (!file) return "No file selected";
  if (file.size === 0) return "File is empty";
  if (file.size > ATTACHMENT_RULES.maxSize) return "File exceeds the 10MB limit";
  const allowedExts = ATTACHMENT_RULES.types[file.type];
  if (!allowedExts) return `File type not allowed: ${file.type || "unknown"}`;
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!allowedExts.includes(ext)) return "File extension does not match its type";
  return null;
}
