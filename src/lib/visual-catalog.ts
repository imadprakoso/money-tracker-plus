import {
  CANONICAL_PALETTE_COLORS,
  isCanonicalPaletteColor,
  type PaletteColor,
} from "@/lib/category-palette";

export { CANONICAL_PALETTE_COLORS, isCanonicalPaletteColor, type PaletteColor };

export const CANONICAL_ICON_IDS = [
  "Tabungan",
  "Belanja",
  "Makanan",
  "Rumah",
  "Transportasi",
  "Peralatan",
  "Kopi",
  "Hadiah",
  "Pekerjaan",
  "Gaji",
  "Lainnya",
  "Kesehatan",
  "Tagihan",
  "Pesawat",
  "Buku",
  "Pendidikan",
  "Hewan",
  "Musik",
  "Telepon",
  "Bus",
  "Internet",
  "Olahraga",
  "Pakaian",
  "Bensin",
  "Kereta",
  "Sepeda",
  "Film",
  "Listrik",
  "Liburan",
  "Asuransi",
  "Donasi",
] as const;

export type CanonicalIconId = (typeof CANONICAL_ICON_IDS)[number];

const CANONICAL_ICON_SET = new Set<string>(CANONICAL_ICON_IDS);

export const DEFAULT_TARGET_ICON: CanonicalIconId = "Tabungan";
export const DEFAULT_TARGET_COLOR: PaletteColor = "ochre";

export function isCanonicalIconId(value: unknown): value is CanonicalIconId {
  return typeof value === "string" && CANONICAL_ICON_SET.has(value);
}
