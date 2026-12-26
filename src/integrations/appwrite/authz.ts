// src/integrations/appwrite/authz.ts
//
// Server-side authorization layer for Appwrite TablesDB operations.
//
// CRITICAL SECURITY MODEL:
//   When using the Appwrite server SDK with APPWRITE_API_KEY, Appwrite row-level
//   permissions are BYPASSED (API key has full access). Therefore ALL authorization
//   must be enforced in this application layer BEFORE calling any server.ts write
//   operation. Never trust client-supplied user IDs, roles, or permissions.
//
// Import like: import { requireAuth, requireAdmin, authorizePropertyWrite } from "@/integrations/appwrite/authz";

import { Client, Users, Query, type Models } from "node-appwrite";
import {
  getAdminTablesDB,
  getDatabaseId,
  listUserRoleRows,
  getPropertyRow,
  getProfileRow,
  getInquiryRow,
  type AppwritePropertyRow,
  type AppwriteProfileRow,
  type AppwriteInquiryRow,
  type AppwriteUserRoleRow,
} from "./server";
import type { AppRole } from "./types";

// ---------------------------------------------------------------------------
// Session validation
// ---------------------------------------------------------------------------

interface AuthenticatedUser {
  $id: string;
  email?: string;
  name?: string;
}

function getServerAuthConfig() {
  const endpoint = process.env.APPWRITE_ENDPOINT;
  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  if (!endpoint || !projectId || !apiKey) {
    throw new Error("Appwrite server config not available");
  }
  return { endpoint, projectId, apiKey };
}

export const SESSION_COOKIE = "mmn_session";

/** Encode the server-validated (userId, sessionId) pair for an HttpOnly cookie. */
export function encodeSessionToken(userId: string, sessionId: string): string {
  return Buffer.from(JSON.stringify({ userId, sessionId }), "utf-8").toString(
    "base64url",
  );
}

function decodeSessionToken(
  token: string,
): { userId: string; sessionId: string } | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(token, "base64url").toString("utf-8"),
    ) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as { userId?: unknown }).userId !== "string" ||
      typeof (parsed as { sessionId?: unknown }).sessionId !== "string"
    ) {
      return null;
    }
    const { userId, sessionId } = parsed as {
      userId: string;
      sessionId: string;
    };
    if (!userId || !sessionId) return null;
    return { userId, sessionId };
  } catch {
    return null;
  }
}

/**
 * Validate an Appwrite session token server-side using the Users API
 * (`users.read` scope) — no legacy `account` scope required.
 *
 * The supplied token encodes BOTH userId and sessionId in an HttpOnly cookie.
 * We never trust the supplied userId by itself: users.listSessions(userId)
 * must contain the exact sessionId, and the session must not be expired.
 */
export async function validateSession(
  sessionToken: string | null,
): Promise<AuthenticatedUser | null> {
  const decoded = sessionToken ? decodeSessionToken(sessionToken) : null;
  if (!decoded) return null;

  const { endpoint, projectId, apiKey } = getServerAuthConfig();
  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);
  const users = new Users(client);

  try {
    const response = await users.listSessions({
      userId: decoded.userId,
    });
    const sessions = (response.sessions ?? []) as Array<{
      $id: string;
      expire?: string | null;
    }>;
    const match = sessions.find((s) => s.$id === decoded.sessionId);
    if (!match) return null; // missing, revoked, or mismatched session
    if (match.expire && new Date(match.expire).getTime() <= Date.now()) {
      return null; // expired
    }
    return { $id: decoded.userId };
  } catch {
    return null;
  }
}

/**
 * Get the authenticated user from a session token. Throws if unauthenticated.
 */
export async function requireAuth(
  sessionToken: string | null,
): Promise<AuthenticatedUser> {
  const user = await validateSession(sessionToken);
  if (!user) {
    const error = new Error("Unauthenticated");
    (error as { statusCode?: number }).statusCode = 401;
    throw error;
  }
  return user;
}

// ---------------------------------------------------------------------------
// Role resolution (server-side)
// ---------------------------------------------------------------------------

/**
 * Resolve the set of roles for a given Appwrite user ID by querying the
 * user_roles table. Never trusts client-supplied roles.
 */
export async function getUserRoles(userId: string): Promise<AppRole[]> {
  const response = await listUserRoleRows({
    queries: [Query.equal("user_id", userId)],
    total: true,
  });
  return (response.rows ?? []).map((r) => r.role as AppRole);
}

/**
 * Check whether a user has the admin role.
 */
export async function isAdminUserId(userId: string): Promise<boolean> {
  const roles = await getUserRoles(userId);
  return roles.includes("admin");
}

/**
 * Require that the authenticated user is an admin. Throws 403 if not.
 */
export async function requireAdmin(
  sessionToken: string | null,
): Promise<AuthenticatedUser> {
  const user = await requireAuth(sessionToken);
  if (!(await isAdminUserId(user.$id))) {
    const error = new Error("Forbidden: admin role required");
    (error as { statusCode?: number }).statusCode = 403;
    throw error;
  }
  return user;
}

// ---------------------------------------------------------------------------
// Ownership verification
// ---------------------------------------------------------------------------

/**
 * Verify that the authenticated user owns the given profile row, or is an admin.
 * Throws 403 if neither.
 */
export async function authorizeProfileAccess(
  sessionToken: string | null,
  profileUserId: string,
): Promise<AuthenticatedUser> {
  const user = await requireAuth(sessionToken);
  const isOwner = profileUserId === user.$id;
  const isAdmin = await isAdminUserId(user.$id);
  if (!isOwner && !isAdmin) {
    const error = new Error("Forbidden: insufficient profile access");
    (error as { statusCode?: number }).statusCode = 403;
    throw error;
  }
  return user;
}

/**
 * Verify that the authenticated user owns the given property (agent_id), or is an admin.
 * Throws 403 if neither. Returns the property row for further use.
 */
export async function authorizePropertyOwnership(
  sessionToken: string | null,
  propertyId: string,
): Promise<{ user: AuthenticatedUser; property: AppwritePropertyRow }> {
  const user = await requireAuth(sessionToken);
  let property: AppwritePropertyRow;
  try {
    property = await getPropertyRow(propertyId);
  } catch {
    const error = new Error("Not found");
    (error as { statusCode?: number }).statusCode = 404;
    throw error;
  }
  if (!property) {
    const error = new Error("Not found");
    (error as { statusCode?: number }).statusCode = 404;
    throw error;
  }
  const isOwner = property.agent_id === user.$id;
  const isAdmin = await isAdminUserId(user.$id);
  if (!isOwner && !isAdmin) {
    const error = new Error("Forbidden: insufficient property access");
    (error as { statusCode?: number }).statusCode = 403;
    throw error;
  }
  return { user, property };
}

/**
 * Verify that the authenticated user can read a property row.
 * Published properties are readable by everyone; unpublished only by owner/admins.
 * Returns null if the property does not exist or is unpublished and inaccessible.
 */
export async function authorizePropertyRead(
  sessionToken: string | null,
  propertyId: string,
): Promise<{
  user: AuthenticatedUser | null;
  property: AppwritePropertyRow;
} | null> {
  let property: AppwritePropertyRow;
  try {
    property = await getPropertyRow(propertyId);
  } catch {
    return null;
  }
  if (!property) return null;

  const isPublished = property.status === "published";
  if (isPublished) {
    // Public read — no authentication required
    return { user: null, property };
  }

  // Unpublished: require authentication and ownership/admin
  let user: AuthenticatedUser | null;
  try {
    user = await requireAuth(sessionToken);
  } catch {
    return null;
  }
  const isOwner = property.agent_id === user.$id;
  const isAdmin = await isAdminUserId(user.$id);
  if (!isOwner && !isAdmin) return null;
  return { user, property };
}

// ---------------------------------------------------------------------------
// Role management (server-side only)
// ---------------------------------------------------------------------------

/**
 * Create or update a user role. Only admins can call this.
 * Prevents users from assigning themselves admin or agent roles.
 *
 * @param sessionToken - The caller's session token (must be admin)
 * @param targetUserId - The Appwrite user ID to assign the role to
 * @param role - The role to assign ("admin" | "agent" | "user")
 */
export async function assignUserRole(
  sessionToken: string | null,
  targetUserId: string,
  role: AppRole,
): Promise<AppwriteUserRoleRow> {
  const caller = await requireAdmin(sessionToken);

  // Non-admin callers are rejected by requireAdmin above. The server is the
  // trust boundary — client-supplied targetUserId and role are accepted only
  // because the caller is a verified admin.
  const existing = await listUserRoleRows({
    queries: [Query.equal("user_id", targetUserId), Query.equal("role", role)],
    total: true,
  });
  if (existing.total > 0) {
    const error = new Error("Role already assigned");
    (error as { statusCode?: number }).statusCode = 409;
    throw error;
  }

  const { createUserRoleRow } = await import("./server");
  return createUserRoleRow({
    data: { user_id: targetUserId, role },
    // Table-level permissions on user_roles are empty (no client write),
    // so this server-side write bypasses row permissions via API key.
    permissions: [],
  });
}

/**
 * Remove a role from a user. Only admins can call this.
 */
export async function removeUserRole(
  sessionToken: string | null,
  targetUserId: string,
  role: AppRole,
): Promise<void> {
  await requireAdmin(sessionToken);

  const { listUserRoleRows } = await import("./server");
  const response = await listUserRoleRows({
    queries: [Query.equal("user_id", targetUserId), Query.equal("role", role)],
    total: true,
  });
  const row = response.rows?.[0];
  if (!row) {
    const error = new Error("Role not found");
    (error as { statusCode?: number }).statusCode = 404;
    throw error;
  }

  const tablesDB = getAdminTablesDB();
  await tablesDB.deleteRow({
    databaseId: getDatabaseId(),
    tableId: "user_roles",
    rowId: row.$id,
  });
}

// ---------------------------------------------------------------------------
// Inquiry access control
// ---------------------------------------------------------------------------

/**
 * Verify inquiry access:
 *   - Inquirer (user_id): can read their own inquiries
 *   - Listing agent (property's agent_id): can read inquiries on their properties
 *   - Admin: can read all inquiries
 *
 * Returns the inquiry row if access is granted, null otherwise.
 * Users cannot update or delete inquiries (enforced by caller).
 */
export async function authorizeInquiryRead(
  sessionToken: string | null,
  inquiryId: string,
): Promise<{
  user: AuthenticatedUser | null;
  inquiry: AppwriteInquiryRow;
} | null> {
  let inquiry: AppwriteInquiryRow;
  try {
    inquiry = await getInquiryRow(inquiryId);
  } catch {
    return null;
  }
  if (!inquiry) return null;

  // Inquirer can always read their own inquiry
  const user = await validateSession(sessionToken);
  if (user && inquiry.user_id === user.$id) {
    return { user, inquiry };
  }

  // Listing agent can read inquiries for their properties
  if (user) {
    const property = await getPropertyRow(inquiry.property_id);
    if (property && property.agent_id === user.$id) {
      return { user, inquiry };
    }
    // Admin can read all inquiries
    if (await isAdminUserId(user.$id)) {
      return { user, inquiry };
    }
  }

  return null;
}

/**
 * Verify that a user can create an inquiry for a property.
 * Any authenticated user can create an inquiry.
 */
export async function authorizeInquiryCreate(
  sessionToken: string | null,
): Promise<AuthenticatedUser> {
  return requireAuth(sessionToken);
}

// ---------------------------------------------------------------------------
// Property write access (create/update)
// ---------------------------------------------------------------------------

/**
 * Verify that a user can create a property.
 * Only authenticated users with agent or admin role can create properties.
 */
export async function authorizePropertyCreate(
  sessionToken: string | null,
): Promise<{ user: AuthenticatedUser; roles: AppRole[] }> {
  const user = await requireAuth(sessionToken);
  const roles = await getUserRoles(user.$id);
  const canCreate = roles.includes("agent") || roles.includes("admin");
  if (!canCreate) {
    const error = new Error(
      "Forbidden: agent or admin role required to create property",
    );
    (error as { statusCode?: number }).statusCode = 403;
    throw error;
  }
  return { user, roles };
}

/**
 * Verify that a user can update a property.
 * Only the property's agent or an admin can update.
 * Additionally enforces that unpublished properties remain protected.
 */
export async function authorizePropertyUpdate(
  sessionToken: string | null,
  propertyId: string,
): Promise<{ user: AuthenticatedUser; property: AppwritePropertyRow }> {
  const { user, property } = await authorizePropertyOwnership(
    sessionToken,
    propertyId,
  );
  return { user, property };
}

// ---------------------------------------------------------------------------
// Foreign-key / reference validation helpers
// ---------------------------------------------------------------------------

/**
 * Validate that a referenced Appwrite user row exists.
 */
export async function validateUserExists(userId: string): Promise<boolean> {
  const { getProfileRow } = await import("./server");
  try {
    await getProfileRow(userId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate that a referenced property row exists.
 */
export async function validatePropertyExists(
  propertyId: string,
): Promise<boolean> {
  try {
    await getPropertyRow(propertyId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Validate multiple references before a write operation.
 * Throws if any reference is invalid.
 */
export async function validateReferencesBeforeWrite(params: {
  userId?: string;
  propertyId: string;
}): Promise<void> {
  const errors: string[] = [];
  if (params.userId !== undefined) {
    if (!(await validateUserExists(params.userId))) {
      errors.push(`User not found: ${params.userId}`);
    }
  }
  if (!(await validatePropertyExists(params.propertyId))) {
    errors.push(`Property not found: ${params.propertyId}`);
  }
  if (errors.length > 0) {
    const error = new Error(errors.join(", "));
    (error as { statusCode?: number }).statusCode = 400;
    throw error;
  }
}
