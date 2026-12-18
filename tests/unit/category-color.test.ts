import { describe, expect, it } from "vitest";
import {
  CATEGORY_PALETTE,
  resolveCategoryVisual,
} from "@/components/categories/category-icons";
import {
  CANONICAL_PALETTE_COLORS,
  isCanonicalPaletteColor,
} from "@/lib/category-palette";

describe("Category palette color resolution & token validation", () => {
  it("exposes exact canonical palette tokens", () => {
    expect(CANONICAL_PALETTE_COLORS).toEqual([
      "primary",
      "azure",
      "iris",
      "ochre",
      "pine",
      "berry",
    ]);
    expect(CATEGORY_PALETTE.map((p) => p.id)).toEqual(CANONICAL_PALETTE_COLORS);
  });

  it("rejects raw CSS colors, hex strings, and malformed values", () => {
    expect(isCanonicalPaletteColor("azure")).toBe(true);
    expect(isCanonicalPaletteColor("pine")).toBe(true);
    expect(isCanonicalPaletteColor("red")).toBe(false);
    expect(isCanonicalPaletteColor("#123456")).toBe(false);
    expect(isCanonicalPaletteColor("#334155")).toBe(false);
    expect(isCanonicalPaletteColor("rgb(1, 2, 3)")).toBe(false);
    expect(isCanonicalPaletteColor("var(--expense)")).toBe(false);
    expect(isCanonicalPaletteColor("pine; color: red")).toBe(false);
    expect(isCanonicalPaletteColor("")).toBe(false);
    expect(isCanonicalPaletteColor(null)).toBe(false);
  });

  it("preserves every saved canonical palette color token regardless of icon or name", () => {
    for (const token of CANONICAL_PALETTE_COLORS) {
      const visual = resolveCategoryVisual("Belanja", token, "Belanja");
      expect(visual.color).toBe(token);
      expect(visual.iconKey).toBe("Belanja");
    }
  });

  it("preserves color when icon changes and preserves icon when color changes", () => {
    const withNewIcon = resolveCategoryVisual("Pesawat", "berry", "Custom");
    expect(withNewIcon.iconKey).toBe("Pesawat");
    expect(withNewIcon.color).toBe("berry");

    const withNewColor = resolveCategoryVisual("Pesawat", "pine", "Custom");
    expect(withNewColor.iconKey).toBe("Pesawat");
    expect(withNewColor.color).toBe("pine");
  });

  it("falls back to icon default palette color only when stored color is empty, null, or legacy hex", () => {
    expect(resolveCategoryVisual("Belanja", "", "Belanja").color).toBe("berry");
    expect(resolveCategoryVisual("Belanja", null, "Belanja").color).toBe("berry");
    expect(resolveCategoryVisual("Makanan", "#334155", "Makanan").color).toBe("ochre");
    expect(resolveCategoryVisual("Gaji", "invalid-css", "Gaji").color).toBe("pine");
  });
});
