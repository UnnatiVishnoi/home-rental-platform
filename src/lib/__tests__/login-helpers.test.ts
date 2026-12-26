// src/routes/__tests__/login-helpers.test.ts
// Focused tests for login input validation and OAuth gating.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";

import {
  describeAuthError,
  getAuthErrorMessage,
  getOAuthProviderStatus,
  isRateLimitError,
  validateLoginFields,
} from "../login-helpers";

describe("validateLoginFields", () => {
  it("requires valid email and password", () => {
    expect(validateLoginFields("signin", "", "secret123", "")).toContain(
      "email",
    );
    expect(
      validateLoginFields("signin", "not-an-email", "secret123", ""),
    ).toContain("valid email");
    expect(validateLoginFields("signin", "a@example.com", "", "")).toContain(
      "password",
    );
    expect(
      validateLoginFields("signin", "a@example.com", "secret123", ""),
    ).toBeNull();
  });

  it("requires full name and >=8 char password on signup", () => {
    expect(
      validateLoginFields("signup", "a@example.com", "short", "Jane"),
    ).toContain("8 characters");
    expect(
      validateLoginFields("signup", "a@example.com", "secret123", ""),
    ).toContain("full name");
    expect(
      validateLoginFields("signup", "a@example.com", "secret123", "Jane"),
    ).toBeNull();
  });
});

describe("getOAuthProviderStatus", () => {
  it("disables OAuth by default with an explanation", () => {
    const status = getOAuthProviderStatus();
    expect(status.google).toBe(false);
    expect(status.apple).toBe(false);
    expect(status.missingConfig).toContain(
      "VITE_APPWRITE_OAUTH_GOOGLE_ENABLED",
    );
  });
});

describe("getAuthErrorMessage", () => {
  it("extracts meaningful messages", () => {
    expect(getAuthErrorMessage(new Error("Invalid credentials"))).toBe(
      "Invalid credentials",
    );
    expect(getAuthErrorMessage({ message: "User already exists" })).toBe(
      "User already exists",
    );
    expect(getAuthErrorMessage(undefined)).toContain("Authentication failed");
  });

  it("shows a clear non-retrying rate-limit message for 429", () => {
    const err = {
      code: 429,
      type: "general_rate_limit_exceeded",
      message: "Rate limit for the current endpoint has been exceeded.",
    };
    expect(isRateLimitError(err)).toBe(true);
    const msg = getAuthErrorMessage(err);
    expect(msg).toContain("10 requests per hour");
    expect(msg).toContain("Retry-After");
  });
});

describe("describeAuthError", () => {
  it("reports endpoint/status/type without credentials", () => {
    const info = describeAuthError("account.create", {
      code: 429,
      type: "general_rate_limit_exceeded",
      message: "Rate limit exceeded",
    });
    expect(info).toMatchObject({
      endpoint: "account.create",
      status: 429,
      type: "general_rate_limit_exceeded",
      rateLimited: true,
    });
  });
});
