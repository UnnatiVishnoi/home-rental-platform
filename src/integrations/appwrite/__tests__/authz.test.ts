// src/integrations/appwrite/__tests__/authz.test.ts
//
// Authorization tests for Appwrite integration.
// Mocks server.ts and node-appwrite; no Appwrite connection required.
// Verifies: session validation, ownership, admin gating, property visibility,
// inquiry access, role escalation prevention.

/// <reference types="bun" />

import { describe, it, expect, beforeEach, mock } from "bun:test";

// ---------------------------------------------------------------------------
// Mock node-appwrite Users (session validation via users.read scope)
// ---------------------------------------------------------------------------

const mockListSessions = mock();
const mockGetUser = mock();

mock.module(
  "node-appwrite",
  () =>
    ({
      Client: mock(() => {
        const mockClient = {
          setEndpoint: (_e: string) => mockClient,
          setProject: (_p: string) => mockClient,
          setKey: (_k: string) => mockClient,
        };
        return mockClient;
      }),
      Users: mock(() => ({
        listSessions: mockListSessions,
        getUser: mockGetUser,
      })),
      Query: {
        limit: (n: number) => JSON.stringify({ method: "limit", values: [n] }),
        equal: (attribute: string, value: unknown) =>
          JSON.stringify({ method: "equal", attribute, values: [value] }),
      },
    }) as Record<string, unknown>,
);

// ---------------------------------------------------------------------------
// Mock ./server (TablesDB operations)
// ---------------------------------------------------------------------------

const mockGetPropertyRow = mock();
const mockGetProfileRow = mock();
const mockGetInquiryRow = mock();
const mockListUserRoleRows = mock();
const mockCreateUserRoleRow = mock();
const mockDeleteRow = mock();

mock.module(
  "../server",
  () =>
    ({
      getAdminTablesDB: mock(() => ({
        deleteRow: mockDeleteRow,
      })),
      getDatabaseId: mock((): string => "test_db_id"),
      listUserRoleRows: mockListUserRoleRows,
      getPropertyRow: mockGetPropertyRow,
      getProfileRow: mockGetProfileRow,
      getInquiryRow: mockGetInquiryRow,
      createUserRoleRow: mockCreateUserRoleRow,
    }) as Record<string, unknown>,
);

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

// Set Appwrite env vars for server-side auth validation in tests
process.env.APPWRITE_ENDPOINT = "https://cloud.appwrite.io/v1";
process.env.APPWRITE_PROJECT_ID = "test_project_id";
process.env.APPWRITE_API_KEY = "test_api_key";
process.env.APPWRITE_DATABASE_ID = "test_db_id";

const ADMIN_USER_ID = "admin_user_123";
const AGENT_USER_ID = "agent_user_456";
const REGULAR_USER_ID = "regular_user_789";
const PROPERTY_ID = "prop_skyline_penthouse";
const INQUIRY_ID = "inquiry_1";
const PROFILE_ID = "profile_regular_user_789";

const adminUser = {
  $id: ADMIN_USER_ID,
  email: "admin@example.com",
  name: "Admin",
};
const agentUser = {
  $id: AGENT_USER_ID,
  email: "agent@example.com",
  name: "Agent",
};
const regularUser = {
  $id: REGULAR_USER_ID,
  email: "user@example.com",
  name: "User",
};

const publishedProperty = {
  $id: PROPERTY_ID,
  slug: "skyline-penthouse",
  title: "Skyline Penthouse",
  status: "published",
  agent_id: AGENT_USER_ID,
  price_decimal: 18.5,
};

const draftProperty = {
  $id: PROPERTY_ID,
  slug: "skyline-penthouse",
  title: "Skyline Penthouse",
  status: "draft",
  agent_id: AGENT_USER_ID,
  price_decimal: 18.5,
};

const regularProfile = {
  $id: PROFILE_ID,
  user_id: REGULAR_USER_ID,
  full_name: "Regular User",
};

const inquiryByRegularUser = {
  $id: INQUIRY_ID,
  property_id: PROPERTY_ID,
  user_id: REGULAR_USER_ID,
  message: "I'd like to schedule a viewing.",
};

// ---------------------------------------------------------------------------
// Helper: set up mocks for a given user's roles
// ---------------------------------------------------------------------------

function setRoles(userId: string, roles: string[]) {
  mockListUserRoleRows.mockReturnValue({
    rows: roles.map((role) => ({ $id: "role_row_1", user_id: userId, role })),
    total: roles.length,
  } as unknown as {
    rows: Array<{ $id: string; user_id: string; role: string }>;
    total: number;
  });
}

function makeToken(userId: string, sessionId: string) {
  return Buffer.from(JSON.stringify({ userId, sessionId }), "utf-8").toString(
    "base64url",
  );
}

function sessionTokenFor(user: { $id: string }) {
  return makeToken(user.$id, `session_${user.$id}`);
}

function setSession(token: string | null, user: typeof adminUser | null) {
  if (token === null || !user) {
    mockListSessions.mockResolvedValue({ sessions: [] });
    mockGetUser.mockRejectedValue(new Error("No user"));
    return;
  }
  const decoded = JSON.parse(
    Buffer.from(token, "base64url").toString("utf-8"),
  ) as { userId: string; sessionId: string };
  mockListSessions.mockResolvedValue({
    sessions: [{ $id: decoded.sessionId, expire: null }],
  });
  mockGetUser.mockResolvedValue(
    user as unknown as { $id: string; email?: string; name?: string },
  );
}

// ---------------------------------------------------------------------------
// validateSession
// ---------------------------------------------------------------------------

describe("validateSession", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("returns null for null or malformed token", async () => {
    const { validateSession } = await import("../authz");
    expect(await validateSession(null)).toBeNull();
    expect(await validateSession("not-a-valid-token")).toBeNull();
  });

  it("returns user for a valid session belonging to that user", async () => {
    const token = makeToken(ADMIN_USER_ID, "session_admin_1");
    setSession(token, adminUser);
    const { validateSession } = await import("../authz");
    expect(await validateSession(token)).toEqual({ $id: ADMIN_USER_ID });
    expect(mockListSessions).toHaveBeenCalledWith({
      userId: ADMIN_USER_ID,
    });
  });

  it("returns null for an invalid/revoked session", async () => {
    mockListSessions.mockResolvedValue({ sessions: [] });
    const { validateSession } = await import("../authz");
    expect(
      await validateSession(makeToken(ADMIN_USER_ID, "revoked")),
    ).toBeNull();
  });

  it("returns null when the session does not belong to the supplied user (mismatched)", async () => {
    // users.listSessions(ADMIN_USER_ID) returns only that user's sessions;
    // a token pairing ADMIN_USER_ID with another user's session must be rejected.
    mockListSessions.mockResolvedValue({
      sessions: [{ $id: "session_of_admin", expire: null }],
    });
    const { validateSession } = await import("../authz");
    expect(
      await validateSession(makeToken(ADMIN_USER_ID, "session_of_other_user")),
    ).toBeNull();
    expect(
      await validateSession(makeToken(ADMIN_USER_ID, "nonexistent")),
    ).toBeNull();
  });

  it("returns null for an expired session", async () => {
    mockListSessions.mockResolvedValue({
      sessions: [{ $id: "expired_session", expire: "2020-01-01T00:00:00Z" }],
    });
    const { validateSession } = await import("../authz");
    expect(
      await validateSession(makeToken(ADMIN_USER_ID, "expired_session")),
    ).toBeNull();
  });

  it("returns null when the Users API throws", async () => {
    mockListSessions.mockRejectedValue(new Error("Service unavailable"));
    const { validateSession } = await import("../authz");
    expect(await validateSession(makeToken(ADMIN_USER_ID, "s1"))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// requireAuth
// ---------------------------------------------------------------------------

describe("requireAuth", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("throws 401 for null token", async () => {
    const { requireAuth } = await import("../authz");
    await expect(requireAuth(null)).rejects.toMatchObject({
      message: "Unauthenticated",
      statusCode: 401,
    });
  });

  it("returns user for valid token", async () => {
    setSession(sessionTokenFor(agentUser), agentUser);
    const { requireAuth } = await import("../authz");
    const result = await requireAuth(sessionTokenFor(agentUser));
    expect(result.$id).toBe(AGENT_USER_ID);
  });
});

// ---------------------------------------------------------------------------
// isAdminUserId / requireAdmin
// ---------------------------------------------------------------------------

describe("isAdminUserId", () => {
  it("returns true for admin user", async () => {
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { isAdminUserId } = await import("../authz");
    expect(await isAdminUserId(ADMIN_USER_ID)).toBe(true);
  });

  it("returns false for non-admin user", async () => {
    setRoles(REGULAR_USER_ID, ["user"]);
    const { isAdminUserId } = await import("../authz");
    expect(await isAdminUserId(REGULAR_USER_ID)).toBe(false);
  });

  it("returns false for agent user (not admin)", async () => {
    setRoles(AGENT_USER_ID, ["agent"]);
    const { isAdminUserId } = await import("../authz");
    expect(await isAdminUserId(AGENT_USER_ID)).toBe(false);
  });
});

describe("requireAdmin", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("throws 403 for regular user", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { requireAdmin } = await import("../authz");
    await expect(
      requireAdmin(sessionTokenFor(regularUser)),
    ).rejects.toMatchObject({
      message: "Forbidden: admin role required",
      statusCode: 403,
    });
  });

  it("returns admin user for admin", async () => {
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { requireAdmin } = await import("../authz");
    const result = await requireAdmin(sessionTokenFor(adminUser));
    expect(result.$id).toBe(ADMIN_USER_ID);
  });
});

// ---------------------------------------------------------------------------
// authorizeProfileAccess
// ---------------------------------------------------------------------------

describe("authorizeProfileAccess", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("allows owner to access their own profile", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { authorizeProfileAccess } = await import("../authz");
    const result = await authorizeProfileAccess(
      sessionTokenFor(regularUser),
      REGULAR_USER_ID,
    );
    expect(result.$id).toBe(REGULAR_USER_ID);
  });

  it("denies non-owner access to profile", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { authorizeProfileAccess } = await import("../authz");
    await expect(
      authorizeProfileAccess(sessionTokenFor(regularUser), "other_user_id"),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("allows admin to access any profile", async () => {
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizeProfileAccess } = await import("../authz");
    const result = await authorizeProfileAccess(
      sessionTokenFor(adminUser),
      REGULAR_USER_ID,
    );
    expect(result.$id).toBe(ADMIN_USER_ID);
  });
});

// ---------------------------------------------------------------------------
// authorizePropertyOwnership
// ---------------------------------------------------------------------------

describe("authorizePropertyOwnership", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
    mockGetPropertyRow.mockClear();
  });

  it("allows property agent to access their property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(agentUser), agentUser);
    setRoles(AGENT_USER_ID, ["agent"]);
    const { authorizePropertyOwnership } = await import("../authz");
    const result = await authorizePropertyOwnership(
      sessionTokenFor(agentUser),
      PROPERTY_ID,
    );
    expect(result.property.$id).toBe(PROPERTY_ID);
    expect(result.user.$id).toBe(AGENT_USER_ID);
  });

  it("denies non-owner access to property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { authorizePropertyOwnership } = await import("../authz");
    await expect(
      authorizePropertyOwnership(sessionTokenFor(regularUser), PROPERTY_ID),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("allows admin to access any property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizePropertyOwnership } = await import("../authz");
    const result = await authorizePropertyOwnership(
      sessionTokenFor(adminUser),
      PROPERTY_ID,
    );
    expect(result.property.$id).toBe(PROPERTY_ID);
    expect(result.user.$id).toBe(ADMIN_USER_ID);
  });

  it("returns 404 for non-existent property", async () => {
    mockGetPropertyRow.mockRejectedValue(new Error("Not found"));
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizePropertyOwnership } = await import("../authz");
    await expect(
      authorizePropertyOwnership(sessionTokenFor(adminUser), "nonexistent"),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

// ---------------------------------------------------------------------------
// authorizePropertyRead (published/unpublished visibility)
// ---------------------------------------------------------------------------

describe("authorizePropertyRead", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
    mockGetPropertyRow.mockClear();
  });

  it("allows public read of published property (no auth)", async () => {
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(null, PROPERTY_ID);
    expect(result).not.toBeNull();
    expect(result!.user).toBeNull();
    expect(result!.property.status).toBe("published");
  });

  it("denies public read of unpublished/draft property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      draftProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(null, PROPERTY_ID);
    expect(result).toBeNull();
  });

  it("allows owner to read their own draft property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      draftProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(agentUser), agentUser);
    setRoles(AGENT_USER_ID, ["agent"]);
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(
      sessionTokenFor(agentUser),
      PROPERTY_ID,
    );
    expect(result).not.toBeNull();
    expect(result!.user!.$id).toBe(AGENT_USER_ID);
  });

  it("denies non-owner read of unpublished property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      draftProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(
      sessionTokenFor(regularUser),
      PROPERTY_ID,
    );
    expect(result).toBeNull();
  });

  it("allows admin to read unpublished property", async () => {
    mockGetPropertyRow.mockResolvedValue(
      draftProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(
      sessionTokenFor(adminUser),
      PROPERTY_ID,
    );
    expect(result).not.toBeNull();
    expect(result!.user!.$id).toBe(ADMIN_USER_ID);
  });

  it("returns null for non-existent property", async () => {
    mockGetPropertyRow.mockRejectedValue(new Error("Not found"));
    const { authorizePropertyRead } = await import("../authz");
    const result = await authorizePropertyRead(null, "nonexistent");
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// assignUserRole (role escalation prevention)
// ---------------------------------------------------------------------------

describe("assignUserRole", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
    mockListUserRoleRows.mockClear();
    mockCreateUserRoleRow.mockClear();
  });

  it("allows admin to assign user role to another user", async () => {
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    mockListUserRoleRows
      .mockResolvedValueOnce({
        rows: [{ $id: "role_row_1", user_id: ADMIN_USER_ID, role: "admin" }],
        total: 1,
      } as unknown as {
        rows: Array<{ $id: string; user_id: string; role: string }>;
        total: number;
      })
      .mockResolvedValueOnce({ rows: [], total: 0 } as unknown as {
        rows: [];
        total: number;
      });
    mockCreateUserRoleRow.mockResolvedValue({
      $id: "new_role_row",
      user_id: REGULAR_USER_ID,
      role: "user",
    } as unknown as { $id: string; user_id: string; role: string });

    const { assignUserRole } = await import("../authz");
    const result = await assignUserRole(
      sessionTokenFor(adminUser),
      REGULAR_USER_ID,
      "user",
    );
    expect(result.user_id).toBe(REGULAR_USER_ID);
    expect(result.role).toBe("user");
  });

  it("rejects non-admin from assigning roles", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { assignUserRole } = await import("../authz");
    await expect(
      assignUserRole(sessionTokenFor(regularUser), REGULAR_USER_ID, "agent"),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("rejects when role already assigned", async () => {
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    mockListUserRoleRows
      .mockResolvedValueOnce({
        rows: [{ $id: "role_row_1", user_id: ADMIN_USER_ID, role: "admin" }],
        total: 1,
      } as unknown as {
        rows: Array<{ $id: string; user_id: string; role: string }>;
        total: number;
      })
      .mockResolvedValueOnce({
        rows: [{ $id: "existing", user_id: REGULAR_USER_ID, role: "agent" }],
        total: 1,
      } as unknown as {
        rows: Array<{ $id: string; user_id: string; role: string }>;
        total: number;
      });
    const { assignUserRole } = await import("../authz");
    await expect(
      assignUserRole(sessionTokenFor(adminUser), REGULAR_USER_ID, "agent"),
    ).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});

// ---------------------------------------------------------------------------
// authorizeInquiryRead
// ---------------------------------------------------------------------------

describe("authorizeInquiryRead", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
    mockGetInquiryRow.mockClear();
    mockGetPropertyRow.mockClear();
  });

  it("allows inquirer to read their own inquiry", async () => {
    mockGetInquiryRow.mockResolvedValue(
      inquiryByRegularUser as unknown as Awaited<
        ReturnType<typeof import("../server").getInquiryRow>
      >,
    );
    setSession(sessionTokenFor(regularUser), regularUser);
    const { authorizeInquiryRead } = await import("../authz");
    const result = await authorizeInquiryRead(
      sessionTokenFor(regularUser),
      INQUIRY_ID,
    );
    expect(result).not.toBeNull();
    expect(result!.inquiry.user_id).toBe(REGULAR_USER_ID);
  });

  it("allows listing agent to read inquiry for their property", async () => {
    mockGetInquiryRow.mockResolvedValue(
      inquiryByRegularUser as unknown as Awaited<
        ReturnType<typeof import("../server").getInquiryRow>
      >,
    );
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    setSession(sessionTokenFor(agentUser), agentUser);
    setRoles(AGENT_USER_ID, ["agent"]);
    const { authorizeInquiryRead } = await import("../authz");
    const result = await authorizeInquiryRead(
      sessionTokenFor(agentUser),
      INQUIRY_ID,
    );
    expect(result).not.toBeNull();
  });

  it("allows admin to read any inquiry", async () => {
    mockGetInquiryRow.mockResolvedValue(
      inquiryByRegularUser as unknown as Awaited<
        ReturnType<typeof import("../server").getInquiryRow>
      >,
    );
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizeInquiryRead } = await import("../authz");
    const result = await authorizeInquiryRead(
      sessionTokenFor(adminUser),
      INQUIRY_ID,
    );
    expect(result).not.toBeNull();
    expect(result!.user!.$id).toBe(ADMIN_USER_ID);
  });

  it("denies unrelated user from reading inquiry", async () => {
    mockGetInquiryRow.mockResolvedValue(
      inquiryByRegularUser as unknown as Awaited<
        ReturnType<typeof import("../server").getInquiryRow>
      >,
    );
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    const otherUser = {
      $id: "other_user_999",
      email: "other@example.com",
      name: "Other",
    };
    setSession(sessionTokenFor(otherUser), otherUser);
    setRoles("other_user_999", ["user"]);
    const { authorizeInquiryRead } = await import("../authz");
    const result = await authorizeInquiryRead(
      sessionTokenFor(otherUser),
      INQUIRY_ID,
    );
    expect(result).toBeNull();
  });

  it("returns null for non-existent inquiry", async () => {
    mockGetInquiryRow.mockRejectedValue(new Error("Not found"));
    const { authorizeInquiryRead } = await import("../authz");
    const result = await authorizeInquiryRead(
      sessionTokenFor(regularUser),
      "nonexistent",
    );
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// authorizeInquiryCreate
// ---------------------------------------------------------------------------

describe("authorizeInquiryCreate", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("allows authenticated user to create inquiry", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    const { authorizeInquiryCreate } = await import("../authz");
    const result = await authorizeInquiryCreate(sessionTokenFor(regularUser));
    expect(result.$id).toBe(REGULAR_USER_ID);
  });

  it("rejects unauthenticated inquiry creation", async () => {
    const { authorizeInquiryCreate } = await import("../authz");
    await expect(authorizeInquiryCreate(null)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
});

// ---------------------------------------------------------------------------
// authorizePropertyCreate
// ---------------------------------------------------------------------------

describe("authorizePropertyCreate", () => {
  beforeEach(() => {
    mockListSessions.mockClear();
    mockGetUser.mockClear();
  });

  it("allows agent to create property", async () => {
    setSession(sessionTokenFor(agentUser), agentUser);
    setRoles(AGENT_USER_ID, ["agent"]);
    const { authorizePropertyCreate } = await import("../authz");
    const result = await authorizePropertyCreate(sessionTokenFor(agentUser));
    expect(result.user.$id).toBe(AGENT_USER_ID);
    expect(result.roles).toContain("agent");
  });

  it("allows admin to create property", async () => {
    setSession(sessionTokenFor(adminUser), adminUser);
    setRoles(ADMIN_USER_ID, ["admin"]);
    const { authorizePropertyCreate } = await import("../authz");
    const result = await authorizePropertyCreate(sessionTokenFor(adminUser));
    expect(result.user.$id).toBe(ADMIN_USER_ID);
    expect(result.roles).toContain("admin");
  });

  it("rejects regular user from creating property", async () => {
    setSession(sessionTokenFor(regularUser), regularUser);
    setRoles(REGULAR_USER_ID, ["user"]);
    const { authorizePropertyCreate } = await import("../authz");
    await expect(
      authorizePropertyCreate(sessionTokenFor(regularUser)),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

// ---------------------------------------------------------------------------
// validateReferencesBeforeWrite
// ---------------------------------------------------------------------------

describe("validateReferencesBeforeWrite", () => {
  beforeEach(() => {
    mockGetPropertyRow.mockClear();
    mockGetProfileRow.mockClear();
  });

  it("passes when both user and property exist", async () => {
    mockGetProfileRow.mockResolvedValue(
      regularProfile as unknown as Awaited<
        ReturnType<typeof import("../server").getProfileRow>
      >,
    );
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    const { validateReferencesBeforeWrite } = await import("../authz");
    await expect(
      validateReferencesBeforeWrite({
        userId: REGULAR_USER_ID,
        propertyId: PROPERTY_ID,
      }),
    ).resolves.toBeUndefined();
  });

  it("throws when user does not exist", async () => {
    mockGetProfileRow.mockRejectedValue(new Error("Not found"));
    mockGetPropertyRow.mockResolvedValue(
      publishedProperty as unknown as Awaited<
        ReturnType<typeof import("../server").getPropertyRow>
      >,
    );
    const { validateReferencesBeforeWrite } = await import("../authz");
    await expect(
      validateReferencesBeforeWrite({
        userId: "nonexistent_user",
        propertyId: PROPERTY_ID,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("throws when property does not exist", async () => {
    mockGetProfileRow.mockResolvedValue(
      regularProfile as unknown as Awaited<
        ReturnType<typeof import("../server").getProfileRow>
      >,
    );
    mockGetPropertyRow.mockRejectedValue(new Error("Not found"));
    const { validateReferencesBeforeWrite } = await import("../authz");
    await expect(
      validateReferencesBeforeWrite({
        userId: REGULAR_USER_ID,
        propertyId: "nonexistent_prop",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
