import { describe, expect, it } from "vitest";
import { PiggyBank, Plane } from "lucide-react";
import {
  CATEGORY_ICON_MAP,
  resolveCategoryVisual,
  resolveTargetVisual,
} from "@/components/categories/category-icons";
import {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  isCanonicalIconId,
  isCanonicalPaletteColor,
} from "@/lib/visual-catalog";

describe("Slice 1: Canonical Target Visual Resolution & Shared Catalog", () => {
  it("exposes shared allowlisted canonical icon catalog including Tabungan (PiggyBank) and all 30 category icons", () => {
    expect(DEFAULT_TARGET_ICON).toBe("Tabungan");
    expect(DEFAULT_TARGET_COLOR).toBe("ochre");
    expect(CANONICAL_ICON_IDS).toContain("Tabungan");
    expect(CANONICAL_ICON_IDS).toContain("Pesawat");
    expect(CANONICAL_ICON_IDS).toContain("Belanja");
    expect(CANONICAL_ICON_IDS.length).toBe(31);
    expect(Object.keys(CATEGORY_ICON_MAP).sort()).toEqual([...CANONICAL_ICON_IDS].sort());
    expect(isCanonicalIconId("Tabungan")).toBe(true);
    expect(isCanonicalIconId("UnknownIcon")).toBe(false);
    expect(CANONICAL_PALETTE_COLORS).toEqual(["primary", "azure", "iris", "ochre", "pine", "berry"]);
    expect(isCanonicalPaletteColor("azure")).toBe(true);
    expect(isCanonicalPaletteColor("#ff0000")).toBe(false);
  });

  it("resolves valid stored icon and color deterministically", () => {
    const visual = resolveTargetVisual("Pesawat", "azure");
    expect(visual.iconKey).toBe("Pesawat");
    expect(visual.icon).toBe(Plane);
    expect(visual.color).toBe("azure");
  });

  it("falls back to PiggyBank (Tabungan) + ochre for missing, null, or invalid legacy values", () => {
    for (const [icon, color] of [
      [null, null],
      [undefined, undefined],
      ["", ""],
      ["UnknownIcon", "#123456"],
      ["<svg>", "red;color:blue"],
    ] as const) {
      const visual = resolveTargetVisual(icon, color);
      expect(visual.iconKey).toBe("Tabungan");
      expect(visual.icon).toBe(PiggyBank);
      expect(visual.color).toBe("ochre");
    }

    // Valid icon + invalid color -> keeps valid icon, falls back color to ochre
    const partialColor = resolveTargetVisual("Pesawat", "invalid-css");
    expect(partialColor.iconKey).toBe("Pesawat");
    expect(partialColor.icon).toBe(Plane);
    expect(partialColor.color).toBe("ochre");

    // Invalid icon + valid color -> falls back icon to Tabungan, keeps valid color
    const partialIcon = resolveTargetVisual("NoSuchIcon", "pine");
    expect(partialIcon.iconKey).toBe("Tabungan");
    expect(partialIcon.icon).toBe(PiggyBank);
    expect(partialIcon.color).toBe("pine");
  });

  it("preserves existing Category visual resolution parity", () => {
    expect(resolveCategoryVisual("Belanja", "berry", "Belanja").color).toBe("berry");
    expect(resolveCategoryVisual(null, null, "Belanja").color).toBe("berry");
    expect(resolveCategoryVisual(null, null, "Makanan").iconKey).toBe("Makanan");
  });
});
