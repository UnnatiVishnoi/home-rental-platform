/**
 * scripts/migrate-supabase-to-appwrite.ts
 *
 * Supabase → Appwrite TablesDB migration script — staged, non-destructive schema migration.
 *
 * Stages:
 *   --stage=inspect   (default; --inspect alias)  Read-only Stage 0: schema + row counts
 *                     (row counts require rows.read / documents.read scope).
 *   --stage=safe-add  Additive schema only: missing columns on populated tables are
 *                     created as OPTIONAL with no default; unique indexes, required
 *                     constraints, and permission/rowSecurity changes are deferred.
 *                     New (empty) tables are created with their columns and indexes,
 *                     but with no permissions and rowSecurity disabled.
 *   --stage=backfill  Plan-only report for the separate data backfill step;
 *                     this script never reads or writes row data in this stage.
 *   --stage=finalize  Only after backfill validation (--backfill-verified):
 *                     enforce required columns, create deferred indexes, and apply
 *                     row-level permissions.
 *
 * All stages default to DRY-RUN; --execute is required to issue any write.
 * A pre-flight guard blocks required columns and unique indexes on populated
 * tables before backfill. Existing columns and rows are never deleted, renamed,
 * or altered; type mismatches are report-only.
 *
 * Uses the official node-appwrite TablesDB API only (not legacy DocumentsDB).
 *
 * Usage:
 *   bun scripts/migrate-supabase-to-appwrite.ts --inspect
 *   bun scripts/migrate-supabase-to-appwrite.ts --stage=safe-add           # dry-run
 *   bun scripts/migrate-supabase-to-appwrite.ts --stage=safe-add --execute
 *   bun scripts/migrate-supabase-to-appwrite.ts --stage=backfill
 *   bun scripts/migrate-supabase-to-appwrite.ts --stage=finalize --backfill-verified --execute
 */

import {
  Client,
  TablesDB,
  Permission,
  Role,
  ID,
  Query,
  TablesDBIndexType,
} from "node-appwrite";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// Load project-root .env (safely, without exposing secrets)
// ---------------------------------------------------------------------------

function loadDotenv(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  try {
    const content = fs.readFileSync(envPath, "utf-8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex === -1) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim();
      // Only set if not already present in environment (env takes precedence)
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // .env not present or unreadable — proceed with existing environment
  }
}

// Load .env before any config reads
loadDotenv();

// ---------------------------------------------------------------------------
// Intended schema (derived from Supabase migrations + approved plan)
// ---------------------------------------------------------------------------

export type ColumnType =
  | "string"
  | "varchar"
  | "text"
  | "integer"
  | "float"
  | "boolean"
  | "datetime"
  | "enum";

export type MatchStatus = "match" | "missing" | "mismatch" | "extra";

interface IntendedColumn {
  key: string;
  type: ColumnType;
  size?: number;
  required: boolean;
  array?: boolean;
  default?: unknown;
  elements?: string[];
  notes?: string;
}

export type IntendedColumnExport = IntendedColumn;

interface IntendedIndex {
  key: string;
  type: "key" | "unique" | "fulltext" | "spatial" | "trigram";
  attributes: string[];
}

export type IntendedIndexExport = IntendedIndex;

interface IntendedTable {
  name: string;
  rowSecurity: boolean;
  tablePermissions: string[];
  columns: IntendedColumn[];
  indexes: IntendedIndex[];
  notes?: string;
}

export type IntendedTableExport = IntendedTable;

const ROLE_ANY = Role.any();
const ROLE_AUTHENTICATED = Role.users();

function perm(
  role: string,
  action: "read" | "write" | "create" | "update" | "delete",
): string {
  switch (action) {
    case "read":
      return Permission.read(role);
    case "write":
      return Permission.write(role);
    case "create":
      return Permission.create(role);
    case "update":
      return Permission.update(role);
    case "delete":
      return Permission.delete(role);
  }
  return Permission.read(role);
}

export const INTENDED_SCHEMA: Record<string, IntendedTable> = {
  profiles: {
    name: "profiles",
    rowSecurity: true,
    tablePermissions: [],
    columns: [
      {
        key: "user_id",
        type: "varchar",
        size: 255,
        required: true,
        notes: "References Appwrite user $id",
      },
      { key: "full_name", type: "text", required: false },
      { key: "avatar_url", type: "text", required: false },
      { key: "phone", type: "varchar", size: 50, required: false },
      { key: "bio", type: "text", required: false },
      {
        key: "supabase_created_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase created_at",
      },
      {
        key: "supabase_updated_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase updated_at",
      },
    ],
    indexes: [],
    notes: "1:1 with Appwrite Auth users; ownership via row-level permissions",
  },
  properties: {
    name: "properties",
    rowSecurity: true,
    tablePermissions: [],
    columns: [
      {
        key: "slug",
        type: "varchar",
        size: 255,
        required: true,
        notes: "Public URL identifier",
      },
      { key: "title", type: "text", required: true },
      { key: "address", type: "text", required: false },
      { key: "city", type: "varchar", size: 100, required: true },
      {
        key: "price_decimal",
        type: "float",
        required: false,
        notes: "Decimal crores; legacy integer 'price' preserved if present",
      },
      { key: "bedrooms", type: "integer", required: false },
      { key: "bathrooms", type: "integer", required: false },
      { key: "area_sqft", type: "integer", required: false },
      {
        key: "type",
        type: "varchar",
        size: 50,
        required: true,
        notes: "Villa/Apartment/Penthouse/Townhouse/Heritage",
      },
      { key: "cover_image_url", type: "text", required: false },
      {
        key: "images",
        type: "text",
        required: false,
        array: true,
        notes: "String array",
      },
      {
        key: "amenities",
        type: "text",
        required: false,
        array: true,
        notes: "String array",
      },
      { key: "is_featured", type: "boolean", required: false, default: false },
      {
        key: "status",
        type: "varchar",
        size: 50,
        required: true,
        default: "draft",
        notes: "draft/published/sold/rented/archived",
      },
      {
        key: "agent_id",
        type: "varchar",
        size: 255,
        required: true,
        notes: "References profiles.user_id / Appwrite user $id",
      },
      {
        key: "supabase_created_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase created_at",
      },
      {
        key: "supabase_updated_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase updated_at",
      },
    ],
    indexes: [
      { key: "idx_properties_city", type: "key", attributes: ["city"] },
      { key: "idx_properties_type", type: "key", attributes: ["type"] },
      {
        key: "idx_properties_status",
        type: "key",
        attributes: ["status"],
      },
      { key: "idx_properties_agent", type: "key", attributes: ["agent_id"] },
      { key: "idx_properties_slug", type: "unique", attributes: ["slug"] },
    ],
    notes: "Core listing table; slug is the public identifier",
  },
  user_roles: {
    name: "user_roles",
    rowSecurity: true,
    tablePermissions: [],
    columns: [
      {
        key: "user_id",
        type: "varchar",
        size: 255,
        required: true,
        notes: "References Appwrite user $id",
      },
      {
        key: "role",
        type: "varchar",
        size: 20,
        required: true,
        notes: "admin/agent/user",
      },
    ],
    indexes: [
      {
        key: "idx_user_roles_user_role",
        type: "key",
        attributes: ["user_id", "role"],
      },
    ],
    notes: "RBAC table; server-side only writes prevent self-escalation",
  },
  favorites: {
    name: "favorites",
    rowSecurity: true,
    tablePermissions: [perm(ROLE_AUTHENTICATED, "create")],
    columns: [
      { key: "user_id", type: "varchar", size: 255, required: true },
      { key: "property_id", type: "varchar", size: 255, required: true },
      {
        key: "supabase_created_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase created_at",
      },
    ],
    indexes: [
      {
        key: "idx_favorites_user_property",
        type: "key",
        attributes: ["user_id", "property_id"],
      },
    ],
    notes: "User favorites; unique(user_id, property_id) enforced at app layer",
  },
  inquiries: {
    name: "inquiries",
    rowSecurity: true,
    tablePermissions: [perm(ROLE_AUTHENTICATED, "create")],
    columns: [
      { key: "property_id", type: "varchar", size: 255, required: true },
      { key: "user_id", type: "varchar", size: 255, required: true },
      { key: "message", type: "text", required: true },
      { key: "contact_phone", type: "varchar", size: 50, required: false },
      {
        key: "status",
        type: "varchar",
        size: 20,
        required: false,
        default: "new",
      },
      {
        key: "supabase_created_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase created_at",
      },
      {
        key: "supabase_updated_at",
        type: "datetime",
        required: false,
        notes: "Preserved original Supabase updated_at",
      },
    ],
    indexes: [
      {
        key: "idx_inquiries_property",
        type: "key",
        attributes: ["property_id"],
      },
      {
        key: "idx_inquiries_user",
        type: "key",
        attributes: ["user_id"],
      },
    ],
    notes: "Viewing request / inquiry table",
  },
};

// ---------------------------------------------------------------------------
// Staged migration: safe-add → backfill → finalize
// ---------------------------------------------------------------------------

export type MigrationStage = "inspect" | "safe-add" | "backfill" | "finalize";

/** Tables confirmed to contain existing records (must never receive required columns pre-backfill). */
export const POPULATED_TABLES = ["profiles", "properties"] as const;

/** Columns on populated tables that become required only after backfill validation. */
export const FINAL_REQUIRED_COLUMNS: Record<string, string[]> = {
  profiles: ["user_id"],
  properties: ["slug", "city", "title", "type", "status", "agent_id"],
};

export type RowCounts = Record<string, number | null>;

function cloneSchema(
  schema: Record<string, IntendedTable>,
): Record<string, IntendedTable> {
  return Object.fromEntries(
    Object.entries(schema).map(([key, table]) => [
      key,
      {
        ...table,
        tablePermissions: [...table.tablePermissions],
        columns: table.columns.map((c) => ({ ...c })),
        indexes: table.indexes.map((i) => ({
          ...i,
          attributes: [...i.attributes],
        })),
      },
    ]),
  );
}

/**
 * Effective schema for a stage.
 * - safe-add: every new column on a populated table is optional with no default,
 *   no indexes on populated tables, and no permission/rowSecurity configuration
 *   on newly created tables.
 * - backfill/finalize: the final intended schema.
 */
export function getStageSchema(
  stage: MigrationStage,
): Record<string, IntendedTable> {
  const schema = cloneSchema(INTENDED_SCHEMA);
  if (stage !== "safe-add") return schema;

  for (const tableName of POPULATED_TABLES) {
    const table = schema[tableName];
    if (!table) continue;
    table.columns = table.columns.map((c) => ({
      ...c,
      required: false,
      default: undefined,
    }));
    // Defer all indexes (especially unique slug) until after backfill.
    table.indexes = [];
  }

  // New empty tables get their columns/indexes, but permissions/rowSecurity
  // are applied only in finalize (no permission changes in safe-add).
  for (const tableName of Object.keys(schema)) {
    if (
      !POPULATED_TABLES.includes(tableName as (typeof POPULATED_TABLES)[number])
    ) {
      schema[tableName].rowSecurity = false;
      schema[tableName].tablePermissions = [];
    }
  }
  return schema;
}

export interface PreflightInput {
  stage: MigrationStage;
  schema: Record<string, IntendedTable>;
  liveTables: Record<string, LiveTable>;
  rowCounts: RowCounts;
  backfillVerified?: boolean;
}

export interface PreflightResult {
  safe: boolean;
  violations: string[];
}

/**
 * Blocks required columns or unique indexes on populated tables before backfill,
 * and blocks finalize unless row counts are readable and backfill is validated.
 */
export function preflightGuard(input: PreflightInput): PreflightResult {
  const { stage, schema, liveTables, rowCounts, backfillVerified } = input;
  const violations: string[] = [];
  if (stage === "inspect" || stage === "backfill") {
    return { safe: true, violations };
  }

  for (const tableName of POPULATED_TABLES) {
    const intended = schema[tableName];
    if (!intended) continue;
    const live = Object.values(liveTables).find(
      (t) => t.name === intended.name,
    );
    const count = rowCounts[tableName];
    const populated = live !== undefined && (count === null || count > 0);

    if (!populated) {
      if (count === null && live !== undefined) {
        violations.push(
          `${tableName}: row count unavailable (requires rows.read or documents.read scope); treating table as populated`,
        );
        continue;
      }
      continue;
    }

    if (stage === "safe-add") {
      const liveCols = new Set(live.columns.map((c) => c.key));
      for (const col of intended.columns) {
        if (liveCols.has(col.key)) continue;
        if (col.required) {
          violations.push(
            `${tableName}.${col.key}: required column cannot be added to a populated table before backfill`,
          );
        }
      }
      for (const idx of intended.indexes) {
        if (idx.type === "unique") {
          violations.push(
            `${tableName}: unique index ${idx.key} cannot be created before backfill`,
          );
        }
      }
    }

    if (stage === "finalize") {
      if (count === null) {
        violations.push(
          `${tableName}: cannot finalize without readable row count (add rows.read or documents.read scope)`,
        );
      }
      if (!backfillVerified) {
        violations.push(
          `${tableName}: finalize requires --backfill-verified after backfill validation`,
        );
      }
    }
  }

  return { safe: violations.length === 0, violations };
}

/** Read-only row counts using limit(1), total=true; null when scope is missing. */
export async function fetchRowCounts(
  tablesDB: TablesDB,
  databaseId: string,
  liveTables: Record<string, LiveTable>,
): Promise<RowCounts> {
  const counts: RowCounts = {};
  for (const table of Object.values(liveTables)) {
    try {
      const result = await tablesDB.listRows({
        databaseId,
        tableId: table.$id,
        queries: [Query.limit(1)],
        total: true,
      });
      counts[table.name] = result.total;
    } catch (error) {
      const code = (error as { code?: number })?.code;
      const message = error instanceof Error ? error.message : String(error);
      if (code === 401 || message.includes("general_unauthorized_scope")) {
        counts[table.name] = null;
      } else {
        throw error;
      }
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

interface AppwriteConfig {
  endpoint: string | undefined;
  projectId: string | undefined;
  databaseId: string | undefined;
  apiKey: string | undefined;
}

function loadConfig(): AppwriteConfig {
  return {
    endpoint: process.env.APPWRITE_ENDPOINT,
    projectId: process.env.APPWRITE_PROJECT_ID,
    databaseId: process.env.APPWRITE_DATABASE_ID,
    apiKey: process.env.APPWRITE_API_KEY,
  };
}

function validateConfig(config: AppwriteConfig): string[] {
  const missing: string[] = [];
  if (!config.endpoint) missing.push("APPWRITE_ENDPOINT");
  if (!config.projectId) missing.push("APPWRITE_PROJECT_ID");
  if (!config.databaseId) missing.push("APPWRITE_DATABASE_ID");
  if (!config.apiKey) missing.push("APPWRITE_API_KEY");
  return missing;
}

// ---------------------------------------------------------------------------
// Live schema inspection (read-only TablesDB)
// ---------------------------------------------------------------------------

interface LiveColumn {
  key: string;
  type: string;
  required: boolean;
  array: boolean;
  size?: number;
}

export type LiveColumnExport = LiveColumn;

interface LiveIndex {
  key: string;
  type: string;
  attributes: string[];
}

export type LiveIndexExport = LiveIndex;

export interface LiveTable {
  $id: string;
  name: string;
  enabled: boolean;
  rowSecurity: boolean;
  permissions: string[];
  columns: LiveColumn[];
  indexes: LiveIndex[];
}

export type LiveTableExport = LiveTable;

async function fetchLiveSchema(
  tablesDB: TablesDB,
  databaseId: string,
): Promise<Record<string, LiveTable>> {
  const live: Record<string, LiveTable> = {};
  const response = await tablesDB.listTables({ databaseId });
  for (const table of response.tables) {
    live[table.$id] = {
      $id: table.$id,
      name: table.name,
      enabled: table.enabled,
      rowSecurity: table.rowSecurity,
      permissions: table.$permissions,
      columns: table.columns.map((c: Record<string, unknown>) => ({
        key: c.key as string,
        type: c.type as string,
        required: Boolean(c.required),
        array: Boolean(c.array),
        size: (c.size as number) ?? undefined,
      })),
      indexes: table.indexes.map((i: Record<string, unknown>) => ({
        key: i.key as string,
        type: i.type as string,
        attributes: (i.attributes as string[]) ?? [],
      })),
    };
  }
  return live;
}

// ---------------------------------------------------------------------------
// Comparison (dry-run analysis)
// ---------------------------------------------------------------------------

interface ColumnDiff {
  key: string;
  status: MatchStatus;
  intended: IntendedColumn | null;
  live: LiveColumn | null;
  typeMismatch?: boolean;
}

export type ColumnDiffExport = ColumnDiff;

interface IndexDiff {
  key: string;
  status: MatchStatus;
  intended: IntendedIndex | null;
  live: LiveIndex | null;
}

export type IndexDiffExport = IndexDiff;

interface TableReport {
  name: string;
  liveId: string | null;
  tableExists: boolean;
  columnDiffs: ColumnDiff[];
  indexDiffs: IndexDiff[];
  driftNotes: string[];
}

export type TableReportExport = TableReport;

export function compareColumn(
  intended: IntendedColumn,
  liveCols: LiveColumn[],
): ColumnDiff {
  const live = liveCols.find((c) => c.key === intended.key);
  if (!live) {
    return {
      key: intended.key,
      status: "missing",
      intended,
      live: null,
    };
  }

  let status: MatchStatus = "match";
  const typeMismatch = live.type !== intended.type;

  if (typeMismatch) {
    status = "mismatch";
  }

  return {
    key: intended.key,
    status,
    intended,
    live,
    ...(typeMismatch ? { typeMismatch: true } : {}),
  };
}

export function compareTable(
  intended: IntendedTable,
  liveTables: Record<string, LiveTable>,
): TableReport {
  const live = Object.values(liveTables).find((t) => t.name === intended.name);
  const tableExists = !!live;

  if (!live) {
    return {
      name: intended.name,
      liveId: null,
      tableExists: false,
      columnDiffs: intended.columns.map((c) => ({
        key: c.key,
        status: "missing" as MatchStatus,
        intended: c,
        live: null,
      })),
      indexDiffs: intended.indexes.map((i) => ({
        key: i.key,
        status: "missing" as MatchStatus,
        intended: i,
        live: null,
      })),
      driftNotes: [
        `Table "${intended.name}" does not exist — would be created`,
      ],
    };
  }

  const columnDiffs = intended.columns.map((c) =>
    compareColumn(c, live.columns),
  );

  const intendedKeys = new Set(intended.columns.map((c) => c.key));
  for (const extra of live.columns.filter((c) => !intendedKeys.has(c.key))) {
    columnDiffs.push({
      key: extra.key,
      status: "extra" as MatchStatus,
      intended: null,
      live: extra,
    });
  }

  const indexDiffs: IndexDiff[] = intended.indexes.map((i) => {
    const liveIdx = live.indexes.find((li) => li.key === i.key);
    if (!liveIdx) {
      return {
        key: i.key,
        status: "missing" as MatchStatus,
        intended: i,
        live: null,
      };
    }
    const attrsMatch =
      liveIdx.attributes.length === i.attributes.length &&
      liveIdx.attributes.every((a, idx) => a === i.attributes[idx]);
    if (attrsMatch) {
      return {
        key: i.key,
        status: "match" as MatchStatus,
        intended: i,
        live: null,
      };
    }
    return {
      key: i.key,
      status: "mismatch" as MatchStatus,
      intended: i,
      live: liveIdx,
    };
  });

  const driftNotes: string[] = [];
  if (!live.rowSecurity) {
    driftNotes.push("Row-level security is disabled — should be enabled");
  }
  if (live.permissions.length === 0) {
    driftNotes.push("No table-level permissions configured");
  }

  return {
    name: intended.name,
    liveId: live.$id,
    tableExists: true,
    columnDiffs,
    indexDiffs,
    driftNotes,
  };
}

// ---------------------------------------------------------------------------
// Schema creation (execute mode only)
// ---------------------------------------------------------------------------

export function columnTypeToSDKMethod(type: ColumnType): string {
  switch (type) {
    case "float":
      return "createFloatColumn";
    case "integer":
      return "createIntegerColumn";
    case "boolean":
      return "createBooleanColumn";
    case "datetime":
      return "createDatetimeColumn";
    case "enum":
      return "createEnumColumn";
    case "varchar":
      return "createVarcharColumn";
    case "string":
      return "createTextColumn";
    case "text":
      return "createTextColumn";
  }
  return "createTextColumn";
}

export interface StageExecutionResult {
  created: string[];
  skipped: string[];
  drifts: string[];
  finalized: string[];
}

/**
 * Appwrite TablesDB `createTable` expects each column definition to include
 * `type` (required), `default` (not `xdefault` from the dedicated create*Column
 * endpoints), and `double` for floating-point columns (`createFloatColumn` is
 * the dedicated endpoint equivalent). See `SchemaDefinitions` / `check_attribute`.
 */
const CREATE_TABLE_COLUMN_TYPES: Record<ColumnType, string> = {
  string: "string",
  varchar: "varchar",
  text: "text",
  integer: "integer",
  float: "double",
  boolean: "boolean",
  datetime: "datetime",
  enum: "enum",
};

export function buildCreateTableColumnDefinition(
  col: IntendedColumn,
): Record<string, unknown> {
  const definition: Record<string, unknown> = {
    key: col.key,
    type: CREATE_TABLE_COLUMN_TYPES[col.type],
    required: col.required,
  };
  if (col.type === "varchar" || col.type === "string") {
    definition["size"] = col.size ?? 255;
  }
  if (col.default !== undefined) {
    definition["default"] = col.default;
  }
  if (col.type === "enum") {
    definition["elements"] = col.elements ?? ["admin", "agent", "user"];
  }
  if (col.array) {
    definition["array"] = true;
  }
  return definition;
}

/** Safe-add stage: only additive table/column/index creation; no permission or constraint changes. */
export async function applySafeAddStage(
  tablesDB: TablesDB,
  databaseId: string,
  liveTables: Record<string, LiveTable>,
): Promise<StageExecutionResult> {
  const created: string[] = [];
  const skipped: string[] = [];
  const drifts: string[] = [];

  for (const [tableName, intended] of Object.entries(
    getStageSchema("safe-add"),
  )) {
    const live = Object.values(liveTables).find(
      (t) => t.name === intended.name,
    );

    if (!live) {
      const columns = intended.columns.map(buildCreateTableColumnDefinition);

      const indexes = intended.indexes.map((i) => ({
        key: i.key,
        type: i.type,
        attributes: i.attributes,
      }));

      await tablesDB.createTable({
        databaseId,
        tableId: tableName,
        name: intended.name,
        permissions: intended.tablePermissions,
        rowSecurity: intended.rowSecurity,
        enabled: true,
        columns,
        indexes,
      });
      created.push(tableName);
      continue;
    }

    const liveColKeys = new Set(live.columns.map((c) => c.key));
    for (const col of intended.columns) {
      if (liveColKeys.has(col.key)) {
        const liveCol = live.columns.find((c) => c.key === col.key)!;
        if (liveCol.type !== col.type) {
          drifts.push(
            `${tableName}.${col.key}: intended ${col.type}, live ${liveCol.type} (preserved, not overwritten)`,
          );
        }
        skipped.push(`${tableName}.${col.key} (exists)`);
      } else {
        const method = columnTypeToSDKMethod(col.type);
        const params: Record<string, unknown> = {
          databaseId,
          tableId: live.$id,
          key: col.key,
          required: col.required,
        };
        if (col.type === "varchar" || col.type === "string") {
          params["size"] = col.size ?? 255;
        }
        if (col.type === "float" || col.type === "integer") {
          if (col.default !== undefined) {
            params["xdefault"] = col.default;
          }
        }
        if (col.type === "boolean") {
          if (col.default !== undefined) {
            params["xdefault"] = col.default;
          }
        }
        if (col.type === "datetime") {
          if (col.default !== undefined) {
            params["xdefault"] = col.default as string;
          }
        }
        if (col.type === "enum") {
          params["elements"] = col.elements ?? ["admin", "agent", "user"];
        }
        if (col.array) {
          params["array"] = true;
        }

        // @ts-expect-error — dynamic method call on TablesDB
        await (tablesDB as Record<string, unknown>)[method](params);
        created.push(`${tableName}.${col.key}`);
      }
    }
  }

  return { created, skipped, drifts, finalized: [] };
}

/**
 * Finalize stage (requires --backfill-verified):
 * - Enforce required constraints on deferred columns
 * - Create deferred indexes (including unique slug)
 * - Apply rowSecurity and table-level permissions
 * Existing columns with type drift are never altered.
 */
export async function applyFinalizeStage(
  tablesDB: TablesDB,
  databaseId: string,
  liveTables: Record<string, LiveTable>,
): Promise<StageExecutionResult> {
  const created: string[] = [];
  const skipped: string[] = [];
  const drifts: string[] = [];
  const finalized: string[] = [];

  for (const [tableName, intended] of Object.entries(INTENDED_SCHEMA)) {
    const live = Object.values(liveTables).find(
      (t) => t.name === intended.name,
    );
    if (!live) {
      skipped.push(`${tableName} (does not exist — run safe-add first)`);
      continue;
    }
    const liveColMap = new Map(live.columns.map((c) => [c.key, c]));
    const deferred = FINAL_REQUIRED_COLUMNS[tableName] ?? [];

    for (const col of intended.columns) {
      const liveCol = liveColMap.get(col.key);
      if (!liveCol) continue;
      if (!deferred.includes(col.key) && !col.required) continue;
      if (liveCol.type !== col.type) {
        drifts.push(
          `${tableName}.${col.key}: type drift (${liveCol.type} vs ${col.type}) — left unchanged`,
        );
        continue;
      }
      if (liveCol.required !== col.required) {
        const method = columnTypeToSDKMethod(col.type).replace(
          "create",
          "update",
        );
        const params: Record<string, unknown> = {
          databaseId,
          tableId: live.$id,
          key: col.key,
          required: col.required,
          // node-appwrite requires xdefault on all update*Column methods (null = no default).
          xdefault: col.default ?? null,
        };
        if (col.type === "varchar" || col.type === "string") {
          params["size"] = col.size ?? 255;
        }
        // @ts-expect-error — dynamic method call on TablesDB
        await (tablesDB as Record<string, unknown>)[method](params);
        finalized.push(`${tableName}.${col.key} required=${col.required}`);
      } else {
        skipped.push(`${tableName}.${col.key} (required already set)`);
      }
    }

    const liveIndexKeys = new Set(live.indexes.map((i) => i.key));
    for (const idx of intended.indexes) {
      if (liveIndexKeys.has(idx.key)) {
        skipped.push(`${tableName}:${idx.key} (index exists)`);
        continue;
      }
      await tablesDB.createIndex({
        databaseId,
        tableId: live.$id,
        key: idx.key,
        type: idx.type as unknown as TablesDBIndexType,
        columns: idx.attributes,
      });
      created.push(`${tableName}:${idx.key} (${idx.type})`);
    }

    const permsChanged =
      live.rowSecurity !== intended.rowSecurity ||
      JSON.stringify([...live.permissions].sort()) !==
        JSON.stringify([...intended.tablePermissions].sort());
    if (permsChanged) {
      await tablesDB.updateTable({
        databaseId,
        tableId: live.$id,
        rowSecurity: intended.rowSecurity,
        permissions: intended.tablePermissions,
      });
      finalized.push(`${tableName}: permissions/rowSecurity updated`);
    } else {
      skipped.push(`${tableName}: permissions/rowSecurity unchanged`);
    }
  }

  return { created, skipped, drifts, finalized };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function statusSymbol(status: MatchStatus): string {
  switch (status) {
    case "match":
      return "✅";
    case "missing":
      return "❌";
    case "mismatch":
      return "⚠️";
    case "extra":
      return "ℹ️";
  }
  return "?";
}

function generateReport(
  config: AppwriteConfig,
  liveTables: Record<string, LiveTable> | null,
  execute: boolean,
  stage: MigrationStage = "safe-add",
  rowCounts: RowCounts = {},
): void {
  console.log("\n============================================================");
  console.log("  Supabase → Appwrite TablesDB Migration Report");
  console.log(
    `  Stage: ${stage} | Mode: ${execute ? "EXECUTE (writes enabled)" : "DRY-RUN (read-only, no writes)"}`,
  );
  console.log("============================================================\n");

  console.log("Target database:");
  console.log(`  Endpoint: ${config.endpoint ?? "<not set>"}`);
  console.log(`  Project:  ${config.projectId ?? "<not set>"}`);
  console.log(`  Database: ${config.databaseId ?? "<not set>"}\n`);

  const stageSchema =
    stage === "safe-add" ? getStageSchema(stage) : INTENDED_SCHEMA;
  if (liveTables && Object.keys(rowCounts).length > 0) {
    console.log("Stage 0 row counts:");
    for (const tableName of Object.keys(stageSchema)) {
      const count = rowCounts[tableName];
      console.log(
        `  ${tableName}: ${count === null ? "<unavailable: rows.read / documents.read scope missing>" : count}`,
      );
    }
    console.log("");
  }

  const intendedNames = Object.keys(stageSchema);
  const liveNames = liveTables
    ? Object.values(liveTables).map((t) => t.name)
    : [];

  console.log(`Intended tables: ${intendedNames.length}`);
  console.log(`Live tables:     ${liveNames.length}\n`);

  let totalMissing = 0;
  let totalMismatch = 0;
  let totalExtra = 0;
  let totalMatch = 0;
  let totalDrifts = 0;

  for (const tableName of intendedNames) {
    const intended = stageSchema[tableName];
    const report: TableReport = liveTables
      ? compareTable(intended, liveTables)
      : {
          name: intended.name,
          liveId: null,
          tableExists: false,
          columnDiffs: intended.columns.map((c) => ({
            key: c.key,
            status: "missing" as MatchStatus,
            intended: c,
            live: null,
          })),
          indexDiffs: intended.indexes.map((i) => ({
            key: i.key,
            status: "missing" as MatchStatus,
            intended: i,
            live: null,
          })),
          driftNotes: [
            `Table "${intended.name}" does not exist — would be created`,
          ],
        };

    const symbol = statusSymbol(report.tableExists ? "match" : "missing");
    console.log(`${symbol} Table: ${report.name}`);
    console.log(`   Exists in Appwrite: ${report.tableExists ? "YES" : "NO"}`);
    if (report.liveId) {
      console.log(`   Live ID: ${report.liveId}`);
    }
    if (!report.tableExists) {
      totalMissing++;
    }

    const missingCols = report.columnDiffs.filter(
      (d) => d.status === "missing",
    );
    const mismatchCols = report.columnDiffs.filter(
      (d) => d.status === "mismatch",
    );
    const extraCols = report.columnDiffs.filter((d) => d.status === "extra");
    const matchCols = report.columnDiffs.filter((d) => d.status === "match");

    totalMissing += missingCols.length;
    totalMismatch += mismatchCols.length;
    totalExtra += extraCols.length;
    totalMatch += matchCols.length;

    if (missingCols.length > 0) {
      console.log("   Missing columns (would be created):");
      for (const d of missingCols) {
        const c = d.intended!;
        console.log(
          `     ❌ ${c.key} (${c.type}, required=${c.required})${c.notes ? ` — ${c.notes}` : ""}`,
        );
      }
    }
    if (mismatchCols.length > 0) {
      console.log(
        "   Mismatched columns (type drift — preserved, not overwritten):",
      );
      for (const d of mismatchCols) {
        const c = d.intended!;
        const l = d.live!;
        console.log(`     ⚠️  ${c.key}: intended ${c.type}, live ${l.type}`);
        totalDrifts++;
      }
    }
    if (extraCols.length > 0) {
      console.log("   Extra columns (preserved, not deleted):");
      for (const d of extraCols) {
        const l = d.live!;
        console.log(`     ℹ️  ${l.key} (${l.type})`);
      }
    }

    const missingIdx = report.indexDiffs.filter((d) => d.status === "missing");
    if (missingIdx.length > 0) {
      console.log("   Missing indexes (would be created):");
      for (const d of missingIdx) {
        const i = d.intended!;
        console.log(`     ❌ ${i.key} on [${i.attributes.join(", ")}]`);
      }
    }

    if (report.driftNotes.length > 0) {
      for (const note of report.driftNotes) {
        console.log(`   ℹ️  ${note}`);
      }
    }

    console.log("");
  }

  if (liveTables) {
    const intendedNamesSet = new Set(intendedNames);
    const extraTables = Object.values(liveTables).filter(
      (t) => !intendedNamesSet.has(t.name),
    );
    if (extraTables.length > 0) {
      console.log(
        "Extra tables in Appwrite (not in intended schema, preserved):",
      );
      for (const t of extraTables) {
        console.log(`   ℹ️  ${t.name} (id: ${t.$id})`);
      }
      console.log("");
    }
  }

  console.log("============================================================");
  console.log("  SUMMARY");
  console.log("============================================================");
  console.log(`  Match:    ${totalMatch}`);
  console.log(`  Missing:  ${totalMissing}`);
  console.log(`  Mismatch: ${totalMismatch}`);
  console.log(`  Extra:    ${totalExtra}`);
  console.log(
    `  Drifts:   ${totalDrifts} (type mismatches on existing columns — preserved)`,
  );
  console.log("============================================================\n");

  if (liveTables) {
    const guard = preflightGuard({
      stage,
      schema: stageSchema,
      liveTables,
      rowCounts,
      backfillVerified: false,
    });
    console.log(
      `  Pre-flight guard: ${guard.safe ? "PASS" : "BLOCKED"}${guard.violations.length ? ` (${guard.violations.length} violation(s))` : ""}`,
    );
    for (const violation of guard.violations) {
      console.log(`    ⛔ ${violation}`);
    }
    console.log("");
  }

  if (execute) {
    console.log(`Stage "${stage}" writes enabled.`);
  } else {
    console.log(
      stage === "backfill"
        ? "Backfill is handled by a separate authorized step; this script does not write rows."
        : `To apply stage "${stage}" (dry-run above), add --execute after approval.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export function parseStage(args: string[]): MigrationStage {
  const stageArg = args.find((a) => a.startsWith("--stage="))?.split("=")[1];
  if (stageArg) {
    if (
      stageArg !== "inspect" &&
      stageArg !== "safe-add" &&
      stageArg !== "backfill" &&
      stageArg !== "finalize"
    ) {
      throw new Error(
        `Unknown stage "${stageArg}". Use --stage=inspect|safe-add|backfill|finalize.`,
      );
    }
    return stageArg;
  }
  if (args.includes("--inspect")) return "inspect";
  return "safe-add";
}

function printStagePlan(stage: MigrationStage): void {
  console.log(`Supabase → Appwrite TablesDB Migration — ${stage} (DRY-RUN)\n`);
  const schema = getStageSchema(stage === "inspect" ? "safe-add" : stage);
  for (const table of Object.values(schema)) {
    console.log(`## ${table.name}`);
    console.log(`   Columns (${table.columns.length}):`);
    for (const c of table.columns) {
      console.log(
        `     - ${c.key}: ${c.type}${c.array ? "[]" : ""} required=${c.required}${
          c.default !== undefined ? ` default=${JSON.stringify(c.default)}` : ""
        }${c.notes ? ` — ${c.notes}` : ""}`,
      );
    }
    if (table.indexes.length > 0) {
      console.log(`   Indexes (${table.indexes.length}):`);
      for (const i of table.indexes) {
        console.log(
          `     - ${i.key} on [${i.attributes.join(", ")}] (${i.type})`,
        );
      }
    }
    console.log("");
  }
  if (stage === "backfill") {
    console.log(
      "Backfill stage is plan-only in this script. Run the dedicated Stage 2\n" +
        "transfer tool after approval: scripts/backfill-supabase-to-appwrite.ts\n" +
        "(--inspect for read-only counts, --execute for the idempotent transfer).\n",
    );
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const execute = args.includes("--execute") || args.includes("--apply");
  const backfillVerified = args.includes("--backfill-verified");
  const stage = parseStage(args);

  const config = loadConfig();
  const missing = validateConfig(config);

  const needConnection = stage === "inspect" || execute;
  if (needConnection && missing.length > 0) {
    throw new Error(
      `Cannot ${stage}: missing required env vars: ${missing.join(", ")}. ` +
        "Copy .env.example to .env and fill in your Appwrite credentials.",
    );
  }

  if (!needConnection) {
    printStagePlan(stage);
    generateReport(config, null, false, stage);
    console.log("To inspect live Appwrite (read-only), run:");
    console.log("  bun scripts/migrate-supabase-to-appwrite.ts --inspect\n");
    console.log(`To apply stage "${stage}" after approval, add --execute.`);
    return;
  }

  const client = new Client()
    .setEndpoint(config.endpoint!)
    .setProject(config.projectId!)
    .setKey(config.apiKey!);
  const tablesDB = new TablesDB(client);

  try {
    const liveTables = await fetchLiveSchema(tablesDB, config.databaseId!);
    const rowCounts = await fetchRowCounts(
      tablesDB,
      config.databaseId!,
      liveTables,
    );

    if (stage === "inspect") {
      console.log("Stage 0 — READ-ONLY INSPECTION (no writes)\n");
      generateReport(config, liveTables, false, stage, rowCounts);
      return;
    }

    if (stage === "backfill") {
      console.log("Stage 2 — BACKFILL PLAN (read-only; no row writes)\n");
      generateReport(config, liveTables, false, stage, rowCounts);
      console.log(
        "Backfill is performed by a separate authorized step; this script never writes row data.",
      );
      return;
    }

    const guard = preflightGuard({
      stage,
      schema: getStageSchema(stage),
      liveTables,
      rowCounts,
      backfillVerified,
    });
    if (!guard.safe) {
      console.error(`Pre-flight guard BLOCKED stage "${stage}":`);
      for (const violation of guard.violations) {
        console.error(`  ⛔ ${violation}`);
      }
      process.exit(1);
    }

    generateReport(config, liveTables, execute, stage, rowCounts);

    if (!execute) {
      console.log(
        `Dry-run complete for stage "${stage}". No writes were issued.`,
      );
      return;
    }

    const result =
      stage === "safe-add"
        ? await applySafeAddStage(tablesDB, config.databaseId!, liveTables)
        : await applyFinalizeStage(tablesDB, config.databaseId!, liveTables);

    console.log(`Stage "${stage}" results:`);
    console.log(`  Created: ${result.created.length} item(s)`);
    for (const item of result.created) console.log(`    ✅ ${item}`);
    console.log(`  Finalized: ${result.finalized.length} item(s)`);
    for (const item of result.finalized) console.log(`    ✅ ${item}`);
    console.log(
      `  Skipped (already exists/unchanged): ${result.skipped.length}`,
    );
    if (result.drifts.length > 0) {
      console.log(
        `  Drifts (type mismatches, preserved): ${result.drifts.length}`,
      );
      for (const drift of result.drifts) console.log(`    ⚠️  ${drift}`);
    }
  } catch (error) {
    console.error(`Failed during stage "${stage}":`);
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

if ((import.meta as ImportMeta & { main?: boolean }).main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
