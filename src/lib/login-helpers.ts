// Pure validation and OAuth configuration helpers for the login route.

export type LoginMode = "signin" | "signup";

export function validateLoginFields(
  mode: LoginMode,
  email: string,
  password: string,
  fullName: string,
): string | null {
  if (!email.trim()) return "Please enter your email address.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return "Please enter a valid email address.";
  }
  if (!password) return "Please enter your password.";
  if (mode === "signup" && password.length < 8) {
    return "Password must be at least 8 characters.";
  }
  if (mode === "signup" && !fullName.trim()) {
    return "Please enter your full name.";
  }
  return null;
}

export interface OAuthProviderStatus {
  google: boolean;
  apple: boolean;
  missingConfig: string;
}

/**
 * OAuth is only offered when explicitly enabled for this deployment.
 * Providers must also be configured in Appwrite Console -> Auth -> OAuth2 providers.
 */
export function getOAuthProviderStatus(): OAuthProviderStatus {
  const google = import.meta.env.VITE_APPWRITE_OAUTH_GOOGLE_ENABLED === "true";
  const apple = import.meta.env.VITE_APPWRITE_OAUTH_APPLE_ENABLED === "true";
  const missingConfig =
    "OAuth is not enabled. Configure Google/Apple providers in Appwrite Console (Auth -> OAuth2 providers) " +
    "and set VITE_APPWRITE_OAUTH_GOOGLE_ENABLED=true or VITE_APPWRITE_OAUTH_APPLE_ENABLED=true.";
  return { google, apple, missingConfig };
}

export function isRateLimitError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: unknown; type?: unknown; message?: unknown };
  return (
    Number(e.code) === 429 ||
    String(e.type ?? "").includes("rate_limit") ||
    String(e.message ?? "")
      .toLowerCase()
      .includes("rate limit")
  );
}

export function getAuthErrorMessage(error: unknown): string {
  if (isRateLimitError(error)) {
    return (
      "Too many registration/login attempts from this network. Appwrite limits account creation " +
      "to 10 requests per hour per IP. Wait for the rate limit to reset (check Retry-After / " +
      "X-RateLimit-Reset in the network response) before trying again."
    );
  }
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "Authentication failed. Please try again.";
}

/** Structured, secret-free diagnostics for browser console during development. */
export function describeAuthError(
  endpoint:
    | "account.getSession"
    | "account.get"
    | "account.create"
    | "account.createEmailPasswordSession"
    | "account.createOAuth2Session"
    | "establishSession",
  error: unknown,
): Record<string, unknown> {
  const e = (typeof error === "object" && error !== null ? error : {}) as {
    code?: unknown;
    type?: unknown;
    message?: unknown;
    response?: unknown;
  };
  return {
    endpoint,
    status: e.code ?? null,
    type: e.type ?? null,
    message:
      typeof e.message === "string" ? e.message : String(e.message ?? ""),
    // Appwrite Web SDK exceptions do not expose response headers; log any
    // parsed fields from the response body if present (never log credentials).
    rateLimited: isRateLimitError(error),
    hasResponseBody: typeof e.response === "string" && e.response.length > 0,
  };
}
