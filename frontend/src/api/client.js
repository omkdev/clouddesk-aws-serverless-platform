import axios from "axios";

const TOKEN_KEY = "clouddesk_token";

export const tokenStore = {
  get: () => {
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  },
  set: (token) => {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch { /* ignore */ }
  },
  clear: () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  },
};

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api",
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      tokenStore.clear();
      window.dispatchEvent(new CustomEvent("clouddesk:unauthorized"));
    }
    return Promise.reject(error);
  }
);

export function apiErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  if (error && error.response && error.response.data) {
    const data = error.response.data;
    if (data.message) return data.message;
  }
  if (error && error.message && error.message !== "Network Error") return error.message;
  if (error && error.code === "ERR_NETWORK") return "Cannot reach the server. Is the backend running on http://localhost:3000?";
  return fallback;
}
