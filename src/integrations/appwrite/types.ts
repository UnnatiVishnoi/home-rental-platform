/**
 * src/integrations/appwrite/types.ts
 *
 * TypeScript types for Appwrite TablesDB tables/rows.
 * Mirrors the Supabase schema (supabase/migrations/) with Appwrite-specific
 * system fields ($id, $createdAt, $updatedAt, $permissions) and custom columns
 * for preserving legacy Supabase timestamps.
 *
 * System fields ($id, $createdAt, $updatedAt, $permissions) are auto-managed by
 * Appwrite and are never declared as custom columns. Custom supabase_* columns
 * preserve original Supabase timestamps that $createdAt/$updatedAt do not.
 */

import type { Models } from "node-appwrite";

/** Frontend Property.type enum values */
export type PropertyType =
  | "Villa"
  | "Apartment"
  | "Penthouse"
  | "Townhouse"
  | "Heritage";

/** Property status enum values */
export type PropertyStatus =
  | "draft"
  | "published"
  | "sold"
  | "rented"
  | "archived";

/** User role enum values */
export type AppRole = "admin" | "agent" | "user";

/** Inquiry status values */
export type InquiryStatus =
  | "new"
  | "contacted"
  | "scheduled"
  | "closed"
  | "cancelled";

/** Base Appwrite row system fields required by the Models.Row constraint */
export type AppwriteRowBase = {
  $id: string;
  $sequence: string;
  $tableId: string;
  $databaseId: string;
  $createdAt: string;
  $updatedAt: string;
  $permissions: string[];
};

export type AppwritePropertyRow = AppwriteRowBase & {
  slug: string;
  title: string;
  address: string | null;
  city: string;
  price_decimal: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  area_sqft: number | null;
  type: PropertyType;
  cover_image_url: string | null;
  images: string[] | null;
  amenities: string[] | null;
  is_featured: boolean | null;
  status: PropertyStatus;
  agent_id: string;
  supabase_created_at: string | null;
  supabase_updated_at: string | null;
};

export type AppwriteProfileRow = AppwriteRowBase & {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  bio: string | null;
  supabase_created_at: string | null;
  supabase_updated_at: string | null;
};

export type AppwriteUserRoleRow = AppwriteRowBase & {
  user_id: string;
  role: AppRole;
};

export type AppwriteFavoriteRow = AppwriteRowBase & {
  user_id: string;
  property_id: string;
  supabase_created_at: string | null;
};

export type AppwriteInquiryRow = AppwriteRowBase & {
  property_id: string;
  user_id: string;
  message: string;
  contact_phone: string | null;
  status: InquiryStatus | null;
  supabase_created_at: string | null;
  supabase_updated_at: string | null;
};

/** Table ID constants matching Appwrite console table IDs */
export const TABLE_IDS = {
  profiles: "profiles",
  properties: "properties",
  user_roles: "user_roles",
  favorites: "favorites",
  inquiries: "inquiries",
} as const;

/** Column key constants for the properties table */
export const PROPERTY_COLUMNS = {
  slug: "slug",
  title: "title",
  address: "address",
  city: "city",
  price_decimal: "price_decimal",
  bedrooms: "bedrooms",
  bathrooms: "bathrooms",
  area_sqft: "area_sqft",
  type: "type",
  cover_image_url: "cover_image_url",
  images: "images",
  amenities: "amenities",
  is_featured: "is_featured",
  status: "status",
  agent_id: "agent_id",
  supabase_created_at: "supabase_created_at",
  supabase_updated_at: "supabase_updated_at",
} as const;

/** Column key constants for the profiles table */
export const PROFILE_COLUMNS = {
  user_id: "user_id",
  full_name: "full_name",
  avatar_url: "avatar_url",
  phone: "phone",
  bio: "bio",
  supabase_created_at: "supabase_created_at",
  supabase_updated_at: "supabase_updated_at",
} as const;

/** Column key constants for the user_roles table */
export const USER_ROLE_COLUMNS = {
  user_id: "user_id",
  role: "role",
} as const;

/** Column key constants for the favorites table */
export const FAVORITE_COLUMNS = {
  user_id: "user_id",
  property_id: "property_id",
  supabase_created_at: "supabase_created_at",
} as const;

/** Column key constants for the inquiries table */
export const INQUIRY_COLUMNS = {
  property_id: "property_id",
  user_id: "user_id",
  message: "message",
  contact_phone: "contact_phone",
  status: "status",
  supabase_created_at: "supabase_created_at",
  supabase_updated_at: "supabase_updated_at",
} as const;

// ---------------------------------------------------------------------------
// Price unit conversion
//
// Supabase properties.price is NUMERIC(14,2) storing RAW INR (e.g. 18500000
// for ₹1.85 Cr). The frontend Property.price is in CRORES (e.g. 1.85).
// Appwrite properties.price_decimal is a float storing CRORES.
//
// Conversion: raw INR / 1e7 = crores.
// The existing frontend formatINR() (src/lib/properties.ts) expects crores and
// is reused for display — no change to display behavior.
// ---------------------------------------------------------------------------

/** Convert raw INR (Supabase price) to crores (Appwrite price_decimal). */
export function inrToCrores(rawInr: number): number {
  return rawInr / 1e7;
}

/** Convert crores (Appwrite price_decimal / frontend price) to raw INR. */
export function croresToInr(crores: number): number {
  return crores * 1e7;
}

/**
 * Map a Supabase properties.price (raw INR) to Appwrite price_decimal (crores).
 * Preserves decimal precision — no rounding.
 */
export function mapSupabasePriceToAppwrite(
  rawInr: number | null,
): number | null {
  if (rawInr === null || rawInr === undefined) return null;
  return rawInr / 1e7;
}

/**
 * Map an Appwrite price_decimal (crores) to frontend Property.price (crores).
 * No conversion needed — same unit. Included for explicitness and symmetry.
 */
export function mapAppwritePriceToFrontend(
  crores: number | null,
): number | null {
  return crores;
}
