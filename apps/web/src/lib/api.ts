const TOKEN_KEY = 'fintest.token';
const BASE = '/api/los';

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * The token lives in sessionStorage: it survives a reload but not closing the
 * tab, and is never sent automatically (no cookies), so CSRF does not apply.
 */
export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

type RequestInit_ = { method?: string; body?: unknown; headers?: Record<string, string> };

export function api<T>(path: string, init: RequestInit_ = {}): Promise<T> {
  return request<T>(`${BASE}${path}`, init);
}

/** Client for the QA platform API (`/api/qa`). Same envelope and error handling. */
export function qaApi<T>(path: string, init: RequestInit_ = {}): Promise<T> {
  return request<T>(`/api/qa${path}`, init);
}

/**
 * Downloads a file from the QA API with the bearer token (an <a href> cannot
 * send it) and hands it to the browser as a download.
 */
export async function downloadQaFile(path: string, fallbackName: string): Promise<void> {
  const token = tokenStore.get();
  let response: Response;
  try {
    response = await fetch(`/api/qa${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check your connection and try again.',
    );
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    if (response.status === 401 && token) onUnauthorized();
    throw new ApiError(
      response.status,
      payload?.error?.code ?? 'HTTP_ERROR',
      payload?.error?.message ?? `Download failed (${response.status})`,
    );
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function request<T>(url: string, init: RequestInit_): Promise<T> {
  const token = tokenStore.get();
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check your connection and try again.',
    );
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const err = payload?.error;
    if (response.status === 401 && token) onUnauthorized();
    throw new ApiError(
      response.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? `Request failed (${response.status})`,
      err?.details,
    );
  }
  return payload?.data as T;
}
