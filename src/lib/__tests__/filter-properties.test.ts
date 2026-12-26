// src/lib/__tests__/filter-properties.test.ts
// Tests for property search and city/type filters.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";
import { properties } from "../../lib/properties";
import {
  filterProperties,
  getCityOptions,
  getTypeOptions,
} from "../filter-properties";

const all = { query: "", city: "All", type: "All" };

describe("property search and filters", () => {
  it("returns all sample properties with default filters", () => {
    expect(filterProperties(properties, all)).toHaveLength(properties.length);
  });

  it("filters by city", () => {
    const mumbai = filterProperties(properties, { ...all, city: "Mumbai" });
    expect(mumbai.length).toBeGreaterThan(0);
    expect(mumbai.every((p) => p.city === "Mumbai")).toBe(true);
  });

  it("filters by type", () => {
    const penthouses = filterProperties(properties, {
      ...all,
      type: "Penthouse",
    });
    expect(penthouses.length).toBeGreaterThan(0);
    expect(penthouses.every((p) => p.type === "Penthouse")).toBe(true);
  });

  it("searches title, location and city case-insensitively", () => {
    expect(filterProperties(properties, { ...all, query: "WORLI" })).toEqual(
      properties.filter((p) => p.location.toLowerCase().includes("worli")),
    );
    expect(
      filterProperties(properties, { ...all, query: "skyline" }),
    ).toHaveLength(1);
    expect(
      filterProperties(properties, { ...all, query: "no-such-home" }),
    ).toHaveLength(0);
  });

  it("combines search, city and type filters", () => {
    const result = filterProperties(properties, {
      query: "skyline",
      city: "Mumbai",
      type: "Penthouse",
    });
    expect(result.map((p) => p.id)).toEqual(["skyline-penthouse"]);
    expect(
      filterProperties(properties, {
        query: "skyline",
        city: "Goa",
        type: "Penthouse",
      }),
    ).toHaveLength(0);
  });

  it("builds city and type option lists", () => {
    expect(getCityOptions(properties)[0]).toBe("All");
    expect(getCityOptions(properties)).toContain("Mumbai");
    expect(getTypeOptions()).toContain("Villa");
    expect(getTypeOptions()[0]).toBe("All");
  });
});
