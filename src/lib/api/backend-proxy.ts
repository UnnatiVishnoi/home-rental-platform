// src/lib/api/backend-proxy.ts
// Runtime switch between local TanStack server functions and the Render backend.
// When BACKEND_URL / VITE_BACKEND_URL is set, privileged operations proxy to Render.

export const CSRF_HEADER = "x-requested-with";
export const CSRF_HEADER_VALUE = "HomeRentalPlatform";

export function getBackendBaseUrl(): string | null {
  const url =
    (typeof process !== "undefined" ? process.env.BACKEND_URL : undefined) ||
    (typeof window !== "undefined"
      ? import.meta.env.VITE_BACKEND_URL
      : undefined) ||
    import.meta.env.VITE_BACKEND_URL ||
    (typeof process !== "undefined" ? process.env.VITE_BACKEND_URL : undefined);
  return url ? url.replace(/\/$/, "") : null;
}

export function isBackendSplitEnabled(): boolean {
  return Boolean(getBackendBaseUrl());
}

export interface BackendCallOptions {
  method?: "GET" | "POST";
  body?: unknown;
  cookieHeader?: string | null;
}

export interface BackendResponse<T> {
  status: number;
  data: T;
  setCookie: string | null;
}

export async function callBackendRaw<T>(
  path: string,
  options: BackendCallOptions = {},
): Promise<BackendResponse<T>> {
  const base = getBackendBaseUrl();
  if (!base) throw new Error("Backend URL is not configured");
  const method = options.method ?? "GET";
  const headers: Record<string, string> = {
    [CSRF_HEADER]: CSRF_HEADER_VALUE,
  };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookieHeader) headers["cookie"] = options.cookieHeader;

  const response = await fetch(`${base}/api${path}`, {
    method,
    headers,
    credentials: "include",
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null;
  return {
    status: response.status,
    data: json as T,
    setCookie: response.headers.get("set-cookie"),
  };
}

export async function callBackend<T>(
  path: string,
  options: BackendCallOptions = {},
): Promise<T> {
  const result = await callBackendRaw<T>(path, options);
  if (result.status < 200 || result.status >= 300) {
    throw new Error(
      (result.data as { error?: { message?: string } } | null)?.error
        ?.message ?? `Backend request failed (${result.status})`,
    );
  }
  return result.data;
}

/** Extract mmn_session value from a Set-Cookie header to mirror HttpOnly on Vercel. */
export function extractSessionCookieValue(
  setCookie: string | null,
): string | null {
  if (!setCookie) return null;
  const match = setCookie.match(/(?:^|,\s*)mmn_session=([^;,]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}
