import axios from 'axios';
import { isWholesale, leaveWholesale } from '@/lib/till';

const DEVICE = 'deviceToken';
const REFRESH = 'refreshToken';

let accessToken = null;
let refreshing = null;
let askOwnerPin = null;
let onSignedOut = () => {};
let onDeviceLocked = () => {};

export const api = axios.create({ baseURL: `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api` });

/** AuthProvider and OwnerPinDialog plug themselves in here. */
export const connect = (handlers) => {
  if (handlers.askOwnerPin) askOwnerPin = handlers.askOwnerPin;
  if (handlers.onSignedOut) onSignedOut = handlers.onSignedOut;
  if (handlers.onDeviceLocked) onDeviceLocked = handlers.onDeviceLocked;
};

const clearSession = () => {
  accessToken = null;
  sessionStorage.removeItem(REFRESH);
  leaveWholesale();
};

export const unlockDevice = async (password) => {
  const { data } = await api.post('/device/unlock', { password });
  localStorage.setItem(DEVICE, data.deviceToken);
};

export const login = async (pin) => {
  const { data } = await api.post('/auth/login', { pin });
  accessToken = data.token;
  sessionStorage.setItem(REFRESH, data.refreshToken);
  return data.user;
};

export const logout = async () => {
  const refreshToken = sessionStorage.getItem(REFRESH);
  clearSession();
  if (refreshToken) await api.post('/auth/logout', { refreshToken }).catch(() => {});
};

export const hasSession = () => Boolean(sessionStorage.getItem(REFRESH));

/** Several requests can hit an expired login together; they share one refresh. */
export const refresh = () => {
  refreshing ??= api
    .post('/auth/refresh', { refreshToken: sessionStorage.getItem(REFRESH) })
    .then(({ data }) => {
      accessToken = data.token;
      return data.user;
    })
    .finally(() => (refreshing = null));
  return refreshing;
};

api.interceptors.request.use((config) => {
  const device = localStorage.getItem(DEVICE);
  if (device) config.headers['X-Device-Token'] = device;
  if (isWholesale()) config.headers['X-Till'] = 'WHOLESALE';
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

api.interceptors.response.use(null, async (error) => {
  const { config, response } = error;
  const code = response?.data?.code;

  if (code === 'DEVICE_LOCKED') {
    localStorage.removeItem(DEVICE);
    onDeviceLocked();
  }

  if (code === 'LOGIN_NEEDED') {
    if (config.url !== '/auth/refresh' && !config.refreshed && hasSession()) {
      await refresh();
      return api.request({ ...config, refreshed: true });
    }
    clearSession();
    onSignedOut();
  }

  if (code === 'NEEDS_OWNER_PIN' && askOwnerPin && !config.headers['X-Override-Token']) {
    const overrideToken = await askOwnerPin(response.data);
    if (overrideToken) {
      config.headers['X-Override-Token'] = overrideToken;
      return api.request(config);
    }
  }
  throw error;
});
