// src/integrations/appwrite/auth.ts
// Appwrite Auth helpers (server-side session validation via Users API).
// Uses the HttpOnly mmn_session cookie written by appwrite.functions.ts.

import { getCookie } from "@tanstack/react-start/server";
import { Query } from "node-appwrite";
import { isAppwriteConfigured } from "./config";
import { SESSION_COOKIE, validateSession } from "./authz";

/** Returns whether Appwrite is configured (env vars present). */
export function isAppwriteAuthConfigured(): boolean {
  return isAppwriteConfigured();
}

/** Returns the server-validated Appwrite user, or null when unauthenticated/unconfigured. */
export async function getAuthenticatedUser() {
  if (!isAppwriteAuthConfigured()) return null;
  const user = await validateSession(getCookie(SESSION_COOKIE) ?? null);
  return user ? { $id: user.$id } : null;
}

/** Checks whether the given user has the admin role (server-side only). */
export async function isAdminUser(userId: string): Promise<boolean> {
  if (!isAppwriteAuthConfigured()) return false;
  const user = await getAuthenticatedUser();
  if (!user || user.$id !== userId) return false;
  const { listUserRoleRows } = await import("./server");
  const response = await listUserRoleRows({
    queries: [Query.equal("user_id", userId), Query.equal("role", "admin")],
    total: true,
  });
  return response.total > 0;
}
