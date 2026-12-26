// src/lib/auth.ts — Appwrite authentication helpers.
// Sessions live in an HttpOnly cookie managed by server functions;
// client-side JavaScript never reads or writes the session cookie.

import {
  clearSessionFn,
  establishSessionFn,
  getServerAuthState,
} from "@/lib/api/appwrite.functions";
import { getBrowserAccount } from "@/integrations/appwrite/browser";

/** Returns the server-validated Appwrite user, or null when unauthenticated/unconfigured. */
export async function getAuthenticatedUser(): Promise<{
  $id: string;
  id: string;
} | null> {
  const state = await getServerAuthState();
  return state.user ? { $id: state.user.$id, id: state.user.$id } : null;
}

/** Checks the admin role via the server-validated user_roles table. */
export async function isAdminUser(userId?: string): Promise<boolean> {
  const state = await getServerAuthState();
  if (!state.isAdmin) return false;
  return userId ? state.user?.$id === userId : true;
}

/** Verify and establish the HttpOnly session cookie after browser sign-in. */
export async function establishSession(userId: string, sessionId: string) {
  return establishSessionFn({ data: { userId, sessionId } });
}

/** Signs out of Appwrite in the browser and clears the HttpOnly session cookie. */
export async function signOut(): Promise<void> {
  try {
    await getBrowserAccount().deleteSession("current");
  } finally {
    await clearSessionFn();
  }
}
