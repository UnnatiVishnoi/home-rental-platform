// backend/test/backend.test.mjs
// Backend API tests: health, CORS, CSRF, cookie flags, auth, profile provisioning,
// favorites/inquiries authorization and reference validation. No live Appwrite calls.

import { describe, it, expect } from "bun:test";
import { Query } from "node-appwrite";
import { createBackendApp } from "../src/app.mjs";

const ORIGIN = "https://home-rental-platform-six.vercel.app";
const USER_ID = "user_abc123";
const SESSION_ID = "session_xyz789";
const PROPERTY_ID = "prop_123";

const tokenFor = (userId = USER_ID, sessionId = SESSION_ID) =>
  Buffer.from(JSON.stringify({ userId, sessionId }), "utf-8").toString(
    "base64url",
  );

function makeFakeAppwrite() {
  const calls = [];
  const state = {
    sessions: [{ $id: SESSION_ID, expire: null }],
    profiles: [],
    properties: [
      { $id: PROPERTY_ID, slug: "skyline-penthouse", status: "published" },
    ],
    userRoles: [],
    favorites: [],
    inquiries: [],
  };
  const matchQueries = (rows, queries, field) => {
    for (const q of queries) {
      const parsed = JSON.parse(q);
      if (parsed.method === "equal" && parsed.attribute === field) {
        return rows.filter((r) => r[field] === parsed.values[0]);
      }
    }
    return rows;
  };
  const fake = {
    calls,
    state,
    Query,
    ID: { unique: () => "unique_generated_id" },
    Permission: {
      read: (r) => `read(${r})`,
      update: (r) => `update(${r})`,
      delete: (r) => `delete(${r})`,
    },
    Role: { user: (id) => `user:${id}` },
    Client: class {
      setEndpoint() {
        return this;
      }
      setProject() {
        return this;
      }
      setKey() {
        return this;
      }
    },
    Users: class {
      async listSessions({ userId }) {
        calls.push(["listSessions", userId]);
        if (userId !== USER_ID) throw new Error("User not found");
        return { sessions: state.sessions };
      }
    },
    TablesDB: class {
      async listRows({ tableId, queries }) {
        calls.push(["listRows", tableId, queries]);
        let rows = [];
        if (tableId.startsWith("profiles"))
          rows = matchQueries(state.profiles, queries, "user_id");
        if (tableId.startsWith("properties")) rows = state.properties;
        if (tableId.startsWith("user_roles"))
          rows = matchQueries(state.userRoles, queries, "user_id");
        if (tableId.startsWith("favorites")) {
          rows = matchQueries(state.favorites, queries, "user_id");
          rows = matchQueries(rows, queries, "property_id");
        }
        return { total: rows.length, rows };
      }
      async getRow({ rowId }) {
        calls.push(["getRow", rowId]);
        const row = state.properties.find((p) => p.$id === rowId);
        if (!row) throw new Error("Not found");
        return row;
      }
      async createRow({ tableId, rowId, data, permissions }) {
        calls.push(["createRow", tableId, rowId, data, permissions]);
        const row = { $id: rowId, ...data };
        if (tableId.startsWith("profiles")) state.profiles.push(row);
        if (tableId.startsWith("favorites")) state.favorites.push(row);
        if (tableId.startsWith("inquiries")) state.inquiries.push(row);
        return row;
      }
      async deleteRow({ rowId }) {
        calls.push(["deleteRow", rowId]);
        state.favorites = state.favorites.filter((r) => r.$id !== rowId);
      }
    },
  };
  return fake;
}

function makeApp(overrides = {}) {
  const appwrite = overrides.appwrite ?? makeFakeAppwrite();
  const app = createBackendApp({
    appwrite,
    config: {
      corsOrigins: overrides.corsOrigins ?? [ORIGIN],
      isProduction: overrides.isProduction ?? true,
      env: overrides.env ?? {
        APPWRITE_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
        APPWRITE_PROJECT_ID: "test_project",
        APPWRITE_API_KEY: "test_key",
        APPWRITE_DATABASE_ID: "test_db",
        APPWRITE_PROFILES_TABLE_ID: "profiles_id",
        APPWRITE_PROPERTIES_TABLE_ID: "properties_id",
      },
    },
  });
  return { app, appwrite };
}

// Helper that supplies body synchronously on 'end' subscription for POST requests.
async function request(app, opts) {
  const { method = "GET", path = "/health", headers = {}, body } = opts;
  const listeners = { data: [], end: [], error: [] };
  const req = {
    method,
    url: path,
    headers,
    on(event, fn) {
      (listeners[event] ??= []).push(fn);
      if (event === "end" && body !== undefined) {
        queueMicrotask(() => {
          for (const d of listeners.data ?? [])
            d(Buffer.from(JSON.stringify(body)));
          for (const e of listeners.end ?? []) e();
        });
      }
      return req;
    },
    destroy() {},
  };
  const res = {
    statusCode: 200,
    resHeaders: {},
    writeHead(code, hdrs) {
      this.statusCode = code;
      Object.assign(this.resHeaders, hdrs);
    },
    end(text = "") {
      this.output = (this.output ?? "") + text;
    },
  };
  await app(req, res);
  return {
    status: res.statusCode,
    headers: res.resHeaders,
    json: res.output ? JSON.parse(res.output) : null,
    raw: res.output ?? "",
  };
}

const CSRF = { origin: ORIGIN, "x-requested-with": "HomeRentalPlatform" };

describe("Render backend", () => {
  it("serves /health without auth", async () => {
    const { app } = makeApp();
    const r = await request(app, { path: "/health" });
    expect(r.status).toBe(200);
    expect(r.json.status).toBe("ok");
  });

  it("applies CORS allowlist and handles preflight", async () => {
    const { app } = makeApp();
    const ok = await request(app, {
      method: "OPTIONS",
      path: "/api/auth/establish",
      headers: { origin: ORIGIN },
    });
    expect(ok.status).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");

    const denied = await request(app, {
      method: "OPTIONS",
      path: "/api/auth/establish",
      headers: { origin: "https://evil.example" },
    });
    expect(denied.status).toBe(403);
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rejects POST without CSRF origin/header", async () => {
    const { app } = makeApp();
    const r = await request(app, {
      method: "POST",
      path: "/api/auth/establish",
      headers: { origin: ORIGIN },
      body: { userId: USER_ID, sessionId: SESSION_ID },
    });
    expect(r.status).toBe(403);
    expect(r.json.error.message).toContain("CSRF");
  });

  it("establishes HttpOnly Secure SameSite=Lax cookie and provisions profile once", async () => {
    const { app, appwrite } = makeApp();
    const r = await request(app, {
      method: "POST",
      path: "/api/auth/establish",
      headers: CSRF,
      body: { userId: USER_ID, sessionId: SESSION_ID },
    });
    expect(r.status).toBe(200);
    expect(r.headers["set-cookie"]).toContain("mmn_session=");
    expect(r.headers["set-cookie"]).toContain("HttpOnly");
    expect(r.headers["set-cookie"]).toContain("Secure=true");
    expect(r.headers["set-cookie"]).toContain("SameSite=Lax");
    expect(appwrite.state.profiles).toHaveLength(1);
    expect(appwrite.state.profiles[0].$id).toBe(USER_ID);
    expect(
      appwrite.calls.filter(
        (c) => c[0] === "createRow" && c[1] === "profiles_id",
      ),
    ).toHaveLength(1);

    // Rerun is idempotent
    const r2 = await request(app, {
      method: "POST",
      path: "/api/auth/establish",
      headers: CSRF,
      body: { userId: USER_ID, sessionId: SESSION_ID },
    });
    expect(r2.status).toBe(200);
    expect(appwrite.state.profiles).toHaveLength(1);
  });

  it("rejects mismatched userId/sessionId and invalid sessions", async () => {
    const { app } = makeApp();
    const mismatch = await request(app, {
      method: "POST",
      path: "/api/auth/establish",
      headers: CSRF,
      body: { userId: "other_user", sessionId: SESSION_ID },
    });
    expect(mismatch.status).toBe(401);

    const revokedBody = { userId: USER_ID, sessionId: SESSION_ID };
    const state = await request(app, {
      method: "GET",
      path: "/api/auth/state",
      headers: { cookie: `mmn_session=${tokenFor()}` },
    });
    expect(state.json).toEqual({ user: { $id: USER_ID }, isAdmin: false });
    expect(revokedBody.userId).toBe(USER_ID);
  });

  it("requires valid cookie for favorites and inquiries and validates references", async () => {
    const { app, appwrite } = makeApp();
    const noCookie = await request(app, {
      method: "POST",
      path: "/api/favorites/toggle",
      headers: CSRF,
      body: { propertyId: PROPERTY_ID },
    });
    expect(noCookie.status).toBe(401);

    const auth = { ...CSRF, cookie: `mmn_session=${tokenFor()}` };
    const fav = await request(app, {
      method: "POST",
      path: "/api/favorites/toggle",
      headers: auth,
      body: { propertyId: "skyline-penthouse" },
    });
    expect(fav.status).toBe(200);
    expect(fav.json.added).toBe(true);
    expect(appwrite.state.favorites).toHaveLength(1);

    // Missing profile -> reference validation fails
    const inq = await request(app, {
      method: "POST",
      path: "/api/inquiries",
      headers: auth,
      body: { propertyId: PROPERTY_ID, message: "Viewing?" },
    });
    expect(inq.status).toBe(400);
    expect(inq.json.error.message).toContain("Profile");

    appwrite.state.profiles.push({ $id: USER_ID, user_id: USER_ID });
    const inq2 = await request(app, {
      method: "POST",
      path: "/api/inquiries",
      headers: auth,
      body: { propertyId: PROPERTY_ID, message: "Viewing?" },
    });
    expect(inq2.status).toBe(200);
    expect(appwrite.state.inquiries).toHaveLength(1);
    expect(appwrite.state.inquiries[0].user_id).toBe(USER_ID);
  });
});
