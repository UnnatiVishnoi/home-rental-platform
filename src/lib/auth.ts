import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "./db";

// The Supabase browser client persists sessions in localStorage by default,
// which the server cannot see during SSR. We mirror the access token into a
// cookie after sign-in so SSR route loaders can validate the same session.
export const ACCESS_TOKEN_COOKIE = "mmn_access_token";

function readClientCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : undefined;
}

export function setAccessTokenCookie(token: string | null) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = token
    ? `${ACCESS_TOKEN_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=3600; SameSite=Lax${secure}`
    : `${ACCESS_TOKEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}

const getAccessToken = createIsomorphicFn()
  .server(() => getCookie(ACCESS_TOKEN_COOKIE))
  .client(() => readClientCookie(ACCESS_TOKEN_COOKIE));

/** Returns the authenticated Supabase user, or null when unauthenticated/unconfigured. */
export async function getAuthenticatedUser() {
  if (!isSupabaseConfigured()) return null;

  const token = getAccessToken();
  const { data, error } = token
    ? await supabase.auth.getUser(token)
    : await supabase.auth.getUser();

  if (error || !data.user) {
    if (typeof window !== "undefined") setAccessTokenCookie(null);
    return null;
  }

  if (typeof window !== "undefined") {
    const { data: sessionData } = await supabase.auth.getSession();
    setAccessTokenCookie(sessionData.session?.access_token ?? null);
  }
  return data.user;
}

/** Checks whether the given user has the admin role (RLS allows reading own roles). */
export async function isAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  return !error && data?.role === "admin";
}
