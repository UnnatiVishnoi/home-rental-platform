// scripts/__tests__/migration-stages.test.ts
//
// Tests for staged safe-add / backfill / finalize behavior and the pre-flight
// guard that prevents required columns and unique indexes on populated tables
// before backfill. No Appwrite connection required.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";

import {
  FINAL_REQUIRED_COLUMNS,
  INTENDED_SCHEMA,
  POPULATED_TABLES,
  applyFinalizeStage,
  getStageSchema,
  parseStage,
  preflightGuard,
  type LiveTable,
  type RowCounts,
} from "../migrate-supabase-to-appwrite";

function makeLiveTable(
  name: string,
  columns: LiveTable["columns"] = [],
  indexes: LiveTable["indexes"] = [],
): LiveTable {
  return {
    $id: `id_${name}`,
    name,
    enabled: true,
    rowSecurity: false,
    permissions: [],
    columns,
    indexes,
  };
}

const populatedLiveTables: Record<string, LiveTable> = {
  profiles: makeLiveTable("profiles", [
    {
      key: "full_name",
      type: "varchar",
      required: false,
      array: false,
      size: 255,
    },
  ]),
  properties: makeLiveTable("properties", [
    { key: "title", type: "varchar", required: true, array: false, size: 255 },
  ]),
};

const readableCounts: RowCounts = { profiles: 3, properties: 12 };

// ---------------------------------------------------------------------------
// getStageSchema
// ---------------------------------------------------------------------------

describe("getStageSchema", () => {
  it("makes every column on populated tables optional with no default in safe-add", () => {
    const safeAdd = getStageSchema("safe-add");
    for (const tableName of POPULATED_TABLES) {
      for (const col of safeAdd[tableName].columns) {
        expect(col.required).toBe(false);
        expect(col.default).toBeUndefined();
      }
    }
  });

  it("defers all indexes on populated tables in safe-add", () => {
    const safeAdd = getStageSchema("safe-add");
    for (const tableName of POPULATED_TABLES) {
      expect(safeAdd[tableName].indexes).toHaveLength(0);
    }
  });

  it("does not configure permissions or rowSecurity on new tables in safe-add", () => {
    const safeAdd = getStageSchema("safe-add");
    for (const tableName of ["user_roles", "favorites", "inquiries"]) {
      expect(safeAdd[tableName].rowSecurity).toBe(false);
      expect(safeAdd[tableName].tablePermissions).toHaveLength(0);
      expect(safeAdd[tableName].indexes.length).toBeGreaterThan(0);
    }
  });

  it("restores final required flags, indexes, and permissions in finalize", () => {
    const finalized = getStageSchema("finalize");
    expect(finalized).toEqual(INTENDED_SCHEMA);
    for (const [tableName, keys] of Object.entries(FINAL_REQUIRED_COLUMNS)) {
      for (const key of keys) {
        const col = finalized[tableName].columns.find((c) => c.key === key);
        expect(col?.required).toBe(true);
      }
    }
    expect(
      finalized.properties.indexes.some(
        (i) => i.type === "unique" && i.key === "idx_properties_slug",
      ),
    ).toBe(true);
  });

  it("does not mutate INTENDED_SCHEMA", () => {
    const before = JSON.stringify(INTENDED_SCHEMA);
    getStageSchema("safe-add");
    expect(JSON.stringify(INTENDED_SCHEMA)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// preflightGuard
// ---------------------------------------------------------------------------

describe("preflightGuard", () => {
  it("blocks a required column on a populated table before backfill", () => {
    const result = preflightGuard({
      stage: "safe-add",
      schema: INTENDED_SCHEMA, // final schema has required columns
      liveTables: populatedLiveTables,
      rowCounts: readableCounts,
    });
    expect(result.safe).toBe(false);
    expect(result.violations.some((v) => v.includes("profiles.user_id"))).toBe(
      true,
    );
    expect(result.violations.some((v) => v.includes("properties.slug"))).toBe(
      true,
    );
  });

  it("blocks a unique index on a populated table before backfill", () => {
    const result = preflightGuard({
      stage: "safe-add",
      schema: {
        ...INTENDED_SCHEMA,
        properties: {
          ...INTENDED_SCHEMA.properties,
          columns: INTENDED_SCHEMA.properties.columns.map((c) => ({
            ...c,
            required: false,
            default: undefined,
          })),
        },
      },
      liveTables: populatedLiveTables,
      rowCounts: readableCounts,
    });
    expect(result.safe).toBe(false);
    expect(
      result.violations.some((v) => v.includes("idx_properties_slug")),
    ).toBe(true);
  });

  it("passes safe-add with the effective stage schema on populated tables", () => {
    const result = preflightGuard({
      stage: "safe-add",
      schema: getStageSchema("safe-add"),
      liveTables: populatedLiveTables,
      rowCounts: readableCounts,
    });
    expect(result.safe).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  it("treats unavailable row counts as populated (fail-safe)", () => {
    const result = preflightGuard({
      stage: "safe-add",
      schema: INTENDED_SCHEMA,
      liveTables: populatedLiveTables,
      rowCounts: { profiles: null, properties: null },
    });
    expect(result.safe).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it("blocks finalize without backfill verification", () => {
    const result = preflightGuard({
      stage: "finalize",
      schema: getStageSchema("finalize"),
      liveTables: populatedLiveTables,
      rowCounts: readableCounts,
      backfillVerified: false,
    });
    expect(result.safe).toBe(false);
    expect(result.violations.some((v) => v.includes("backfill-verified"))).toBe(
      true,
    );
  });

  it("blocks finalize when row counts cannot be read", () => {
    const result = preflightGuard({
      stage: "finalize",
      schema: getStageSchema("finalize"),
      liveTables: populatedLiveTables,
      rowCounts: { profiles: null, properties: 12 },
      backfillVerified: true,
    });
    expect(result.safe).toBe(false);
    expect(result.violations.some((v) => v.includes("rows.read"))).toBe(true);
  });

  it("passes finalize only with readable counts and backfill verification", () => {
    const result = preflightGuard({
      stage: "finalize",
      schema: getStageSchema("finalize"),
      liveTables: populatedLiveTables,
      rowCounts: readableCounts,
      backfillVerified: true,
    });
    expect(result.safe).toBe(true);
    expect(result.violations).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// parseStage
// ---------------------------------------------------------------------------

describe("parseStage", () => {
  it("defaults to safe-add", () => {
    expect(parseStage([])).toBe("safe-add");
  });

  it("recognizes --inspect alias and explicit stages", () => {
    expect(parseStage(["--inspect"])).toBe("inspect");
    expect(parseStage(["--stage=inspect"])).toBe("inspect");
    expect(parseStage(["--stage=safe-add", "--execute"])).toBe("safe-add");
    expect(parseStage(["--stage=backfill"])).toBe("backfill");
    expect(parseStage(["--stage=finalize", "--backfill-verified"])).toBe(
      "finalize",
    );
  });

  it("rejects unknown stages", () => {
    expect(() => parseStage(["--stage=drop-all"])).toThrow(/Unknown stage/);
  });
});

// ---------------------------------------------------------------------------
// applyFinalizeStage payload
// ---------------------------------------------------------------------------

describe("applyFinalizeStage", () => {
  it("passes required xdefault on update*Column calls", async () => {
    const calls: Record<string, unknown>[] = [];
    const fakeTablesDB = {
      updateVarcharColumn: async (p: Record<string, unknown>) => {
        calls.push(p);
      },
      updateTextColumn: async (p: Record<string, unknown>) => {
        calls.push(p);
      },
      createIndex: async () => {},
      updateTable: async () => {},
    };
    const live: Record<string, LiveTable> = {
      p: makeLiveTable("profiles", [
        {
          key: "user_id",
          type: "varchar",
          required: false,
          array: false,
          size: 255,
        },
      ]),
    };
    await applyFinalizeStage(fakeTablesDB as unknown as never, "db", live);
    expect(calls.length).toBe(1);
    expect(calls[0]).toMatchObject({
      key: "user_id",
      required: true,
      xdefault: null,
    });
  });
});
