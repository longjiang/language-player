import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import type { ApiError } from '@langplayer/shared';

export interface ApiClientConfig {
  baseURL: string;
  timeout?: number;
  getAccessToken?: () => Promise<string | null>;
  /** Called on 401 to mint a fresh access token (e.g. /auth/refresh). */
  refreshAccessToken?: (failedToken: string, body: unknown) => Promise<string | null>;
  onError?: (error: ApiError) => void;
}

let clientInstance: AxiosInstance | null = null;

export function createApiClient(config: ApiClientConfig): AxiosInstance {
  const instance = axios.create({
    baseURL: config.baseURL,
    timeout: config.timeout ?? 15000,
    headers: { 'Content-Type': 'application/json' },
  });

  // Attach auth token to every request
  instance.interceptors.request.use(async (reqConfig) => {
    if (config.getAccessToken) {
      const token = await config.getAccessToken();
      if (token) {
        reqConfig.headers.Authorization = `Bearer ${token}`;
      }
    }
    return reqConfig;
  });

  // Normalize errors
  instance.interceptors.response.use(
    (response) => response,
    async (error) => {
      const original = error.config as (AxiosRequestConfig & { _retry?: boolean }) | undefined;
      const authorization = original?.headers?.Authorization;
      if (
        typeof authorization === 'string' && authorization.startsWith('Bearer ') &&
        error.response?.status === 401 &&
        config.refreshAccessToken &&
        original &&
        !original._retry
      ) {
        original._retry = true;
        // Providers coalesce refreshes with raw fetch. Never revive an
        // anonymous request or refresh a different session for a late 401.
        const newToken = await config.refreshAccessToken(authorization.slice(7), error.response.data);
        if (newToken) {
          original.headers = { ...(original.headers ?? {}), Authorization: `Bearer ${newToken}` };
          return instance(original);
        }
      }
      // Flask error bodies use `{ error: "<code>" }` (e.g. `pro_required`,
      // `not_found`, `situation_full`); some proxied endpoints use `message`.
      // Reading only `message` left every caller with Axios's generic
      // "Request failed with status code 403" instead of the server code.
      // `code` stays the HTTP status so existing status comparisons keep working.
      const data = error.response?.data as
        | { error?: unknown; message?: unknown; errors?: unknown }
        | undefined;
      const serverError = typeof data?.error === 'string' ? data.error : undefined;
      const serverMessage =
        typeof data?.message === 'string' ? data.message : undefined;
      // Supabase-proxy routes (and Flask-Limiter's 429 handler) use
      // `{ errors: [{ message }] }`.
      const firstError = Array.isArray(data?.errors)
        ? data.errors[0] as { message?: unknown } | undefined
        : undefined;
      const nestedMessage =
        typeof firstError?.message === 'string' ? firstError.message : undefined;
      const apiError: ApiError = {
        code: error.response?.status?.toString() ?? 'NETWORK_ERROR',
        message: serverError ?? serverMessage ?? nestedMessage ?? error.message,
        details: error.response?.data,
      };
      config.onError?.(apiError);
      return Promise.reject(apiError);
    },
  );

  clientInstance = instance;
  return instance;
}

/** Singleton accessor — call `createApiClient` once at app init. */
export const apiClient = {
  get instance(): AxiosInstance {
    if (!clientInstance) {
      throw new Error('API client not initialized. Call createApiClient() first.');
    }
    return clientInstance;
  },
  get: <T>(url: string, config?: AxiosRequestConfig) =>
    clientInstance!.get<T>(url, config).then((r) => r.data),
  post: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    clientInstance!.post<T>(url, data, config).then((r) => r.data),
  put: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    clientInstance!.put<T>(url, data, config).then((r) => r.data),
  patch: <T>(url: string, data?: unknown, config?: AxiosRequestConfig) =>
    clientInstance!.patch<T>(url, data, config).then((r) => r.data),
  delete: <T>(url: string, config?: AxiosRequestConfig) =>
    clientInstance!.delete<T>(url, config).then((r) => r.data),
};
