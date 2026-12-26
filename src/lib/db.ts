// src/lib/db.ts — Appwrite TablesDB data layer (replaces Supabase).
// Reads published properties via the browser Web SDK; favorites and inquiries
// go through server functions that validate session, ownership, and references.

import defaultImage from "@/assets/property-1.jpg";
import {
  getBrowserTablesDB,
  getBrowserDatabaseId,
  getBrowserTableId,
  isAppwriteBrowserConfigured,
  Query,
} from "@/integrations/appwrite/browser";
import { addInquiryFn, toggleFavoriteFn } from "@/lib/api/appwrite.functions";
import {
  properties as mockProperties,
  getProperty as mockGetProperty,
  type Property,
} from "./properties";

export type { Property };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAppwriteConfigured(): boolean {
  return isAppwriteBrowserConfigured();
}

const TYPE_MAP: Record<string, Property["type"]> = {
  villa: "Villa",
  penthouse: "Penthouse",
  apartment: "Apartment",
  heritage: "Heritage",
  townhouse: "Townhouse",
  plot: "Villa",
  commercial: "Apartment",
  Villa: "Villa",
  Penthouse: "Penthouse",
  Apartment: "Apartment",
  Heritage: "Heritage",
  Townhouse: "Townhouse",
};

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapRow(row: Record<string, any>): Property {
  const images = asStringArray(row.images);
  const priceCrores =
    typeof row.price_decimal === "number"
      ? row.price_decimal
      : typeof row.price === "number"
        ? row.price / 1e7
        : 0;
  const rawType = String(row.type ?? "");
  return {
    id: typeof row.slug === "string" && row.slug ? row.slug : String(row.$id),
    uuid: String(row.$id),
    title: String(row.title ?? ""),
    location:
      typeof row.address === "string" && row.address
        ? row.address
        : String(row.city ?? ""),
    city: String(row.city ?? ""),
    price: priceCrores,
    beds: Number(row.bedrooms ?? 0),
    baths: Number(row.bathrooms ?? 0),
    area: Number(row.area_sqft ?? 0),
    type: TYPE_MAP[rawType] ?? "Apartment",
    image:
      (typeof row.cover_image_url === "string" && row.cover_image_url) ||
      images[0] ||
      defaultImage,
    featured: Boolean(row.is_featured),
    amenities: asStringArray(row.amenities),
    description: typeof row.description === "string" ? row.description : "",
  };
}

export async function getProperties(): Promise<Property[]> {
  if (!isAppwriteConfigured()) return mockProperties;
  try {
    const tablesDB = getBrowserTablesDB();
    const databaseId = getBrowserDatabaseId();
    const tableId = getBrowserTableId("properties");
    const all: Property[] = [];
    for (let offset = 0; offset < 500; offset += 100) {
      const res = await tablesDB.listRows({
        databaseId,
        tableId,
        queries: [
          Query.equal("status", "published"),
          Query.limit(100),
          Query.offset(offset),
        ],
      });
      for (const row of res.rows) all.push(mapRow(row));
      if (res.rows.length < 100) break;
    }
    return all.length > 0 ? all : mockProperties;
  } catch {
    return mockProperties;
  }
}

export async function getProperty(id: string): Promise<Property | undefined> {
  if (!isAppwriteConfigured()) return mockGetProperty(id);
  try {
    const tablesDB = getBrowserTablesDB();
    const databaseId = getBrowserDatabaseId();
    const tableId = getBrowserTableId("properties");
    if (UUID_RE.test(id)) {
      const row = await tablesDB.getRow({
        databaseId,
        tableId,
        rowId: id,
      });
      return mapRow(row);
    }
    const res = await tablesDB.listRows({
      databaseId,
      tableId,
      queries: [Query.equal("slug", id), Query.limit(1)],
    });
    if (res.rows.length === 0) return mockGetProperty(id);
    return mapRow(res.rows[0]);
  } catch {
    return mockGetProperty(id);
  }
}

export async function toggleFavorite(
  propertyId: string,
  _userId?: string,
): Promise<{ ok: boolean; added: boolean }> {
  if (!isAppwriteConfigured()) return { ok: false, added: false };
  try {
    return await toggleFavoriteFn({ data: propertyId });
  } catch {
    return { ok: false, added: false };
  }
}

export async function addInquiry(input: {
  property_id: string;
  user_id?: string;
  message: string;
  contact_phone?: string;
}): Promise<{ ok: boolean }> {
  if (!isAppwriteConfigured()) return { ok: false };
  try {
    const res = await addInquiryFn({
      data: {
        propertyId: input.property_id,
        message: input.message,
        contactPhone: input.contact_phone,
      },
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}
