import { describe, it, expect } from "vitest";
import { DICTIONARIES, SUPPORTED_LOCALES } from "../registry";
import { ASSET_CLASSES, LIABILITY_CLASSES } from "@/lib/taxonomy";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

describe("i18n Multi-Language Registry", () => {
  it("maintains 100% key parity across all supported locales", () => {
    const enKeys = flattenKeys(DICTIONARIES.en as unknown as Record<string, unknown>);
    for (const loc of SUPPORTED_LOCALES) {
      const locKeys = flattenKeys(
        DICTIONARIES[loc.code] as unknown as Record<string, unknown>
      );
      expect(locKeys).toEqual(enKeys);
    }
  });

  it("localizes every canonical AssetClass and LiabilityClass in every locale", () => {
    const allClasses = [...ASSET_CLASSES, ...LIABILITY_CLASSES];
    for (const loc of SUPPORTED_LOCALES) {
      for (const code of allClasses) {
        expect(DICTIONARIES[loc.code].assetClasses[code]).toBeTruthy();
      }
    }
  });
});
