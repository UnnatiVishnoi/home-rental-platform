// backend/src/app.mjs
// Render-compatible Node.js backend for Home Rental Platform.
// Owns all privileged Appwrite Server SDK calls and HttpOnly session cookies.

const COOKIE_NAME = "mmn_session";
const CSRF_HEADER = "x-requested-with";
const CSRF_HEADER_VALUE = "HomeRentalPlatform";

function encodeSessionToken(userId, sessionId) {
  return Buffer.from(JSON.stringify({ userId, sessionId }), "utf-8").toString(
    "base64url",
  );
}

function decodeSessionToken(token) {
  try {
    const parsed = JSON.parse(
      Buffer.from(token, "base64url").toString("utf-8"),
    );
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.sessionId !== "string" ||
      !parsed.userId ||
      !parsed.sessionId
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    out[key] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf-8")));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function cookieAttributes(isProduction, sameSite = "Lax") {
  return [
    "Path=/",
    "HttpOnly",
    `SameSite=${sameSite}`,
    `Secure=${isProduction ? "true" : "false"}`,
    "Max-Age=2592000",
  ].join("; ");
}

/**
 * @param {object} deps
 * @param {any} deps.appwrite - node-appwrite module (Client, Users, TablesDB, Query, ID, Permission, Role)
 * @param {object} deps.config
 * @param {string[]} deps.config.corsOrigins - allowed frontend origins
 * @param {boolean} deps.config.isProduction
 * @param {object} [deps.config.env] - server env (APPWRITE_* + table IDs)
 */
export function createBackendApp({ appwrite, config }) {
  const env = config.env ?? process.env;
  const allowedOrigins = new Set(
    (config.corsOrigins ?? [])
      .map((o) => String(o).trim().replace(/\/$/, ""))
      .filter(Boolean),
  );
  const isProduction = Boolean(config.isProduction);
  const sameSite = ["Lax", "None", "Strict"].includes(config.sameSite)
    ? config.sameSite
    : "Lax";
  const { Client, Users, TablesDB, Query, ID, Permission, Role } = appwrite;

  function getAdmin() {
    const endpoint = env.APPWRITE_ENDPOINT;
    const projectId = env.APPWRITE_PROJECT_ID;
    const apiKey = env.APPWRITE_API_KEY;
    const databaseId = env.APPWRITE_DATABASE_ID;
    const missing = [];
    if (!endpoint) missing.push("APPWRITE_ENDPOINT");
    if (!projectId) missing.push("APPWRITE_PROJECT_ID");
    if (!apiKey) missing.push("APPWRITE_API_KEY");
    if (!databaseId) missing.push("APPWRITE_DATABASE_ID");
    if (missing.length)
      throw new Error(`Missing backend env: ${missing.join(", ")}`);
    const client = new Client()
      .setEndpoint(endpoint)
      .setProject(projectId)
      .setKey(apiKey);
    return {
      users: new Users(client),
      tablesDB: new TablesDB(client),
      databaseId,
    };
  }

  function tableId(name) {
    if (name === "profiles")
      return env.APPWRITE_PROFILES_TABLE_ID || "profiles";
    if (name === "properties")
      return env.APPWRITE_PROPERTIES_TABLE_ID || "properties";
    return name;
  }

  async function validateSession(token) {
    const decoded = token ? decodeSessionToken(token) : null;
    if (!decoded) return null;
    const { users } = getAdmin();
    try {
      const res = await users.listSessions({ userId: decoded.userId });
      const match = (res.sessions ?? []).find(
        (s) => s.$id === decoded.sessionId,
      );
      if (!match) return null;
      if (match.expire && new Date(match.expire).getTime() <= Date.now())
        return null;
      return { $id: decoded.userId };
    } catch {
      return null;
    }
  }

  async function provisionProfile(userId) {
    const { tablesDB, databaseId } = getAdmin();
    const tid = tableId("profiles");
    const existing = await tablesDB.listRows({
      databaseId,
      tableId: tid,
      queries: [Query.equal("user_id", userId), Query.limit(1)],
      total: true,
    });
    if (existing.total > 0) return;
    await tablesDB.createRow({
      databaseId,
      tableId: tid,
      rowId: userId,
      data: { user_id: userId },
      permissions: [
        Permission.read(Role.user(userId)),
        Permission.update(Role.user(userId)),
        Permission.delete(Role.user(userId)),
      ],
    });
  }

  async function isAdminUserId(userId) {
    const { tablesDB, databaseId } = getAdmin();
    const res = await tablesDB.listRows({
      databaseId,
      tableId: tableId("user_roles"),
      queries: [Query.equal("user_id", userId), Query.equal("role", "admin")],
      total: true,
    });
    return res.total > 0;
  }

  async function resolvePropertyRow(idOrSlug) {
    const { tablesDB, databaseId } = getAdmin();
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const tid = tableId("properties");
    if (uuidRe.test(idOrSlug)) {
      try {
        return await tablesDB.getRow({
          databaseId,
          tableId: tid,
          rowId: idOrSlug,
        });
      } catch {
        return null;
      }
    }
    const res = await tablesDB.listRows({
      databaseId,
      tableId: tid,
      queries: [Query.equal("slug", idOrSlug), Query.limit(1)],
      total: true,
    });
    return res.rows?.[0] ?? null;
  }

  async function requireRequestAuth(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    const user = await validateSession(token);
    if (!user) {
      throw Object.assign(new Error("Unauthenticated"), { status: 401 });
    }
    return user;
  }

  function corsHeaders(req) {
    const origin = String(req.headers.origin ?? "").replace(/\/$/, "");
    if (origin && allowedOrigins.has(origin)) {
      return {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": `Content-Type, ${CSRF_HEADER}`,
        vary: "Origin",
      };
    }
    return {};
  }

  function isAllowedCsrf(req) {
    const origin = String(req.headers.origin ?? "").replace(/\/$/, "");
    return (
      allowedOrigins.has(origin) &&
      req.headers[CSRF_HEADER] === CSRF_HEADER_VALUE
    );
  }

  return async function handler(req, res) {
    const started = Date.now();
    const method = String(req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/$/, "") || "/";
    const cors = corsHeaders(req);

    try {
      if (method === "OPTIONS") {
        if (!cors["access-control-allow-origin"]) {
          return sendJson(
            res,
            403,
            { error: { message: "Origin not allowed" } },
            cors,
          );
        }
        res.writeHead(204, cors);
        return res.end();
      }

      if (method === "GET" && path === "/health") {
        return sendJson(
          res,
          200,
          { status: "ok", service: "home-rental-platform-backend" },
          cors,
        );
      }

      // All /api/* state-changing requests require allowlisted Origin + custom header.
      if (method !== "GET" && path.startsWith("/api/") && !isAllowedCsrf(req)) {
        return sendJson(
          res,
          403,
          { error: { message: "CSRF validation failed" } },
          cors,
        );
      }

      if (method === "GET" && path === "/api/auth/state") {
        const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
        const user = await validateSession(token);
        if (!user)
          return sendJson(res, 200, { user: null, isAdmin: false }, cors);
        return sendJson(
          res,
          200,
          { user, isAdmin: await isAdminUserId(user.$id) },
          cors,
        );
      }

      if (method === "POST" && path === "/api/auth/establish") {
        const body = await readJsonBody(req);
        const { userId, sessionId } = body;
        if (typeof userId !== "string" || typeof sessionId !== "string") {
          return sendJson(
            res,
            400,
            { error: { message: "userId and sessionId are required" } },
            cors,
          );
        }
        const token = encodeSessionToken(userId, sessionId);
        const user = await validateSession(token);
        if (!user || user.$id !== userId) {
          return sendJson(
            res,
            401,
            { error: { message: "Invalid session" } },
            cors,
          );
        }
        await provisionProfile(user.$id);
        return sendJson(
          res,
          200,
          { ok: true },
          {
            ...cors,
            "set-cookie": `${COOKIE_NAME}=${encodeURIComponent(token)}; ${cookieAttributes(isProduction, sameSite)}`,
          },
        );
      }

      if (method === "POST" && path === "/api/auth/clear") {
        return sendJson(
          res,
          200,
          { ok: true },
          {
            ...cors,
            "set-cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Secure=${isProduction ? "true" : "false"}; Max-Age=0`,
          },
        );
      }

      if (method === "POST" && path === "/api/profile/ensure") {
        const user = await requireRequestAuth(req);
        await provisionProfile(user.$id);
        return sendJson(res, 200, { ok: true }, cors);
      }

      if (method === "POST" && path === "/api/favorites/toggle") {
        const user = await requireRequestAuth(req);
        const body = await readJsonBody(req);
        if (typeof body.propertyId !== "string" || !body.propertyId) {
          return sendJson(
            res,
            400,
            { error: { message: "propertyId is required" } },
            cors,
          );
        }
        const property = await resolvePropertyRow(body.propertyId);
        if (!property) {
          return sendJson(
            res,
            404,
            { error: { message: "Property not found" } },
            cors,
          );
        }
        const { tablesDB, databaseId } = getAdmin();
        const existing = await tablesDB.listRows({
          databaseId,
          tableId: tableId("favorites"),
          queries: [
            Query.equal("user_id", user.$id),
            Query.equal("property_id", property.$id),
          ],
          total: true,
        });
        const row = existing.rows?.[0];
        if (row) {
          await tablesDB.deleteRow({
            databaseId,
            tableId: tableId("favorites"),
            rowId: row.$id,
          });
          return sendJson(res, 200, { ok: true, added: false }, cors);
        }
        await tablesDB.createRow({
          databaseId,
          tableId: tableId("favorites"),
          rowId: ID.unique(),
          data: { user_id: user.$id, property_id: property.$id },
          permissions: [
            Permission.read(Role.user(user.$id)),
            Permission.update(Role.user(user.$id)),
            Permission.delete(Role.user(user.$id)),
          ],
        });
        return sendJson(res, 200, { ok: true, added: true }, cors);
      }

      if (method === "POST" && path === "/api/inquiries") {
        const user = await requireRequestAuth(req);
        const body = await readJsonBody(req);
        if (
          typeof body.propertyId !== "string" ||
          typeof body.message !== "string" ||
          !body.propertyId ||
          !body.message
        ) {
          return sendJson(
            res,
            400,
            { error: { message: "propertyId and message are required" } },
            cors,
          );
        }
        const property = await resolvePropertyRow(body.propertyId);
        if (!property) {
          return sendJson(
            res,
            404,
            { error: { message: "Property not found" } },
            cors,
          );
        }
        const { tablesDB, databaseId } = getAdmin();
        const profile = await tablesDB.listRows({
          databaseId,
          tableId: tableId("profiles"),
          queries: [Query.equal("user_id", user.$id), Query.limit(1)],
          total: true,
        });
        if (profile.total === 0) {
          return sendJson(
            res,
            400,
            { error: { message: "Profile not found" } },
            cors,
          );
        }
        await tablesDB.createRow({
          databaseId,
          tableId: tableId("inquiries"),
          rowId: ID.unique(),
          data: {
            property_id: property.$id,
            user_id: user.$id,
            message: body.message,
            contact_phone: body.contactPhone || null,
            status: "new",
          },
          permissions: [
            Permission.read(Role.user(user.$id)),
            Permission.update(Role.user(user.$id)),
            Permission.delete(Role.user(user.$id)),
          ],
        });
        return sendJson(res, 200, { ok: true }, cors);
      }

      return sendJson(res, 404, { error: { message: "Not found" } }, cors);
    } catch (error) {
      const status = Number(error?.status) || 500;
      if (status >= 500) {
        console.error(
          "[backend] error",
          path,
          error instanceof Error ? error.message : String(error),
        );
      }
      return sendJson(
        res,
        status,
        {
          error: {
            message:
              status >= 500
                ? "Internal server error"
                : String(error?.message ?? "Request failed"),
          },
        },
        status === 403 ? {} : cors,
      );
    } finally {
      const duration = Date.now() - started;
      console.log(
        `[backend] ${method} ${path} ${res.statusCode} ${duration}ms`,
      );
    }
  };
}
