// scripts/__tests__/create-table-payload.test.ts
//
// Focused regression test for Appwrite TablesDB createTable payload construction.
// Appwrite's check_attribute() requires `key` and `type` on every column
// definition, uses `default` (not `xdefault`), and expects `double` for floats.
// No Appwrite connection required.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";

import {
  buildCreateTableColumnDefinition,
  getStageSchema,
  type IntendedColumnExport,
} from "../migrate-supabase-to-appwrite";

const APPWRITE_CREATE_TABLE_TYPES = [
  "string",
  "varchar",
  "text",
  "mediumtext",
  "longtext",
  "integer",
  "biginteger",
  "bigint",
  "double",
  "boolean",
  "datetime",
  "point",
  "linestring",
  "polygon",
  "email",
  "enum",
  "ip",
  "url",
];

describe("buildCreateTableColumnDefinition", () => {
  it("includes the required 'type' field for every column", () => {
    const cols: IntendedColumnExport[] = [
      { key: "user_id", type: "varchar", size: 255, required: true },
      {
        key: "status",
        type: "varchar",
        size: 20,
        required: false,
        default: "new",
      },
      { key: "price_decimal", type: "float", required: false },
      { key: "message", type: "text", required: true },
      { key: "is_featured", type: "boolean", required: false, default: false },
      { key: "images", type: "text", required: false, array: true },
    ];
    for (const col of cols) {
      const def = buildCreateTableColumnDefinition(col);
      expect(def.key).toBe(col.key);
      expect(typeof def.type).toBe("string");
      expect(APPWRITE_CREATE_TABLE_TYPES).toContain(String(def.type));
      expect(def).not.toHaveProperty("xdefault");
    }
  });

  it("maps float to double (createTable schema type) and uses default not xdefault", () => {
    expect(
      buildCreateTableColumnDefinition({
        key: "price_decimal",
        type: "float",
        required: false,
      }),
    ).toEqual({ key: "price_decimal", type: "double", required: false });

    expect(
      buildCreateTableColumnDefinition({
        key: "status",
        type: "varchar",
        size: 20,
        required: false,
        default: "new",
      }),
    ).toEqual({
      key: "status",
      type: "varchar",
      size: 20,
      required: false,
      default: "new",
    });
  });

  it("includes size for varchar/string and array flag for array columns", () => {
    expect(
      buildCreateTableColumnDefinition({
        key: "images",
        type: "text",
        required: false,
        array: true,
      }),
    ).toEqual({ key: "images", type: "text", required: false, array: true });

    expect(
      buildCreateTableColumnDefinition({
        key: "user_id",
        type: "varchar",
        size: 255,
        required: true,
      }),
    ).toEqual({ key: "user_id", type: "varchar", size: 255, required: true });
  });
});

describe("safe-add createTable payloads for new tables", () => {
  it("produces valid column and index definitions for all newly created tables", () => {
    const safeAdd = getStageSchema("safe-add");
    for (const tableName of ["user_roles", "favorites", "inquiries"]) {
      const table = safeAdd[tableName];
      const columns = table.columns.map(buildCreateTableColumnDefinition);
      expect(columns.length).toBeGreaterThan(0);
      for (const col of columns) {
        expect(col).toHaveProperty("key");
        expect(APPWRITE_CREATE_TABLE_TYPES).toContain(String(col.type));
        expect(col).not.toHaveProperty("xdefault");
      }
      // Indexes sent to createTable use key/type/attributes.
      for (const idx of table.indexes) {
        expect(idx).toHaveProperty("key");
        expect(idx).toHaveProperty("type");
        expect(Array.isArray(idx.attributes)).toBe(true);
        expect(idx.attributes.length).toBeGreaterThan(0);
      }
    }
  });

  it("fixes the exact index-0 failure on user_roles.user_id", () => {
    const [first] = getStageSchema("safe-add").user_roles.columns.map(
      buildCreateTableColumnDefinition,
    );
    expect(first.key).toBe("user_id");
    expect(first.type).toBe("varchar");
  });
});
