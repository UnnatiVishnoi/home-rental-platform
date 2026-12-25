import defaultImage from "@/assets/property-1.jpg";
import {
  properties as mockProperties,
  getProperty as mockGetProperty,
  type Property,
} from "./properties";

export type { Property };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSupabaseConfigured(): boolean {
  const url =
    import.meta.env.VITE_SUPABASE_URL ||
    (typeof process !== "undefined" ? process.env.SUPABASE_URL : undefined);
  const key =
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    (typeof process !== "undefined"
      ? process.env.SUPABASE_PUBLISHABLE_KEY
      : undefined);
  return Boolean(url && key);
}

type PropertyRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  city: string;
  address: string | null;
  price: number;
  bedrooms: number | null;
  bathrooms: number | null;
  area_sqft: number | null;
  type: string;
  status: string;
  is_featured: boolean;
  cover_image_url: string | null;
  images: unknown;
  amenities: unknown;
};

const TYPE_MAP: Record<string, Property["type"]> = {
  villa: "Villa",
  penthouse: "Penthouse",
  apartment: "Apartment",
  heritage: "Heritage",
  townhouse: "Townhouse",
  plot: "Villa",
  commercial: "Apartment",
};

function mapRow(row: PropertyRow): Property {
  const images = Array.isArray(row.images)
    ? row.images.filter((i): i is string => typeof i === "string")
    : [];
  const amenities = Array.isArray(row.amenities)
    ? row.amenities.filter((a): a is string => typeof a === "string")
    : [];
  return {
    id: row.slug,
    uuid: row.id,
    title: row.title,
    location: row.address ?? row.city,
    city: row.city,
    price: row.price / 1e7,
    beds: row.bedrooms ?? 0,
    baths: row.bathrooms ?? 0,
    area: row.area_sqft ?? 0,
    type: TYPE_MAP[row.type] ?? "Apartment",
    image: row.cover_image_url ?? images[0] ?? defaultImage,
    featured: row.is_featured,
    amenities,
    description: row.description ?? "",
  };
}

/** Resolve a URL slug (or an existing UUID) to the UUID required by favorites/inquiries. */
async function resolvePropertyUuid(idOrSlug: string): Promise<string | null> {
  if (UUID_RE.test(idOrSlug)) return idOrSlug;
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase
    .from("properties")
    .select("id")
    .eq("slug", idOrSlug)
    .maybeSingle();
  return error || !data ? null : data.id;
}

export async function getProperties(): Promise<Property[]> {
  if (!isSupabaseConfigured()) return mockProperties;
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("status", "published");
  if (error || !data || data.length === 0) return mockProperties;
  return data.map((row) => mapRow(row as unknown as PropertyRow));
}

export async function getProperty(id: string): Promise<Property | undefined> {
  if (!isSupabaseConfigured()) return mockGetProperty(id);
  const { supabase } = await import("@/integrations/supabase/client");
  const query = supabase.from("properties").select("*");
  const { data, error } = UUID_RE.test(id)
    ? await query.eq("id", id).maybeSingle()
    : await query.eq("slug", id).maybeSingle();
  if (error || !data) return mockGetProperty(id);
  return mapRow(data as unknown as PropertyRow);
}

export async function toggleFavorite(
  propertyId: string,
  userId?: string,
): Promise<{ ok: boolean; added: boolean }> {
  if (!isSupabaseConfigured() || !userId) {
    return { ok: false, added: false };
  }
  const uuid = await resolvePropertyUuid(propertyId);
  if (!uuid) return { ok: false, added: false };

  const { supabase } = await import("@/integrations/supabase/client");
  const { data: existing } = await supabase
    .from("favorites")
    .select("id")
    .eq("property_id", uuid)
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from("favorites")
      .delete()
      .eq("id", existing.id);
    return { ok: !error, added: false };
  }
  const { error } = await supabase.from("favorites").insert({
    property_id: uuid,
    user_id: userId,
  });
  if (error) return { ok: false, added: false };
  return { ok: true, added: true };
}

export async function addInquiry(input: {
  property_id: string;
  user_id?: string;
  message: string;
  contact_phone?: string;
}): Promise<{ ok: boolean }> {
  if (!isSupabaseConfigured() || !input.user_id) {
    return { ok: false };
  }
  const uuid = await resolvePropertyUuid(input.property_id);
  if (!uuid) return { ok: false };

  const { supabase } = await import("@/integrations/supabase/client");
  const { error } = await supabase.from("inquiries").insert({
    property_id: uuid,
    user_id: input.user_id,
    message: input.message,
    contact_phone: input.contact_phone ?? null,
  });
  return { ok: !error };
}
