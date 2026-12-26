// src/integrations/appwrite/browser.ts
// Browser-only Appwrite Web SDK client (public VITE_* values; no API key).

import {
  Client,
  Account,
  TablesDB,
  ID,
  Query,
  Permission,
  Role,
  OAuthProvider,
} from "appwrite";

function config() {
  const serverEnv = typeof process !== "undefined" ? process.env : undefined;
  return {
    endpoint:
      import.meta.env.VITE_APPWRITE_ENDPOINT ?? serverEnv?.APPWRITE_ENDPOINT,
    projectId:
      import.meta.env.VITE_APPWRITE_PROJECT_ID ??
      serverEnv?.APPWRITE_PROJECT_ID,
    databaseId:
      import.meta.env.VITE_APPWRITE_DATABASE_ID ??
      serverEnv?.APPWRITE_DATABASE_ID,
  };
}

export function isAppwriteBrowserConfigured(): boolean {
  const { endpoint, projectId, databaseId } = config();
  return Boolean(endpoint && projectId && databaseId);
}

let _client: Client | undefined;
let _account: Account | undefined;
let _tablesDB: TablesDB | undefined;

export function getBrowserClient(): Client {
  const { endpoint, projectId } = config();
  if (!endpoint || !projectId) {
    throw new Error(
      "Missing Appwrite browser configuration (VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID).",
    );
  }
  if (!_client)
    _client = new Client().setEndpoint(endpoint).setProject(projectId);
  return _client;
}

export function getBrowserAccount(): Account {
  if (!_account) _account = new Account(getBrowserClient());
  return _account;
}

export function getBrowserTablesDB(): TablesDB {
  if (!_tablesDB) _tablesDB = new TablesDB(getBrowserClient());
  return _tablesDB;
}

/** Table IDs for manually created tables (generated IDs cannot be listed from the browser SDK). */
export function getBrowserTableId(name: "profiles" | "properties"): string {
  const serverEnv = typeof process !== "undefined" ? process.env : undefined;
  if (name === "properties") {
    return (
      import.meta.env.VITE_APPWRITE_PROPERTIES_TABLE_ID ||
      serverEnv?.APPWRITE_PROPERTIES_TABLE_ID ||
      name
    );
  }
  return (
    import.meta.env.VITE_APPWRITE_PROFILES_TABLE_ID ||
    serverEnv?.APPWRITE_PROFILES_TABLE_ID ||
    name
  );
}

export function getBrowserDatabaseId(): string {
  const { databaseId } = config();
  if (!databaseId) {
    throw new Error("Missing VITE_APPWRITE_DATABASE_ID.");
  }
  return databaseId;
}

export { ID, Query, Permission, Role, OAuthProvider };
