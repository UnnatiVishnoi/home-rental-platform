// src/lib/__tests__/backend-proxy.test.ts
// Tests for the Vercel -> Render backend proxy helper.

/// <reference types="bun" />

import { describe, it, expect, afterEach } from "bun:test";
import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  extractSessionCookieValue,
  getBackendBaseUrl,
  isBackendSplitEnabled,
} from "../api/backend-proxy";

const originalBackendUrl = process.env.BACKEND_URL;
const originalViteBackendUrl = process.env.VITE_BACKEND_URL;

afterEach(() => {
  if (originalBackendUrl === undefined) delete process.env.BACKEND_URL;
  else process.env.BACKEND_URL = originalBackendUrl;
  if (originalViteBackendUrl === undefined) delete process.env.VITE_BACKEND_URL;
  else process.env.VITE_BACKEND_URL = originalViteBackendUrl;
});

describe("backend proxy configuration", () => {
  it("is disabled when no backend URL is set (local dev uses TanStack server functions)", () => {
    delete process.env.BACKEND_URL;
    delete process.env.VITE_BACKEND_URL;
    expect(getBackendBaseUrl()).toBeNull();
    expect(isBackendSplitEnabled()).toBe(false);
  });

  it("normalizes BACKEND_URL and enables split mode", () => {
    process.env.BACKEND_URL = "https://example.onrender.com/";
    expect(isBackendSplitEnabled()).toBe(true);
    expect(getBackendBaseUrl()).toBe("https://example.onrender.com");
    expect(CSRF_HEADER).toBe("x-requested-with");
    expect(CSRF_HEADER_VALUE).toBe("HomeRentalPlatform");
  });

  it("extracts mmn_session from Set-Cookie header", () => {
    expect(
      extractSessionCookieValue(
        "mmn_session=abc%2B123; Path=/; HttpOnly; Secure=true; SameSite=Lax",
      ),
    ).toBe("abc+123");
    expect(extractSessionCookieValue("other=1; Path=/")).toBeNull();
    expect(extractSessionCookieValue(null)).toBeNull();
  });
});
