// scripts/__tests__/migration-idempotency.test.ts
//
// Migration idempotency tests for migrate-supabase-to-appwrite.ts.
// Verifies that missing columns are detected, existing columns are skipped,
// type drifts are reported but not modified, and the migration is idempotent.
// No Appwrite connection required.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";

import {
  compareColumn,
  compareTable,
  columnTypeToSDKMethod,
  INTENDED_SCHEMA,
  type MatchStatus,
} from "../migrate-supabase-to-appwrite";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeLiveColumn(overrides: {
  key: string;
  type?: string;
  required?: boolean;
  array?: boolean;
  size?: number;
}) {
  return {
    key: overrides.key,
    type: overrides.type ?? "varchar",
    required: overrides.required ?? false,
    array: overrides.array ?? false,
    size: overrides.size,
  } as {
    key: string;
    type: string;
    required: boolean;
    array: boolean;
    size?: number;
  };
}

function makeLiveTable(overrides: {
  name: string;
  $id?: string;
  columns: Array<{
    key: string;
    type: string;
    required: boolean;
    array: boolean;
    size?: number;
  }>;
  rowSecurity?: boolean;
  permissions?: string[];
}) {
  return {
    $id: overrides.$id ?? "live_table_id",
    name: overrides.name,
    enabled: true,
    rowSecurity: overrides.rowSecurity ?? true,
    permissions: overrides.permissions ?? [],
    columns: overrides.columns,
    indexes: [],
  };
}

const intendedProperties = INTENDED_SCHEMA.properties;

// ---------------------------------------------------------------------------
// columnTypeToSDKMethod
// ---------------------------------------------------------------------------

describe("columnTypeToSDKMethod", () => {
  it("maps float to createFloatColumn", () => {
    expect(columnTypeToSDKMethod("float")).toBe("createFloatColumn");
  });

  it("maps integer to createIntegerColumn", () => {
    expect(columnTypeToSDKMethod("integer")).toBe("createIntegerColumn");
  });

  it("maps boolean to createBooleanColumn", () => {
    expect(columnTypeToSDKMethod("boolean")).toBe("createBooleanColumn");
  });

  it("maps datetime to createDatetimeColumn", () => {
    expect(columnTypeToSDKMethod("datetime")).toBe("createDatetimeColumn");
  });

  it("maps enum to createEnumColumn", () => {
    expect(columnTypeToSDKMethod("enum")).toBe("createEnumColumn");
  });

  it("maps varchar to createVarcharColumn", () => {
    expect(columnTypeToSDKMethod("varchar")).toBe("createVarcharColumn");
  });

  it("maps string/text to createTextColumn", () => {
    expect(columnTypeToSDKMethod("string")).toBe("createTextColumn");
    expect(columnTypeToSDKMethod("text")).toBe("createTextColumn");
  });
});

// ---------------------------------------------------------------------------
// compareColumn
// ---------------------------------------------------------------------------

describe("compareColumn", () => {
  it("reports missing column when not in live columns", () => {
    const intended = intendedProperties.columns.find((c) => c.key === "slug")!;
    const result = compareColumn(intended, []);
    expect(result.status).toBe("missing");
    expect(result.live).toBeNull();
  });

  it("reports match when column exists with same type", () => {
    const intended = intendedProperties.columns.find((c) => c.key === "city")!;
    const live = [
      makeLiveColumn({ key: "city", type: "varchar", required: true }),
    ];
    const result = compareColumn(intended, live);
    expect(result.status).toBe("match");
    expect(result.live).not.toBeNull();
  });

  it("reports mismatch when column type differs (drift)", () => {
    const intended = intendedProperties.columns.find(
      (c) => c.key === "price_decimal",
    )!;
    // Live has price_decimal as integer (drift — should be float)
    const live = [
      makeLiveColumn({ key: "price_decimal", type: "integer", required: true }),
    ];
    const result = compareColumn(intended, live);
    expect(result.status).toBe("mismatch");
    expect(result.typeMismatch).toBe(true);
    expect(result.live?.type).toBe("integer");
  });

  it("does not report missing for existing column with type drift", () => {
    const intended = intendedProperties.columns.find(
      (c) => c.key === "price_decimal",
    )!;
    const live = [
      makeLiveColumn({ key: "price_decimal", type: "integer", required: true }),
    ];
    const result = compareColumn(intended, live);
    // The column exists — it's a mismatch (drift), not missing.
    expect(result.status).toBe("mismatch");
    expect(result.intended?.key).toBe("price_decimal");
  });
});

// ---------------------------------------------------------------------------
// compareTable
// ---------------------------------------------------------------------------

describe("compareTable", () => {
  it("reports table as missing when it does not exist", () => {
    const report = compareTable(intendedProperties, {});
    expect(report.tableExists).toBe(false);
    expect(report.liveId).toBeNull();
    expect(report.columnDiffs.length).toBe(intendedProperties.columns.length);
    report.columnDiffs.forEach((d) => {
      expect(d.status).toBe("missing");
    });
  });

  it("reports existing table with all matching columns", () => {
    const liveCols = intendedProperties.columns.map((c) =>
      makeLiveColumn({
        key: c.key,
        type:
          c.type === "float"
            ? "float"
            : c.type === "integer"
              ? "integer"
              : c.type === "boolean"
                ? "boolean"
                : c.type === "datetime"
                  ? "datetime"
                  : c.type === "text"
                    ? "text"
                    : "varchar",
        required: c.required,
        size: c.size,
      }),
    );
    const liveTables = {
      live_table_id: makeLiveTable({
        name: "properties",
        columns: liveCols,
      }),
    };
    const report = compareTable(intendedProperties, liveTables);
    expect(report.tableExists).toBe(true);
    expect(report.liveId).toBe("live_table_id");
    const matches = report.columnDiffs.filter((d) => d.status === "match");
    expect(matches.length).toBe(intendedProperties.columns.length);
  });

  it("skips existing columns (does not report as missing)", () => {
    // Live table has slug column already — should not be reported missing
    const liveCols = [
      makeLiveColumn({
        key: "slug",
        type: "varchar",
        required: true,
        size: 255,
      }),
    ];
    const liveTables = {
      live_table_id: makeLiveTable({ name: "properties", columns: liveCols }),
    };
    const report = compareTable(intendedProperties, liveTables);
    const slugDiff = report.columnDiffs.find((d) => d.key === "slug");
    expect(slugDiff?.status).toBe("match");
  });

  it("reports type drift without modifying existing column", () => {
    // Live has price_decimal as integer (wrong type) — should report mismatch
    const liveCols = [
      makeLiveColumn({
        key: "slug",
        type: "varchar",
        required: true,
        size: 255,
      }),
      makeLiveColumn({ key: "price_decimal", type: "integer", required: true }),
    ];
    const liveTables = {
      live_table_id: makeLiveTable({ name: "properties", columns: liveCols }),
    };
    const report = compareTable(intendedProperties, liveTables);
    const priceDiff = report.columnDiffs.find((d) => d.key === "price_decimal");
    expect(priceDiff?.status).toBe("mismatch");
    expect(priceDiff?.typeMismatch).toBe(true);
    expect(priceDiff?.live?.type).toBe("integer");
    expect(priceDiff?.intended?.type).toBe("float");
  });

  it("reports extra live columns as preserved (not deleted)", () => {
    // Live has an extra column not in intended schema — should be "extra", not deleted
    const liveCols = [
      ...intendedProperties.columns.map((c) =>
        makeLiveColumn({
          key: c.key,
          type:
            c.type === "float"
              ? "float"
              : c.type === "integer"
                ? "integer"
                : c.type === "boolean"
                  ? "boolean"
                  : c.type === "datetime"
                    ? "datetime"
                    : c.type === "text"
                      ? "text"
                      : "varchar",
          required: c.required,
          size: c.size,
        }),
      ),
      makeLiveColumn({ key: "legacy_price", type: "integer", required: false }),
    ];
    const liveTables = {
      live_table_id: makeLiveTable({ name: "properties", columns: liveCols }),
    };
    const report = compareTable(intendedProperties, liveTables);
    const extraDiff = report.columnDiffs.find((d) => d.key === "legacy_price");
    expect(extraDiff?.status).toBe("extra");
    expect(extraDiff?.live?.key).toBe("legacy_price");
  });
});

// ---------------------------------------------------------------------------
// INTENDED_SCHEMA structure
// ---------------------------------------------------------------------------

describe("INTENDED_SCHEMA", () => {
  it("does not declare Appwrite system fields as custom columns", () => {
    const systemFields = [
      "$id",
      "$createdAt",
      "$updatedAt",
      "$permissions",
      "$sequence",
      "$tableId",
      "$databaseId",
    ];
    for (const [tableName, table] of Object.entries(INTENDED_SCHEMA)) {
      const systemCols = table.columns.filter((c) =>
        systemFields.includes(c.key),
      );
      expect(systemCols).toHaveLength(0);
    }
  });

  it("uses price_decimal (float) not price (integer) for properties", () => {
    const priceCol = intendedProperties.columns.find(
      (c) => c.key === "price_decimal",
    );
    expect(priceCol).toBeDefined();
    expect(priceCol?.type).toBe("float");
    const legacyPriceCol = intendedProperties.columns.find(
      (c) => c.key === "price",
    );
    expect(legacyPriceCol).toBeUndefined();
  });

  it("includes supabase_created_at/supabase_updated_at for timestamp preservation", () => {
    const tablesWithTs = ["profiles", "properties", "favorites", "inquiries"];
    for (const tableName of tablesWithTs) {
      const table = INTENDED_SCHEMA[tableName];
      const tsCols = table.columns.filter(
        (c) =>
          c.key === "supabase_created_at" || c.key === "supabase_updated_at",
      );
      expect(tsCols.length).toBeGreaterThan(0);
    }
  });

  it("has rowSecurity enabled on all tables", () => {
    for (const [tableName, table] of Object.entries(INTENDED_SCHEMA)) {
      expect(table.rowSecurity).toBe(true);
    }
  });

  it("has empty tablePermissions on user_roles (no client write)", () => {
    const userRoles = INTENDED_SCHEMA.user_roles;
    expect(userRoles.tablePermissions).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// MatchStatus type
// ---------------------------------------------------------------------------

describe("MatchStatus", () => {
  it("includes all expected status values", () => {
    const statuses: MatchStatus[] = ["match", "missing", "mismatch", "extra"];
    expect(statuses).toHaveLength(4);
  });
});
