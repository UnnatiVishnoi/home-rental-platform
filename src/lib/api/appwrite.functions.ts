// src/lib/api/appwrite.functions.ts
// Server-function boundary for Appwrite auth state, favorites, and inquiries.
// All session validation, ownership, and reference checks happen server-side.

import { createServerFn } from "@tanstack/react-start";
import {
  getCookie,
  getRequest,
  setCookie,
  deleteCookie,
} from "@tanstack/react-start/server";
import { ID, Permission, Query, Role } from "node-appwrite";

import { isAppwriteConfigured } from "@/integrations/appwrite/config";
import {
  callBackend,
  callBackendRaw,
  extractSessionCookieValue,
  isBackendSplitEnabled,
} from "./backend-proxy";
import {
  encodeSessionToken,
  SESSION_COOKIE,
  requireAuth,
  validateReferencesBeforeWrite,
  validateSession,
} from "@/integrations/appwrite/authz";
import {
  getAdminTablesDB,
  getDatabaseId,
  getPropertyRow,
  listFavoriteRows,
} from "@/integrations/appwrite/server";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 30,
};

async function ensureProfileForUser(userId: string): Promise<void> {
  const tablesDB = getAdminTablesDB();
  const databaseId = getDatabaseId();
  const { resolveTableId } = await import("@/integrations/appwrite/table-ids");
  const { provisionProfile } =
    await import("@/integrations/appwrite/provision-profile");
  await provisionProfile(
    {
      tablesDB,
      databaseId,
      tableId: await resolveTableId(tablesDB, databaseId, "profiles"),
    },
    userId,
  );
}

/** Establish an HttpOnly session cookie after verifying (userId, sessionId) via Users API. */
export const establishSessionFn = createServerFn({ method: "POST" })
  .validator((input: { userId: string; sessionId: string }) => input)
  .handler(async ({ data }) => {
    if (isBackendSplitEnabled()) {
      const res = await callBackendRaw<{
        ok?: boolean;
        error?: { message?: string };
      }>("/auth/establish", {
        method: "POST",
        body: data,
        cookieHeader: getRequest()?.headers.get("cookie") ?? null,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error(res.data?.error?.message ?? "Invalid session");
      }
      const value = extractSessionCookieValue(res.setCookie);
      if (value !== null) {
        setCookie(SESSION_COOKIE, value, COOKIE_OPTIONS);
      }
      return { ok: true };
    }
    if (!isAppwriteConfigured()) throw new Error("Appwrite is not configured");
    const token = encodeSessionToken(data.userId, data.sessionId);
    const user = await validateSession(token);
    if (!user || user.$id !== data.userId) {
      throw new Error("Invalid session");
    }
    await ensureProfileForUser(user.$id);
    setCookie(SESSION_COOKIE, token, COOKIE_OPTIONS);
    return { ok: true };
  });

/** Ensure the authenticated user's profile row exists (idempotent). */
export const ensureProfileFn = createServerFn({ method: "POST" }).handler(
  async () => {
    if (isBackendSplitEnabled()) {
      return callBackend<{ ok: boolean }>("/profile/ensure", {
        method: "POST",
        cookieHeader: getRequest()?.headers.get("cookie") ?? null,
      });
    }
    const user = await requireAuth(getCookie(SESSION_COOKIE) ?? null);
    await ensureProfileForUser(user.$id);
    return { ok: true };
  },
);

/** Clear the HttpOnly session cookie on sign-out. */
export const clearSessionFn = createServerFn({ method: "POST" }).handler(
  async () => {
    if (isBackendSplitEnabled()) {
      const res = await callBackendRaw<{ ok?: boolean }>("/auth/clear", {
        method: "POST",
        cookieHeader: getRequest()?.headers.get("cookie") ?? null,
      });
      if (res.status < 200 || res.status >= 300) {
        throw new Error("Sign-out failed");
      }
      deleteCookie(SESSION_COOKIE, { path: "/" });
      return { ok: true };
    }
    deleteCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  },
);

export const getServerAuthState = createServerFn({ method: "GET" }).handler(
  async () => {
    if (isBackendSplitEnabled()) {
      return callBackend<{ user: null | { $id: string }; isAdmin: boolean }>(
        "/auth/state",
        { cookieHeader: getRequest()?.headers.get("cookie") ?? null },
      );
    }
    if (!isAppwriteConfigured())
      return { user: null as null | { $id: string }, isAdmin: false };
    const token = getCookie(SESSION_COOKIE) ?? null;
    const { isAdminUserId } = await import("@/integrations/appwrite/authz");
    const user = await validateSession(token);
    if (!user) return { user: null, isAdmin: false };
    return { user, isAdmin: await isAdminUserId(user.$id) };
  },
);

async function resolvePropertyRow(idOrSlug: string) {
  const tablesDB = getAdminTablesDB();
  const databaseId = getDatabaseId();
  if (UUID_RE.test(idOrSlug)) {
    try {
      return await getPropertyRow(idOrSlug);
    } catch {
      return null;
    }
  }
  const { resolveTableId } = await import("@/integrations/appwrite/table-ids");
  const res = await tablesDB.listRows({
    databaseId,
    tableId: await resolveTableId(tablesDB, databaseId, "properties"),
    queries: [Query.equal("slug", idOrSlug), Query.limit(1)],
    total: true,
  });
  return (
    (res.rows[0] as unknown as Awaited<ReturnType<typeof getPropertyRow>>) ??
    null
  );
}

export const toggleFavoriteFn = createServerFn({ method: "POST" })
  .validator((propertyId: string) => propertyId)
  .handler(async ({ data }) => {
    if (isBackendSplitEnabled()) {
      return callBackend<{ ok: boolean; added: boolean }>("/favorites/toggle", {
        method: "POST",
        body: { propertyId: data },
        cookieHeader: getRequest()?.headers.get("cookie") ?? null,
      });
    }
    const user = await requireAuth(getCookie(SESSION_COOKIE) ?? null);
    const property = await resolvePropertyRow(data);
    if (!property) throw new Error("Property not found");

    const tablesDB = getAdminTablesDB();
    const databaseId = getDatabaseId();
    const existing = await listFavoriteRows({
      queries: [
        Query.equal("user_id", user.$id),
        Query.equal("property_id", property.$id),
      ],
      total: true,
    });
    const row = existing.rows[0];
    if (row) {
      await tablesDB.deleteRow({
        databaseId,
        tableId: "favorites",
        rowId: row.$id,
      });
      return { ok: true, added: false };
    }
    await tablesDB.createRow({
      databaseId,
      tableId: "favorites",
      rowId: ID.unique(),
      data: { user_id: user.$id, property_id: property.$id },
      permissions: [
        Permission.read(Role.user(user.$id)),
        Permission.update(Role.user(user.$id)),
        Permission.delete(Role.user(user.$id)),
      ],
    });
    return { ok: true, added: true };
  });

export const addInquiryFn = createServerFn({ method: "POST" })
  .validator(
    (input: { propertyId: string; message: string; contactPhone?: string }) =>
      input,
  )
  .handler(async ({ data }) => {
    if (isBackendSplitEnabled()) {
      return callBackend<{ ok: boolean }>("/inquiries", {
        method: "POST",
        body: {
          propertyId: data.propertyId,
          message: data.message,
          contactPhone: data.contactPhone,
        },
        cookieHeader: getRequest()?.headers.get("cookie") ?? null,
      });
    }
    const user = await requireAuth(getCookie(SESSION_COOKIE) ?? null);
    const property = await resolvePropertyRow(data.propertyId);
    if (!property) throw new Error("Property not found");
    await validateReferencesBeforeWrite({
      userId: user.$id,
      propertyId: property.$id,
    });

    const tablesDB = getAdminTablesDB();
    await tablesDB.createRow({
      databaseId: getDatabaseId(),
      tableId: "inquiries",
      rowId: ID.unique(),
      data: {
        property_id: property.$id,
        user_id: user.$id,
        message: data.message,
        contact_phone: data.contactPhone || null,
        status: "new",
      },
      permissions: [
        Permission.read(Role.user(user.$id)),
        Permission.update(Role.user(user.$id)),
        Permission.delete(Role.user(user.$id)),
      ],
    });
    return { ok: true };
  });
