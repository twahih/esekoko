import type { ApiConfig } from '../config/apiConfig';

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly retryable: boolean;

  constructor(message: string, status: number, detail?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail ?? message;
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

async function parseErrorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  if (!text) return `Request failed with status ${response.status}`;
  try {
    const parsed = JSON.parse(text) as { detail?: unknown; error?: unknown; message?: unknown };
    if (typeof parsed.detail === 'string') return parsed.detail;
    if (typeof parsed.error === 'string') return parsed.error;
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // plain text fallback
  }
  return text.slice(0, 240);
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
  private csrfToken: string | null = null;

  constructor(config: ApiConfig, fetchImpl?: FetchLike) {
    this.config = config;
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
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

  private async ensureCsrf(): Promise<void> {
    if (this.csrfToken) return;
    const response = await this.fetchImpl(`${this.config.baseUrl}/api/csrf`, {
      method: 'GET',
      credentials: this.config.withCredentials ? 'include' : 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new ApiError('Could not create CSRF token', response.status);
    const body = await response.json() as { token?: string };
    if (!body.token) throw new ApiError('CSRF token response was invalid', 500);
    this.csrfToken = body.token;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const method = options.method ?? 'GET';
    const url = buildUrl(this.config.baseUrl, path, options.query);
    const timeoutMs = options.timeoutMs ?? this.config.timeoutMs;
    const maxRetries = SAFE_RETRY_METHODS.has(method)
      ? (options.retryAttempts ?? this.config.retryAttempts)
      : 0;

    let attempt = 0;
    while (true) {
      attempt += 1;
      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      options.signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        let init: RequestInit = {
          method,
          credentials: this.config.withCredentials ? 'include' : 'same-origin',
          headers: {
            Accept: 'application/json',
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...options.headers,
          },
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
        };

        if (method !== 'GET' && method !== 'HEAD') {
          await this.ensureCsrf();
          init.headers = {
            ...(init.headers as Record<string, string>),
            'X-CSRF-Token': this.csrfToken!,
          };
        }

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
          const detail = await parseErrorMessage(response);
          const err = new ApiError(detail, response.status, detail);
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
        return (text ? JSON.parse(text) : undefined) as T;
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

  delete<T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}
