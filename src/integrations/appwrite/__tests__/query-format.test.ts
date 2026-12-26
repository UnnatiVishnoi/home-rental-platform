// src/integrations/appwrite/__tests__/query-format.test.ts
// Regression guard: Appwrite node-appwrite@33 requires JSON-encoded Query.*
// strings, not legacy `equal(...)` / `limit(...)` string literals.

/// <reference types="bun" />

import { describe, it, expect, mock } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { Query } from "node-appwrite";
import { provisionProfile } from "../provision-profile";
import { resolveTableId } from "../table-ids";

const SRC_ROOT = path.resolve(import.meta.dir, "../../..");

function collectTsFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectTsFiles(full);
    return entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")
      ? [full]
      : [];
  });
}

describe("Appwrite query formatting", () => {
  it("uses Query.equal / Query.limit JSON format in provisionProfile", () => {
    const listRows = mock(async (_p: unknown) => ({ total: 0, rows: [] }));
    provisionProfile(
      {
        tablesDB: { listRows, createRow: mock(async () => ({})) } as never,
        databaseId: "db",
        tableId: "profiles_id",
      },
      "user_123",
    );
    expect(
      (listRows.mock.calls[0][0] as { queries: string[] }).queries,
    ).toEqual([
      '{"method":"equal","attribute":"user_id","values":["user_123"]}',
      '{"method":"limit","values":[1]}',
    ]);
    expect(Query.equal("user_id", "user_123")).toBe(
      '{"method":"equal","attribute":"user_id","values":["user_123"]}',
    );
  });

  it("uses Query.limit JSON format in resolveTableId", async () => {
    const listTables = mock(async (_p: unknown) => ({ tables: [] }));
    await resolveTableId({ listTables } as never, "db", "properties");
    expect(
      (listTables.mock.calls[0][0] as { queries: string[] }).queries,
    ).toEqual([Query.limit(100)]);
  });

  it("contains no legacy raw query string literals in application source", () => {
    const rawPattern = /["'`](?:equal|limit|offset|orderAsc|orderDesc)\(/;
    const offenders: string[] = [];
    for (const file of collectTsFiles(SRC_ROOT)) {
      if (file.includes(`${path.sep}__tests__${path.sep}`)) continue;
      const content = fs.readFileSync(file, "utf-8");
      if (rawPattern.test(content))
        offenders.push(path.relative(SRC_ROOT, file));
    }
    expect(offenders).toEqual([]);
  });
});
