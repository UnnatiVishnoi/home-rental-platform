// src/integrations/appwrite/config.ts
//
// Appwrite configuration helper. Mirrors src/lib/db.ts isSupabaseConfigured().
//
// Returns true when Appwrite env vars are present. Client-side reads
// VITE_* variables; server-side reads process.env. Neither exposes the API key.

export function isAppwriteConfigured(): boolean {
  const endpoint =
    import.meta.env.VITE_APPWRITE_ENDPOINT ??
    (typeof process !== "undefined"
      ? process.env.APPWRITE_ENDPOINT
      : undefined);
  const projectId =
    import.meta.env.VITE_APPWRITE_PROJECT_ID ??
    (typeof process !== "undefined"
      ? process.env.APPWRITE_PROJECT_ID
      : undefined);
  const databaseId =
    import.meta.env.VITE_APPWRITE_DATABASE_ID ??
    (typeof process !== "undefined"
      ? process.env.APPWRITE_DATABASE_ID
      : undefined);
  return Boolean(endpoint && projectId && databaseId);
}

export function isAppwriteServerConfigured(): boolean {
  const endpoint = process.env.APPWRITE_ENDPOINT;
  const projectId = process.env.APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;
  const databaseId = process.env.APPWRITE_DATABASE_ID;
  return Boolean(endpoint && projectId && apiKey && databaseId);
}
