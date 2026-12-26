// src/integrations/appwrite/__tests__/price.test.ts
//
// Price conversion tests for Appwrite migration.
// Verifies INR <-> crores conversion preserves decimal precision.
// No Appwrite connection required.

/// <reference types="bun" />

import { describe, it, expect } from "bun:test";

import {
  inrToCrores,
  croresToInr,
  mapSupabasePriceToAppwrite,
  mapAppwritePriceToFrontend,
} from "../types";

describe("price unit conversion", () => {
  describe("inrToCrores", () => {
    it("converts raw INR to crores", () => {
      expect(inrToCrores(18500000)).toBe(1.85);
    });

    it("converts zero INR to zero crores", () => {
      expect(inrToCrores(0)).toBe(0);
    });

    it("converts large INR values preserving precision", () => {
      expect(inrToCrores(226000000)).toBe(22.6);
    });

    it("preserves decimal precision without rounding", () => {
      // 18,500,001 INR = 1.8500001 crores — no silent rounding
      expect(inrToCrores(18500001)).toBe(1.8500001);
    });

    it("handles fractional INR values", () => {
      expect(inrToCrores(18500000.5)).toBeCloseTo(1.85000005, 7);
    });

    it("returns null for null input", () => {
      expect(mapSupabasePriceToAppwrite(null)).toBeNull();
    });

    it("returns null for undefined input", () => {
      expect(
        mapSupabasePriceToAppwrite(undefined as unknown as number),
      ).toBeNull();
    });
  });

  describe("croresToInr", () => {
    it("converts crores to raw INR", () => {
      expect(croresToInr(1.85)).toBe(18500000);
    });

    it("converts zero crores to zero INR", () => {
      expect(croresToInr(0)).toBe(0);
    });

    it("preserves decimal precision in reverse conversion", () => {
      expect(croresToInr(1.8500001)).toBe(18500001);
    });
  });

  describe("mapSupabasePriceToAppwrite", () => {
    it("maps Supabase raw INR to Appwrite crores", () => {
      // Supabase stores 18500000 (raw INR) → Appwrite stores 1.85 (crores)
      expect(mapSupabasePriceToAppwrite(18500000)).toBe(1.85);
    });

    it("returns null for null input", () => {
      expect(mapSupabasePriceToAppwrite(null)).toBeNull();
    });
  });

  describe("mapAppwritePriceToFrontend", () => {
    it("maps Appwrite crores to frontend crores (no-op, same unit)", () => {
      expect(mapAppwritePriceToFrontend(1.85)).toBe(1.85);
    });

    it("returns null for null input", () => {
      expect(mapAppwritePriceToFrontend(null)).toBeNull();
    });
  });

  describe("round-trip precision", () => {
    it("preserves value through INR -> crores -> INR round-trip", () => {
      const original = 18500000;
      const roundTrip = croresToInr(inrToCrores(original));
      expect(roundTrip).toBe(original);
    });

    it("preserves value through crores -> INR -> crores round-trip", () => {
      const original = 1.85;
      const roundTrip = inrToCrores(croresToInr(original));
      expect(roundTrip).toBe(original);
    });
  });
});
