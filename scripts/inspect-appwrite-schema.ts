/**
 * scripts/inspect-appwrite-schema.ts
 *
 * Appwrite schema inspection tool — Phase 1 of the Supabase → Appwrite migration
 * for the Home Rental Platform (Makaan Mitra NextGen).
 *
 * READ-ONLY: This script only performs list/get operations against Appwrite TablesDB.
 * It never creates, updates, or deletes any database, table, column, or index.
 * No write operations are ever issued.
 *
 * Uses the official node-appwrite TablesDB API (list, listTables, getTable).
 * Does NOT use the legacy DocumentsDB Collections API
 * (listCollections / listAttributes / listIndexes).
 *
 * Modes:
 *   --plan     (default) Print the intended schema and validate env config.
 *                No network requests are made.
 *   --inspect  Connect to Appwrite (read-only) and compare the live schema
 *                against the intended schema. Requires APPWRITE_* env vars.
 *
 * Usage:
 *   bun scripts/inspect-appwrite-schema.ts
 *   bun scripts/inspect-appwrite-schema.ts --inspect
 */

import { Client, TablesDB } from "node-appwrite";

// ---------------------------------------------------------------------------
// Intended schema (derived from Supabase migrations in supabase/migrations/)
// ---------------------------------------------------------------------------

type AppwriteAttributeType =
  | "string"
  | "integer"
  | "float"
  | "boolean"
  | "datetime"
  | "enum";

interface IntendedAttribute {
  key: string;
  type: AppwriteAttributeType;
  size?: number; // for string/varchar columns
  required: boolean;
  default?: unknown;
  array?: boolean; // Appwrite string/enum array columns
  notes?: string; // migration notes / type mapping
}

interface IntendedIndex {
  key: string;
  type: "key" | "fulltext" | "unique" | "spatial" | "trigram";
  attributes: string[];
  notes?: string;
}

interface IntendedTable {
  name: string;
  enabled: boolean;
  rowSecurity: boolean;
  tableReadRoles: string[]; // Appwrite role strings (table-level permissions)
  tableWriteRoles: string[];
  attributes: IntendedAttribute[];
  indexes: IntendedIndex[];
  notes?: string;
}

// Appwrite role strings
const ROLE_AUTHENTICATED = "role:authenticated";
const ROLE_ANY = "role:all";

// Appwrite TablesDB system fields ($id, $sequence, $tableId, $databaseId,
// $createdAt, $updatedAt, $permissions) are auto-managed and must NEVER be
// declared as custom columns. Custom supabase_* columns preserve original
// Supabase timestamps that $createdAt/$updatedAt do not.
// Price is stored in crores (float) matching the frontend Property.price.
// Supabase NUMERIC(14,2) raw INR values are divided by 1e7 during migration.
//
// The intended schema mirrors the corrected migration plan and the
// frontend Property type mapping defined in src/integrations/appwrite/types.ts.
const INTENDED_SCHEMA: Record<string, IntendedTable> = {
  profiles: {
    name: "profiles",
    enabled: true,
    rowSecurity: true,
    tableReadRoles: [ROLE_AUTHENTICATED],
    tableWriteRoles: [ROLE_AUTHENTICATED],
    attributes: [
      {
        key: "user_id",
        type: "string",
        size: 255,
        required: true,
        notes: "References Appwrite user $id",
      },
      {
        key: "full_name",
        type: "string",
        size: 255,
        required: false,
        notes: "nullable",
      },
      {
        key: "avatar_url",
        type: "string",
        size: 1024,
        required: false,
        notes: "nullable",
      },
      {
        key: "phone",
        type: "string",
        size: 50,
        required: false,
        notes: "nullable",
      },
      {
        key: "bio",
        type: "string",
        size: 4096,
        required: false,
        notes: "nullable TEXT",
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
    indexes: [],
    notes: "1:1 with Appwrite Auth users; ownership via row-level permissions",
  },
  properties: {
    name: "properties",
    enabled: true,
    rowSecurity: true,
    tableReadRoles: [ROLE_ANY], // published properties are public (row-level)
    tableWriteRoles: [ROLE_AUTHENTICATED],
    attributes: [
      {
        key: "slug",
        type: "string",
        size: 255,
        required: true,
        notes: "Public URL identifier",
      },
      { key: "title", type: "string", size: 255, required: true },
      {
        key: "address",
        type: "string",
        size: 1024,
        required: false,
        notes: "nullable TEXT",
      },
      { key: "city", type: "string", size: 100, required: true },
      {
        key: "price_decimal",
        type: "float",
        required: false,
        notes: "Decimal crores; Supabase NUMERIC(14,2) raw INR / 1e7",
      },
      { key: "bedrooms", type: "integer", required: false },
      { key: "bathrooms", type: "integer", required: false },
      { key: "area_sqft", type: "integer", required: false },
      {
        key: "type",
        type: "string",
        size: 50,
        required: true,
        notes: "Villa/Apartment/Penthouse/Townhouse/Heritage",
      },
      { key: "cover_image_url", type: "string", size: 1024, required: false },
      {
        key: "images",
        type: "string",
        required: false,
        array: true,
        notes: "String array",
      },
      {
        key: "amenities",
        type: "string",
        required: false,
        array: true,
        notes: "String array",
      },
      { key: "is_featured", type: "boolean", required: false, default: false },
      {
        key: "status",
        type: "string",
        size: 50,
        required: true,
        default: "draft",
        notes: "draft/published/sold/rented/archived",
      },
      {
        key: "agent_id",
        type: "string",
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
      {
        key: "idx_properties_city",
        type: "key",
        attributes: ["city"],
        notes: "supports city filter",
      },
      {
        key: "idx_properties_type",
        type: "key",
        attributes: ["type"],
        notes: "supports type filter",
      },
      {
        key: "idx_properties_status",
        type: "key",
        attributes: ["status"],
        notes: "supports status filter",
      },
      {
        key: "idx_properties_agent",
        type: "key",
        attributes: ["agent_id"],
        notes: "supports agent lookup",
      },
      { key: "idx_properties_slug", type: "unique", attributes: ["slug"] },
    ],
    notes: "Core listing table; slug is the public identifier",
  },
  user_roles: {
    name: "user_roles",
    enabled: true,
    rowSecurity: true,
    tableReadRoles: [ROLE_AUTHENTICATED],
    tableWriteRoles: [ROLE_AUTHENTICATED],
    attributes: [
      {
        key: "user_id",
        type: "string",
        size: 255,
        required: true,
        notes: "References Appwrite user $id",
      },
      {
        key: "role",
        type: "string",
        size: 20,
        required: true,
        notes: "enum: admin, agent, user",
      },
    ],
    indexes: [
      {
        key: "idx_user_roles_user_role",
        type: "key",
        attributes: ["user_id", "role"],
        notes: "unique(user_id, role)",
      },
    ],
    notes: "RBAC table; server-side only writes prevent self-escalation",
  },
  favorites: {
    name: "favorites",
    enabled: true,
    rowSecurity: true,
    tableReadRoles: [ROLE_AUTHENTICATED],
    tableWriteRoles: [ROLE_AUTHENTICATED],
    attributes: [
      { key: "user_id", type: "string", size: 255, required: true },
      { key: "property_id", type: "string", size: 255, required: true },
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
        notes: "unique(user_id, property_id)",
      },
    ],
    notes: "User favorites; unique(user_id, property_id) enforced at app layer",
  },
  inquiries: {
    name: "inquiries",
    enabled: true,
    rowSecurity: true,
    tableReadRoles: [ROLE_AUTHENTICATED],
    tableWriteRoles: [ROLE_AUTHENTICATED],
    attributes: [
      { key: "property_id", type: "string", size: 255, required: true },
      { key: "user_id", type: "string", size: 255, required: true },
      { key: "message", type: "string", size: 65535, required: true },
      { key: "contact_phone", type: "string", size: 50, required: false },
      {
        key: "status",
        type: "string",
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
        notes: "lookup by property",
      },
      {
        key: "idx_inquiries_user",
        type: "key",
        attributes: ["user_id"],
        notes: "lookup by user",
      },
    ],
    notes: "Viewing request / inquiry table",
  },
};

// ---------------------------------------------------------------------------
// Live schema types (from Appwrite TablesDB)
// ---------------------------------------------------------------------------

type MatchStatus = "match" | "missing" | "mismatch" | "extra";

interface LiveColumn {
  key: string;
  type: string;
  required: boolean;
  default?: unknown;
  array: boolean;
  size?: number;
}

interface LiveIndex {
  key: string;
  type: string;
  attributes: string[];
}

interface LiveTable {
  $id: string;
  name: string;
  enabled: boolean;
  rowSecurity: boolean;
  permissions: string[]; // table-level $permissions
  columns: LiveColumn[];
  indexes: LiveIndex[];
}

interface ColumnDiff {
  key: string;
  status: MatchStatus;
  intended: IntendedAttribute | null;
  live: LiveColumn | null;
  typeMismatch?: boolean;
  requiredMismatch?: boolean;
}

interface IndexDiff {
  key: string;
  status: MatchStatus;
  intended: IntendedIndex | null;
  live: LiveIndex | null;
}

interface TableReport {
  name: string;
  liveId: string | null;
  status: MatchStatus;
  tableExists: boolean;
  columnDiffs: ColumnDiff[];
  indexDiffs: IndexDiff[];
  permissionNotes: string[];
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
// Inspection (read-only, TablesDB)
// ---------------------------------------------------------------------------

async function fetchLiveSchema(
  tablesDB: TablesDB,
  databaseId: string,
): Promise<Record<string, LiveTable>> {
  const live: Record<string, LiveTable> = {};

  // READ-ONLY: listTables lists all tables in the database.
  // Each Table returned already includes its columns and indexes.
  const tablesResponse = await tablesDB.listTables({ databaseId });
  const tables = tablesResponse.tables;

  for (const table of tables) {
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
        default: c.default,
        array: Boolean(c.array),
        size: c.size as number | undefined,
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
// Comparison
// ---------------------------------------------------------------------------

function compareColumn(
  intended: IntendedAttribute,
  liveCols: LiveColumn[],
): ColumnDiff {
  const live = liveCols.find((c) => c.key === intended.key);
  if (!live) {
    return { key: intended.key, status: "missing", intended, live: null };
  }

  let status: MatchStatus = "match";
  const typeMismatch = live.type !== intended.type;
  const requiredMismatch = live.required !== intended.required;

  if (typeMismatch || requiredMismatch) {
    status = "mismatch";
  }

  return {
    key: intended.key,
    status,
    intended,
    live,
    ...(typeMismatch ? { typeMismatch: true } : {}),
    ...(requiredMismatch ? { requiredMismatch: true } : {}),
  };
}

function compareTable(
  intended: IntendedTable,
  liveTables: Record<string, LiveTable>,
): TableReport {
  const live = Object.values(liveTables).find((t) => t.name === intended.name);
  const tableExists = !!live;

  if (!live) {
    return {
      name: intended.name,
      liveId: null,
      status: "missing",
      tableExists: false,
      columnDiffs: intended.attributes.map((a) => ({
        key: a.key,
        status: "missing",
        intended: a,
        live: null,
      })),
      indexDiffs: intended.indexes.map((i) => ({
        key: i.key,
        status: "missing",
        intended: i,
        live: null,
      })),
      permissionNotes: [
        `Table "${intended.name}" does not exist in Appwrite database.`,
      ],
    };
  }

  const columnDiffs = intended.attributes.map((a) =>
    compareColumn(a, live.columns),
  );

  // Detect extra live columns not in the intended schema.
  const intendedKeys = new Set(intended.attributes.map((a) => a.key));
  for (const extra of live.columns.filter((c) => !intendedKeys.has(c.key))) {
    columnDiffs.push({
      key: extra.key,
      status: "extra",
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

  // Detect extra live indexes.
  const intendedIndexKeys = new Set(intended.indexes.map((i) => i.key));
  for (const extra of live.indexes.filter(
    (i) => !intendedIndexKeys.has(i.key),
  )) {
    indexDiffs.push({
      key: extra.key,
      status: "extra",
      intended: null,
      live: extra,
    });
  }

  const permissionNotes: string[] = [];
  if (live.permissions.length === 0) {
    permissionNotes.push("No table-level permissions configured.");
  }
  if (!live.rowSecurity) {
    permissionNotes.push("Row-level security is disabled.");
  }

  let overallStatus: MatchStatus = "match";
  if (
    columnDiffs.some(
      (d) => d.status === "missing" || d.status === "mismatch",
    ) ||
    indexDiffs.some((d) => d.status === "missing" || d.status === "mismatch")
  ) {
    overallStatus = "mismatch";
  }

  return {
    name: intended.name,
    liveId: live.$id,
    status: overallStatus,
    tableExists: true,
    columnDiffs,
    indexDiffs,
    permissionNotes,
  };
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
}

function generateReport(
  config: AppwriteConfig,
  liveTables: Record<string, LiveTable> | null,
): void {
  console.log("\n============================================================");
  console.log("  Appwrite Schema Inspection Report — Phase 1 (READ-ONLY)");
  console.log("============================================================\n");

  console.log("Target database:");
  console.log(`  Endpoint: ${config.endpoint ?? "<not set>"}`);
  console.log(`  Project:  ${config.projectId ?? "<not set>"}`);
  console.log(`  Database: ${config.databaseId ?? "<not set>"}\n`);

  const intendedNames = Object.keys(INTENDED_SCHEMA);
  const liveNames = liveTables
    ? Object.values(liveTables).map((t) => t.name)
    : [];

  console.log(`Intended tables: ${intendedNames.length}`);
  console.log(`Live tables:     ${liveNames.length}\n`);

  let totalMissing = 0;
  let totalMismatch = 0;
  let totalExtra = 0;
  let totalMatch = 0;

  for (const tableName of intendedNames) {
    const intended = INTENDED_SCHEMA[tableName];
    const report: TableReport = liveTables
      ? compareTable(intended, liveTables)
      : {
          name: intended.name,
          liveId: null,
          status: "missing" as MatchStatus,
          tableExists: false,
          columnDiffs: intended.attributes.map((a) => ({
            key: a.key,
            status: "missing" as MatchStatus,
            intended: a,
            live: null,
          })),
          indexDiffs: intended.indexes.map((i) => ({
            key: i.key,
            status: "missing" as MatchStatus,
            intended: i,
            live: null,
          })),
          permissionNotes: [
            `Table "${intended.name}" not inspected (plan mode).`,
          ],
        };

    const symbol = statusSymbol(report.status);
    console.log(`${symbol} Table: ${report.name}`);
    console.log(`   Status: ${report.status.toUpperCase()}`);
    if (report.liveId) console.log(`   Live ID: ${report.liveId}`);
    console.log(`   Exists in Appwrite: ${report.tableExists ? "YES" : "NO"}`);
    if (!report.tableExists) totalMissing++;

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
      console.log("   Missing columns:");
      for (const d of missingCols) {
        const a = d.intended!;
        console.log(
          `     ❌ ${a.key} (${a.type}${a.array ? "[]" : ""}, required=${a.required})${
            a.notes ? ` — ${a.notes}` : ""
          }`,
        );
      }
    }
    if (mismatchCols.length > 0) {
      console.log("   Mismatched columns:");
      for (const d of mismatchCols) {
        const a = d.intended!;
        const l = d.live!;
        const problems: string[] = [];
        if (d.typeMismatch)
          problems.push(`type: intended=${a.type}, live=${l.type}`);
        if (d.requiredMismatch)
          problems.push(`required: intended=${a.required}, live=${l.required}`);
        console.log(`     ⚠️  ${a.key}: ${problems.join(", ")}`);
      }
    }
    if (extraCols.length > 0) {
      console.log("   Extra columns (not in intended schema):");
      for (const d of extraCols) {
        const l = d.live!;
        console.log(`     ℹ️  ${l.key} (${l.type}${l.array ? "[]" : ""})`);
      }
    }

    const missingIdx = report.indexDiffs.filter((d) => d.status === "missing");
    const mismatchIdx = report.indexDiffs.filter(
      (d) => d.status === "mismatch",
    );
    const extraIdx = report.indexDiffs.filter((d) => d.status === "extra");

    if (missingIdx.length > 0) {
      console.log("   Missing indexes:");
      for (const d of missingIdx) {
        const i = d.intended!;
        console.log(
          `     ❌ ${i.key} on [${i.attributes.join(", ")}]${
            i.notes ? ` — ${i.notes}` : ""
          }`,
        );
      }
    }
    if (mismatchIdx.length > 0) {
      console.log("   Mismatched indexes:");
      for (const d of mismatchIdx) {
        console.log(`     ⚠️  ${d.intended!.key}`);
      }
    }
    if (extraIdx.length > 0) {
      console.log("   Extra indexes:");
      for (const d of extraIdx) {
        const l = d.live!;
        console.log(`     ℹ️  ${l.key} on [${l.attributes.join(", ")}]`);
      }
    }

    if (report.permissionNotes.length > 0) {
      console.log("   Permission notes:");
      for (const note of report.permissionNotes) {
        console.log(`     ℹ️  ${note}`);
      }
    }

    console.log("");
  }

  // Tables in Appwrite not in intended schema.
  if (liveTables) {
    const intendedNamesSet = new Set(intendedNames);
    const extraTables = Object.values(liveTables).filter(
      (t) => !intendedNamesSet.has(t.name),
    );
    if (extraTables.length > 0) {
      console.log("Extra tables in Appwrite (not in intended schema):");
      for (const t of extraTables) {
        console.log(`   ℹ️  ${t.name} (id: ${t.$id})`);
      }
      console.log("");
    }
  }

  // Summary.
  console.log("============================================================");
  console.log("  SUMMARY");
  console.log("============================================================");
  console.log(`  Match:    ${totalMatch}`);
  console.log(`  Missing:  ${totalMissing}`);
  console.log(`  Mismatch: ${totalMismatch}`);
  console.log(`  Extra:    ${totalExtra}`);
  console.log("============================================================\n");

  if (totalMissing > 0 || totalMismatch > 0) {
    console.log("Next steps (Phase 2 — requires approval):");
    console.log(
      "  1. Create missing tables/columns/indexes in Appwrite TablesDB.",
    );
    console.log("  2. Resolve mismatched types and permissions.");
    console.log(
      "  3. Re-run this script with --inspect to verify convergence.",
    );
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const inspect =
    args.includes("--inspect") || args.includes("--inspect-schema");

  const config = loadConfig();
  const missing = validateConfig(config);

  if (!inspect) {
    // Plan mode: print intended schema, no network.
    console.log("Appwrite Schema Inspector — PLAN MODE (no network requests)");
    console.log("Intended schema (from Supabase migrations):\n");
    for (const table of Object.values(INTENDED_SCHEMA)) {
      console.log(`## ${table.name}`);
      console.log(`   Columns (${table.attributes.length}):`);
      for (const a of table.attributes) {
        console.log(
          `     - ${a.key}: ${a.type}${a.array ? "[]" : ""} required=${a.required}${
            a.default !== undefined
              ? ` default=${JSON.stringify(a.default)}`
              : ""
          }${a.notes ? ` — ${a.notes}` : ""}`,
        );
      }
      if (table.indexes.length > 0) {
        console.log(`   Indexes (${table.indexes.length}):`);
        for (const i of table.indexes) {
          console.log(
            `     - ${i.key} on [${i.attributes.join(", ")}]${
              i.notes ? ` — ${i.notes}` : ""
            }`,
          );
        }
      }
      console.log("");
    }
    if (missing.length > 0) {
      console.log(
        "Appwrite env vars not set (expected for Phase 1 plan mode):",
      );
      console.log(`  ${missing.join(", ")}\n`);
    }
    generateReport(config, null);
    console.log(
      "To perform a live read-only inspection, set APPWRITE_* env vars and run:",
    );
    console.log("  bun scripts/inspect-appwrite-schema.ts --inspect");
    return;
  }

  // Inspect mode: read-only TablesDB API calls.
  if (missing.length > 0) {
    throw new Error(
      `Cannot inspect: missing required env vars: ${missing.join(", ")}. ` +
        "Copy .env.example to .env and fill in your Appwrite credentials.",
    );
  }

  console.log("Appwrite Schema Inspector — INSPECT MODE (read-only, TablesDB)");
  console.log("Connecting to Appwrite... (no writes will be issued)\n");

  const client = new Client()
    .setEndpoint(config.endpoint!)
    .setProject(config.projectId!)
    .setKey(config.apiKey!);

  const tablesDB = new TablesDB(client);

  try {
    const liveTables = await fetchLiveSchema(tablesDB, config.databaseId!);
    generateReport(config, liveTables);
  } catch (error) {
    console.error("Failed to inspect Appwrite schema (read-only):");
    if (error instanceof Error) {
      console.error(`  ${error.message}`);
    } else {
      console.error(`  ${String(error)}`);
    }
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
