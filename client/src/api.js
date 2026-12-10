import { getInitData, getTelegramUser } from "./telegram.js";

const API = import.meta.env.VITE_API_URL || "";

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const initData = getInitData();
  if (initData) headers["x-telegram-init-data"] = initData;
  if (options.body) headers["content-type"] = "application/json";
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

// In a plain browser (no Telegram identity) the server runs in dev mode and
// accepts ?user=<id>. Inside Telegram, signed initData is used instead.
function userParam() {
  if (getInitData()) return "";
  const id = getTelegramUser()?.id || localStorage.getItem("ltr-dev-user") || "dev-browser-user";
  return `?user=${encodeURIComponent(id)}`;
}

export const api = {
  trending: () => request("/api/trending"),
  token: (poolAddress) => request(`/api/token/${encodeURIComponent(poolAddress)}`),
  wallet: (address) => request(`/api/wallet/${encodeURIComponent(address)}`),
  alerts: () => request(`/api/alerts${userParam()}`),
  createAlert: (body) =>
    request("/api/alerts", {
      method: "POST",
      body: getInitData() ? body : { ...body, userId: getTelegramUser()?.id || "dev-browser-user" },
    }),
  deleteAlert: (id) => request(`/api/alerts/${id}${userParam()}`, { method: "DELETE" }),
};
