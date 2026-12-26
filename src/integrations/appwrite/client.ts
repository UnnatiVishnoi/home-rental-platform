// src/integrations/appwrite/client.ts
//
// Client-side Appwrite TablesDB SDK.
// Uses VITE_* environment variables only — NO API key.
// The API key is never bundled to the browser.
//
// Import like: import { appwrite } from "@/integrations/appwrite/client";
// Or: import { getTablesDB, Permission, Role, ID, Query } from "@/integrations/appwrite/client";

import { Client, TablesDB, Permission, Role, ID, Query } from "node-appwrite";

const APPWRITE_ENDPOINT =
  import.meta.env.VITE_APPWRITE_ENDPOINT ??
  (typeof process !== "undefined" ? process.env.APPWRITE_ENDPOINT : undefined);

const APPWRITE_PROJECT_ID =
  import.meta.env.VITE_APPWRITE_PROJECT_ID ??
  (typeof process !== "undefined"
    ? process.env.APPWRITE_PROJECT_ID
    : undefined);

const APPWRITE_DATABASE_ID =
  import.meta.env.VITE_APPWRITE_DATABASE_ID ??
  (typeof process !== "undefined"
    ? process.env.APPWRITE_DATABASE_ID
    : undefined);

function createAppwriteClient() {
  const missing: string[] = [];
  if (!APPWRITE_ENDPOINT) missing.push("VITE_APPWRITE_ENDPOINT");
  if (!APPWRITE_PROJECT_ID) missing.push("VITE_APPWRITE_PROJECT_ID");

  if (missing.length > 0) {
    const message = `Missing Appwrite environment variable(s): ${missing.join(", ")}.`;
    console.error(`[Appwrite] ${message}`);
    throw new Error(message);
  }

  return new Client()
    .setEndpoint(APPWRITE_ENDPOINT!)
    .setProject(APPWRITE_PROJECT_ID!);
}

let _client: ReturnType<typeof createAppwriteClient> | undefined;
let _tablesDB: TablesDB | undefined;

export function getTablesDB(): TablesDB {
  if (!_client) _client = createAppwriteClient();
  if (!_tablesDB) _tablesDB = new TablesDB(_client);
  return _tablesDB;
}

export { Permission, Role, ID, Query };

export function getDatabaseId(): string | undefined {
  return APPWRITE_DATABASE_ID;
}

// Lazy singleton for convenience (matches Supabase client Proxy pattern)
let _appwrite:
  | { tablesDB: TablesDB; databaseId: string | undefined }
  | undefined;

export const appwrite = new Proxy(
  {} as { tablesDB: TablesDB; databaseId: string | undefined },
  {
    get(_, prop) {
      if (!_appwrite) {
        _appwrite = {
          tablesDB: getTablesDB(),
          databaseId: APPWRITE_DATABASE_ID,
        };
      }
      return Reflect.get(_appwrite, prop);
    },
  },
);
