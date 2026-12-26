// src/integrations/appwrite/server.ts
//
// Server-side Appwrite TablesDB SDK.
// Uses APPWRITE_API_KEY via process.env — NEVER exposed to the browser.
// The .server.ts suffix prevents Vite from bundling this file into the client.
//
// Import like: import { appwriteAdmin } from "@/integrations/appwrite/server";
// Or: import { getAdminTablesDB, validateReferences, isAdminUser } from "@/integrations/appwrite/server";

import {
  Client,
  TablesDB,
  Permission,
  Role,
  ID,
  Query,
  type Models,
} from "node-appwrite";
import type {
  AppwritePropertyRow,
  AppwriteProfileRow,
  AppwriteUserRoleRow,
  AppwriteFavoriteRow,
  AppwriteInquiryRow,
  AppRole,
} from "./types";
import { TABLE_IDS } from "./types";
import { resolveTableId } from "./table-ids";

export type {
  AppwritePropertyRow,
  AppwriteProfileRow,
  AppwriteUserRoleRow,
  AppwriteFavoriteRow,
  AppwriteInquiryRow,
};

interface AppwriteServerConfig {
  endpoint: string;
  projectId: string;
  apiKey: string;
  databaseId: string;
}

function getServerConfig(): AppwriteServerConfig {
  const endpoint = process.env.APPWRITE_ENDPOINT;
  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;

  const missing: string[] = [];
  if (!endpoint) missing.push("APPWRITE_ENDPOINT");
  if (!projectId) missing.push("APPWRITE_PROJECT_ID");
  if (!apiKey) missing.push("APPWRITE_API_KEY");
  if (!databaseId) missing.push("APPWRITE_DATABASE_ID");

  if (missing.length > 0) {
    throw new Error(
      `Missing Appwrite server environment variable(s): ${missing.join(", ")}. ` +
        "These must be set server-side only (no VITE_ prefix).",
    );
  }

  return { endpoint, projectId, apiKey, databaseId } as AppwriteServerConfig;
}

function createAdminClient() {
  const { endpoint, projectId, apiKey } = getServerConfig();
  return new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);
}

let _adminClient: ReturnType<typeof createAdminClient> | undefined;
let _tablesDB: TablesDB | undefined;

export function getAdminTablesDB(): TablesDB {
  if (!_adminClient) _adminClient = createAdminClient();
  if (!_tablesDB) _tablesDB = new TablesDB(_adminClient);
  return _tablesDB;
}

export function getDatabaseId(): string {
  return getServerConfig().databaseId;
}

export { Permission, Role, ID, Query };

// ---------------------------------------------------------------------------
// Application-level foreign-key validation
//
// Appwrite TablesDB does not enforce referential integrity. Before creating
// or updating a row that references another table, we validate the referenced
// row exists. All write server functions must call this first.
// ---------------------------------------------------------------------------

export async function validateReferences(params: {
  table: string;
  column: string;
  value: string;
}): Promise<boolean> {
  const tablesDB = getAdminTablesDB();
  try {
    await tablesDB.getRow<Models.DefaultRow>({
      databaseId: getDatabaseId(),
      tableId: params.table,
      rowId: params.value,
    });
    return true;
  } catch {
    return false;
  }
}

export async function validateMultipleReferences(params: {
  checks: Array<{ table: string; column: string; value: string }>;
}): Promise<boolean> {
  for (const check of params.checks) {
    const ok = await validateReferences(check);
    if (!ok) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Table-level helpers
// ---------------------------------------------------------------------------

export async function listTables() {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listTables({ databaseId: getDatabaseId() });
}

export async function getTable(tableId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.getTable({ databaseId: getDatabaseId(), tableId });
}

export async function listColumns(tableId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listColumns({ databaseId: getDatabaseId(), tableId });
}

// ---------------------------------------------------------------------------
// Row-level helpers (typed)
// ---------------------------------------------------------------------------

export async function createPropertyRow(params: {
  data: Omit<
    AppwritePropertyRow,
    | "$id"
    | "$sequence"
    | "$tableId"
    | "$databaseId"
    | "$createdAt"
    | "$updatedAt"
    | "$permissions"
  >;
  rowId?: string;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.createRow<AppwritePropertyRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.properties,
    ),
    rowId: params.rowId ?? ID.unique(),
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function updatePropertyRow(params: {
  rowId: string;
  data?: Partial<AppwritePropertyRow>;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.updateRow<AppwritePropertyRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.properties,
    ),
    rowId: params.rowId,
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function getPropertyRow(rowId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.getRow<AppwritePropertyRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.properties,
    ),
    rowId,
  });
}

export async function listPropertyRows(params?: {
  queries?: string[];
  total?: boolean;
  ttl?: number;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listRows<AppwritePropertyRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.properties,
    ),
    queries: params?.queries,
    total: params?.total,
    ttl: params?.ttl,
  });
}

export async function deletePropertyRow(rowId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.deleteRow({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.properties,
    ),
    rowId,
  });
}

export async function createProfileRow(params: {
  data: Omit<
    AppwriteProfileRow,
    | "$id"
    | "$sequence"
    | "$tableId"
    | "$databaseId"
    | "$createdAt"
    | "$updatedAt"
    | "$permissions"
  >;
  rowId?: string;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.createRow<AppwriteProfileRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.profiles,
    ),
    rowId: params.rowId ?? ID.unique(),
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function updateProfileRow(params: {
  rowId: string;
  data?: Partial<AppwriteProfileRow>;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.updateRow<AppwriteProfileRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.profiles,
    ),
    rowId: params.rowId,
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function getProfileRow(rowId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.getRow<AppwriteProfileRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.profiles,
    ),
    rowId,
  });
}

export async function createUserRoleRow(params: {
  data: Omit<
    AppwriteUserRoleRow,
    | "$id"
    | "$sequence"
    | "$tableId"
    | "$databaseId"
    | "$createdAt"
    | "$updatedAt"
    | "$permissions"
  >;
  rowId?: string;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.createRow<AppwriteUserRoleRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.user_roles,
    ),
    rowId: params.rowId ?? ID.unique(),
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function listUserRoleRows(params?: {
  queries?: string[];
  total?: boolean;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listRows<AppwriteUserRoleRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.user_roles,
    ),
    queries: params?.queries,
    total: params?.total,
  });
}

export async function createFavoriteRow(params: {
  data: Omit<
    AppwriteFavoriteRow,
    | "$id"
    | "$sequence"
    | "$tableId"
    | "$databaseId"
    | "$createdAt"
    | "$updatedAt"
    | "$permissions"
  >;
  rowId?: string;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.createRow<AppwriteFavoriteRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.favorites,
    ),
    rowId: params.rowId ?? ID.unique(),
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function deleteFavoriteRow(rowId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.deleteRow({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.favorites,
    ),
    rowId,
  });
}

export async function listFavoriteRows(params?: {
  queries?: string[];
  total?: boolean;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listRows<AppwriteFavoriteRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.favorites,
    ),
    queries: params?.queries,
    total: params?.total,
  });
}

export async function createInquiryRow(params: {
  data: Omit<
    AppwriteInquiryRow,
    | "$id"
    | "$sequence"
    | "$tableId"
    | "$databaseId"
    | "$createdAt"
    | "$updatedAt"
    | "$permissions"
  >;
  rowId?: string;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.createRow<AppwriteInquiryRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.inquiries,
    ),
    rowId: params.rowId ?? ID.unique(),
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function updateInquiryRow(params: {
  rowId: string;
  data?: Partial<AppwriteInquiryRow>;
  permissions?: string[] | null;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.updateRow<AppwriteInquiryRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.inquiries,
    ),
    rowId: params.rowId,
    data: params.data,
    permissions: params.permissions ?? null,
  });
}

export async function getInquiryRow(rowId: string) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.getRow<AppwriteInquiryRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.inquiries,
    ),
    rowId,
  });
}

export async function listInquiryRows(params?: {
  queries?: string[];
  total?: boolean;
}) {
  const tablesDB = getAdminTablesDB();
  return tablesDB.listRows<AppwriteInquiryRow>({
    databaseId: getDatabaseId(),
    tableId: await resolveTableId(
      getAdminTablesDB(),
      getDatabaseId(),
      TABLE_IDS.inquiries,
    ),
    queries: params?.queries,
    total: params?.total,
  });
}

// ---------------------------------------------------------------------------
// Admin singleton (matches Supabase Proxy pattern)
// ---------------------------------------------------------------------------

let _appwriteAdmin:
  | {
      tablesDB: TablesDB;
      databaseId: string;
    }
  | undefined;

export const appwriteAdmin = new Proxy(
  {} as { tablesDB: TablesDB; databaseId: string },
  {
    get(_, prop) {
      if (!_appwriteAdmin) {
        _appwriteAdmin = {
          tablesDB: getAdminTablesDB(),
          databaseId: getDatabaseId(),
        };
      }
      return Reflect.get(_appwriteAdmin, prop);
    },
  },
);
