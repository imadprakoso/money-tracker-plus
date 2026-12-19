export const CANONICAL_PALETTE_COLORS = [
  "primary",
  "azure",
  "iris",
  "ochre",
  "pine",
  "berry",
] as const;

export type PaletteColor = (typeof CANONICAL_PALETTE_COLORS)[number];

const CANONICAL_PALETTE_SET = new Set<string>(CANONICAL_PALETTE_COLORS);

export function isCanonicalPaletteColor(value: unknown): value is PaletteColor {
  return typeof value === "string" && CANONICAL_PALETTE_SET.has(value);
}
