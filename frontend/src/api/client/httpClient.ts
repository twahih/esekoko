import type { ApiConfig } from '../config/apiConfig';

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly code?: string;
  readonly retryable: boolean;

  constructor(message: string, status: number, detail?: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail ?? message;
    this.code = code;
    this.retryable = status === 0 || status === 408 || status === 429 || status >= 500;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  body?: unknown;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  timeoutMs?: number;
  retryAttempts?: number;
}

export type RequestInterceptor = (
  url: string,
  init: RequestInit
) => RequestInit | Promise<RequestInit>;

export type ResponseInterceptor = (response: Response, url: string) => void | Promise<void>;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const SAFE_RETRY_METHODS = new Set(['GET', 'HEAD']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function buildUrl(
  baseUrl: string,
  path: string,
  query?: RequestOptions['query']
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseErrorPayload(response: Response): Promise<{ detail: string; code?: string }> {
  const text = await response.text().catch(() => '');
  if (!text) return { detail: `Request failed with status ${response.status}` };
  try {
    const parsed = JSON.parse(text) as {
      detail?: unknown;
      error?: unknown;
      message?: unknown;
      code?: unknown;
    };
    const code = typeof parsed.code === 'string' ? parsed.code : undefined;
    if (typeof parsed.detail === 'string') return { detail: parsed.detail, code };
    if (parsed.detail && typeof parsed.detail === 'object') {
      const nested = parsed.detail as { code?: unknown; message?: unknown; detail?: unknown };
      const nestedCode = typeof nested.code === 'string' ? nested.code : code;
      if (typeof nested.message === 'string') return { detail: nested.message, code: nestedCode };
      if (typeof nested.detail === 'string') return { detail: nested.detail, code: nestedCode };
      return { detail: text.slice(0, 240), code: nestedCode };
    }
    if (typeof parsed.error === 'string') return { detail: parsed.error, code };
    if (typeof parsed.message === 'string') return { detail: parsed.message, code };
  } catch {
    // plain text fallback
  }
  return { detail: text.slice(0, 240) };
}

function getTabStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class HttpClient {
  private readonly config: ApiConfig;
  private readonly fetchImpl: FetchLike;
  private readonly requestInterceptors: RequestInterceptor[] = [];
  private readonly responseInterceptors: ResponseInterceptor[] = [];
  private onUnauthorized?: () => void;
  private sessionToken: string | null = null;
  private csrfToken: string | null = null;
  private csrfPromise: Promise<string | null> | null = null;

  constructor(config: ApiConfig, fetchImpl?: FetchLike) {
    this.config = config;
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
    if (this.config.sessionStorageKey) {
      const storage = getTabStorage();
      if (storage) {
        this.sessionToken = storage.getItem(this.config.sessionStorageKey);
        this.csrfToken = storage.getItem(`${this.config.sessionStorageKey}:csrf`);
      }
    }
  }

  getBaseUrl(): string {
    return this.config.baseUrl;
  }

  getSessionToken(): string | null {
    return this.sessionToken;
  }

  getAuthHeaders(): Record<string, string> {
    if (!this.config.sessionStorageKey) return {};
    return {
      'X-Session-Transport': 'bearer',
      ...(this.sessionToken ? { Authorization: `Bearer ${this.sessionToken}` } : {}),
    };
  }

  setSessionTokens(sessionToken: string | null, csrfToken?: string | null): void {
    this.sessionToken = sessionToken || null;
    if (csrfToken !== undefined) {
      this.csrfToken = csrfToken || null;
    }
    const key = this.config.sessionStorageKey;
    if (!key) return;
    const storage = getTabStorage();
    if (!storage) return;
    if (this.sessionToken) {
      storage.setItem(key, this.sessionToken);
    } else {
      storage.removeItem(key);
    }
    if (csrfToken !== undefined) {
      if (this.csrfToken) {
        storage.setItem(`${key}:csrf`, this.csrfToken);
      } else {
        storage.removeItem(`${key}:csrf`);
      }
    }
  }

  clearSession(): void {
    this.setSessionTokens(null, null);
    this.csrfPromise = null;
  }

  addRequestInterceptor(fn: RequestInterceptor): () => void {
    this.requestInterceptors.push(fn);
    return () => {
      const idx = this.requestInterceptors.indexOf(fn);
      if (idx >= 0) this.requestInterceptors.splice(idx, 1);
    };
  }

  addResponseInterceptor(fn: ResponseInterceptor): () => void {
    this.responseInterceptors.push(fn);
    return () => {
      const idx = this.responseInterceptors.indexOf(fn);
      if (idx >= 0) this.responseInterceptors.splice(idx, 1);
    };
  }

  setUnauthorizedHandler(handler: () => void): void {
    this.onUnauthorized = handler;
  }

  clearCsrfToken(): void {
    this.csrfToken = null;
    this.csrfPromise = null;
    const key = this.config.sessionStorageKey;
    const storage = key ? getTabStorage() : null;
    if (key && storage) {
      storage.removeItem(`${key}:csrf`);
    }
  }

  async ensureCsrfToken(forceRefresh = false): Promise<string | null> {
    if (!this.config.csrfEnabled) return null;
    if (!forceRefresh && this.csrfToken) return this.csrfToken;
    if (!forceRefresh && this.csrfPromise) return this.csrfPromise;

    this.csrfPromise = (async () => {
      try {
        const res = await this.fetchImpl(buildUrl(this.config.baseUrl, '/api/csrf'), {
          method: 'GET',
          credentials: this.config.withCredentials ? 'include' : 'same-origin',
          headers: {
            Accept: 'application/json',
            ...this.getAuthHeaders(),
          },
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { token?: string };
        this.csrfToken = body?.token ?? null;
        const key = this.config.sessionStorageKey;
        const storage = key ? getTabStorage() : null;
        if (key && storage) {
          if (this.csrfToken) storage.setItem(`${key}:csrf`, this.csrfToken);
          else storage.removeItem(`${key}:csrf`);
        }
        return this.csrfToken;
      } catch {
        return null;
      } finally {
        this.csrfPromise = null;
      }
    })();

    return this.csrfPromise;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const method = options.method ?? 'GET';
    const url = buildUrl(this.config.baseUrl, path, options.query);
    const timeoutMs = options.timeoutMs ?? this.config.timeoutMs;
    const maxRetries = SAFE_RETRY_METHODS.has(method)
      ? (options.retryAttempts ?? this.config.retryAttempts)
      : 0;
    const needsCsrf =
      this.config.csrfEnabled && MUTATING_METHODS.has(method) && path !== '/api/csrf';

    let csrfRetried = false;
    let attempt = 0;

    while (true) {
      if (options.signal?.aborted) {
        throw new ApiError('Request timed out or was cancelled', 408);
      }
      attempt += 1;
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      options.signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const csrfHeader: Record<string, string> = {};
        if (needsCsrf) {
          const token = await this.ensureCsrfToken(csrfRetried);
          if (token) csrfHeader['X-CSRF-Token'] = token;
        }

        let init: RequestInit = {
          method,
          credentials: this.config.withCredentials ? 'include' : 'same-origin',
          headers: {
            Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...this.getAuthHeaders(),
            ...csrfHeader,
            ...options.headers,
          },
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        };

        for (const interceptor of this.requestInterceptors) {
          init = await interceptor(url, init);
        }

        const response = await this.fetchImpl(url, init);

        for (const interceptor of this.responseInterceptors) {
          await interceptor(response, url);
        }

        if (response.status === 401 && this.onUnauthorized) {
          this.onUnauthorized();
        }

        if (!response.ok) {
          const { detail, code } = await parseErrorPayload(response);
          if (
            response.status === 401 &&
            this.config.sessionStorageKey &&
            (path === '/api/me' || path === '/api/admin/me' || detail === 'Please sign in')
          ) {
            this.clearSession();
          }
          if (
            needsCsrf &&
            !csrfRetried &&
            response.status === 403 &&
            /csrf/i.test(detail)
          ) {
            csrfRetried = true;
            this.clearCsrfToken();
            continue;
          }
          const err = new ApiError(detail, response.status, detail, code);
          if (attempt <= maxRetries && err.retryable) {
            await sleep(this.config.retryBaseDelayMs * Math.pow(2, attempt - 1));
            continue;
          }
          throw err;
        }

        if (response.status === 204) {
          return undefined as T;
        }

        const text = await response.text();
        const parsed = (text ? JSON.parse(text) : undefined) as T;

        if (this.config.sessionStorageKey) {
          if (
            (path === '/api/login' || path === '/api/register' || path === '/api/admin/login') &&
            parsed &&
            typeof parsed === 'object'
          ) {
            const authObj = parsed as { session_token?: unknown; csrf_token?: unknown };
            if (typeof authObj.session_token === 'string' && authObj.session_token) {
              this.setSessionTokens(
                authObj.session_token,
                typeof authObj.csrf_token === 'string' ? authObj.csrf_token : undefined
              );
            }
          } else if (path === '/api/logout') {
            this.clearSession();
          } else if (path === '/api/sessions' && method === 'DELETE' && !options.query?.keep_current) {
            this.clearSession();
          }
        }

        return parsed;
      } catch (err) {
        if (err instanceof ApiError) throw err;
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const wrapped = new ApiError(
          isAbort ? 'Request timed out or was cancelled' : (err instanceof Error ? err.message : 'Network error'),
          isAbort ? 408 : 0
        );
        if (!options.signal?.aborted && attempt <= maxRetries && wrapped.retryable) {
          await sleep(this.config.retryBaseDelayMs * Math.pow(2, attempt - 1));
          continue;
        }
        throw wrapped;
      } finally {
        clearTimeout(timeoutId);
        options.signal?.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  get<T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: 'POST', body });
  }

  put<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PUT', body });
  }

  patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<RequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, { ...options, method: 'PATCH', body });
  }

  delete<T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}
