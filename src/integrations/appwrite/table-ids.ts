// src/integrations/appwrite/table-ids.ts
// Resolve Appwrite table IDs by name: manually created tables have generated IDs
// (e.g. properties -> 6b2e7b57003d8b534921), while later tables use their name.

import { Query } from "node-appwrite";

const cache = new Map<string, string>();

interface TableLister {
  listTables(params: {
    databaseId: string;
    queries?: string[];
  }): Promise<{ tables: Array<{ $id: string; name: string }> }>;
}

export async function resolveTableId(
  tablesDB: TableLister,
  databaseId: string,
  name: string,
): Promise<string> {
  const key = `${databaseId}:${name}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const res = await tablesDB.listTables({
    databaseId,
    queries: [Query.limit(100)],
  });
  const found = res.tables.find((t) => t.name === name);
  const id = found?.$id ?? name;
  cache.set(key, id);
  return id;
}

export function clearTableIdCache(): void {
  cache.clear();
}
