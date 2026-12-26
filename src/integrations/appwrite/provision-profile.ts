// Idempotent server-side profile provisioning.
// Uses the server API key (no table permission changes) and owner-only row
// permissions; errors are propagated, never swallowed.

import { Permission, Query, Role, type TablesDB } from "node-appwrite";

export interface ProfileProvisionDeps {
  tablesDB: TablesDB;
  databaseId: string;
  tableId: string;
}

export async function provisionProfile(
  deps: ProfileProvisionDeps,
  userId: string,
): Promise<boolean> {
  const { tablesDB, databaseId, tableId } = deps;
  const existing = await tablesDB.listRows({
    databaseId,
    tableId,
    queries: [Query.equal("user_id", userId), Query.limit(1)],
    total: true,
  });
  if (existing.total > 0) return false; // idempotent: already exists

  await tablesDB.createRow({
    databaseId,
    tableId,
    rowId: userId,
    data: { user_id: userId },
    permissions: [
      Permission.read(Role.user(userId)),
      Permission.update(Role.user(userId)),
      Permission.delete(Role.user(userId)),
    ],
  });
  return true;
}
