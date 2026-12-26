import type { Property } from "./properties";

export interface PropertyFilters {
  query: string;
  city: string;
  type: string;
}

const PROPERTY_TYPES = [
  "All",
  "Villa",
  "Apartment",
  "Penthouse",
  "Townhouse",
  "Heritage",
];

export function getCityOptions(properties: Property[]): string[] {
  return ["All", ...Array.from(new Set(properties.map((p) => p.city)))];
}

export function getTypeOptions(): string[] {
  return [...PROPERTY_TYPES];
}

export function filterProperties(
  properties: Property[],
  filters: PropertyFilters,
): Property[] {
  const query = filters.query.trim().toLowerCase();
  return properties.filter((p) => {
    if (filters.type !== "All" && p.type !== filters.type) return false;
    if (filters.city !== "All" && p.city !== filters.city) return false;
    if (
      query &&
      !`${p.title} ${p.location} ${p.city}`.toLowerCase().includes(query)
    ) {
      return false;
    }
    return true;
  });
}
