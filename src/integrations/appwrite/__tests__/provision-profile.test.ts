// src/integrations/appwrite/__tests__/provision-profile.test.ts
// Tests for idempotent server-side profile provisioning and error propagation.

/// <reference types="bun" />

import { describe, it, expect, mock } from "bun:test";
import { Query } from "node-appwrite";
import { provisionProfile } from "../provision-profile";

const USER_ID = "6b2f7b9100045ae1930c";

function makeDeps(existingTotal = 0) {
  const listRows = mock(async (_params: unknown) => ({
    total: existingTotal,
    rows: [],
  }));
  const createRow = mock(async (_params: unknown) => ({ $id: USER_ID }));
  return {
    deps: {
      tablesDB: { listRows, createRow } as unknown as Parameters<
        typeof provisionProfile
      >[0]["tablesDB"],
      databaseId: "test_db",
      tableId: "test_profiles_id",
    },
    listRows,
    createRow,
  };
}

describe("provisionProfile", () => {
  it("creates a profile with owner-only row permissions when missing", async () => {
    const { deps, listRows, createRow } = makeDeps(0);
    const created = await provisionProfile(deps, USER_ID);
    expect(created).toBe(true);
    expect(listRows).toHaveBeenCalledTimes(1);
    const listCall = listRows.mock.calls[0][0] as { queries: string[] };
    expect(listCall.queries).toEqual([
      Query.equal("user_id", USER_ID),
      Query.limit(1),
    ]);
    expect(createRow).toHaveBeenCalledTimes(1);
    const call = createRow.mock.calls[0][0] as {
      rowId: string;
      data: { user_id: string };
      permissions: string[];
    };
    expect(call.rowId).toBe(USER_ID);
    expect(call.data.user_id).toBe(USER_ID);
    expect(call.permissions).toEqual([
      `read("user:${USER_ID}")`,
      `update("user:${USER_ID}")`,
      `delete("user:${USER_ID}")`,
    ]);
  });

  it("is idempotent when the profile already exists", async () => {
    const { deps, createRow } = makeDeps(1);
    const created = await provisionProfile(deps, USER_ID);
    expect(created).toBe(false);
    expect(createRow).toHaveBeenCalledTimes(0);
  });

  it("propagates creation errors instead of swallowing them", async () => {
    const { deps, createRow } = makeDeps(0);
    createRow.mockImplementation(async () => {
      throw new Error("Provisioning failed");
    });
    await expect(provisionProfile(deps, USER_ID)).rejects.toThrow(
      "Provisioning failed",
    );
  });
});
