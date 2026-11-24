import axios from 'axios';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { secureStorage } from '../storage/secureStorage';

export const TOKEN_KEY = 'ajo_token';
export const USER_KEY = 'ajo_user';

/** Explicit env/config wins; use the Expo LAN host only during development. */
function resolveBaseUrl(): string {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL;
  if (configuredUrl) return configuredUrl.replace(/\/+$/, '');
  const appConfigUrl = Constants.expoConfig?.extra?.apiUrl;

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (__DEV__) return `${window.location.protocol}//${window.location.hostname}:4000/api`;
    return (appConfigUrl ?? `${window.location.origin}/api`).replace(/\/+$/, '');
  }
  if (__DEV__) {
    const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
    return `http://${host}:4000/api`;
  }
  if (appConfigUrl) return appConfigUrl.replace(/\/+$/, '');
  throw new Error('Production API URL is not configured. Set EXPO_PUBLIC_API_URL or expo.extra.apiUrl.');
}

export const API_URL = resolveBaseUrl();
export const api = axios.create({ baseURL: API_URL, timeout: 20000 });

let token: string | null = null;
let onUnauthorized: () => void = () => {};
export const setToken = (t: string | null) => { token = t; };
export const getToken = () => token;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

api.interceptors.request.use((config) => {
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    if (error.response?.status === 401 && token) {
      await Promise.all([secureStorage.deleteItemAsync(TOKEN_KEY), secureStorage.deleteItemAsync(USER_KEY)]);
      setToken(null);
      onUnauthorized();
    }
    return Promise.reject(error);
  },
);

export const errMsg = (e: unknown): string => {
  if (axios.isAxiosError(e)) {
    const data = e.response?.data as { error?: string; message?: string } | undefined;
    const detail = data?.error ?? data?.message;
    if (detail) return detail.replace(/^PIN_REQUIRED:\s*/, '');
    if (!e.response) return `Cannot reach the server at ${API_URL}. Check your connection and try again.`;
    return `The server returned an error (${e.response.status}). Please try again.`;
  }
  if (e instanceof Error && e.message.trim()) return e.message;
  return 'Something went wrong. Please try again.';
};

/** True when the server says the user has not set a PIN yet. */
export const isPinRequired = (e: unknown): boolean =>
  axios.isAxiosError(e) && /PIN_REQUIRED/.test((e.response?.data as { error?: string } | undefined)?.error ?? '');

export function money(n: number | string, currency = 'NGN'): string {
  const symbols: Record<string, string> = { NGN: '₦', GHS: 'GH₵', KES: 'KSh ' };
  const body = Number(n).toLocaleString('en-NG', { maximumFractionDigits: 2 });
  return symbols[currency] !== undefined ? `${symbols[currency]}${body}` : `${currency} ${body}`;
}
export const naira = (n: number | string) => money(n, 'NGN');

export async function uploadFile(file: { uri: string; name: string; type: string }): Promise<string> {
  const fd = new FormData();
  if (Platform.OS === 'web') {
    const response = await fetch(file.uri);
    if (!response.ok) throw new Error('Could not read the selected file.');
    fd.append('file', await response.blob(), file.name);
  } else {
    fd.append('file', file as unknown as Blob);
  }
  const { data } = await api.post<{ url: string }>('/uploads', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 });
  return data.url;
}
