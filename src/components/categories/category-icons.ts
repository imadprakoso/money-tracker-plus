import {
  Banknote,
  Bike,
  BookOpen,
  BriefcaseBusiness,
  Bus,
  CarFront,
  CircleEllipsis,
  Clapperboard,
  Coffee,
  CreditCard,
  Dumbbell,
  Fuel,
  GraduationCap,
  HandHeart,
  HeartPulse,
  House,
  LampDesk,
  Landmark,
  Music,
  Palmtree,
  PawPrint,
  Phone,
  PiggyBank,
  Plane,
  ReceiptText,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  TrainFront,
  Trophy,
  Utensils,
  Wallet,
  Wifi,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { AccountType } from "@/domain/types";
import {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  isCanonicalIconId,
  isCanonicalPaletteColor,
  type CanonicalIconId,
  type PaletteColor,
} from "@/lib/visual-catalog";

export {
  CANONICAL_ICON_IDS,
  CANONICAL_PALETTE_COLORS,
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  isCanonicalIconId,
  isCanonicalPaletteColor,
  type CanonicalIconId,
  type PaletteColor,
};

export const CATEGORY_ICON_MAP: Record<
  CanonicalIconId,
  { icon: LucideIcon; defaultColor: PaletteColor; labelId: string }
> = {
  Tabungan: { icon: PiggyBank, defaultColor: "ochre", labelId: "Tabungan" },
  Belanja: { icon: ShoppingBag, defaultColor: "berry", labelId: "Belanja" },
  Makanan: { icon: Utensils, defaultColor: "ochre", labelId: "Makanan" },
  Rumah: { icon: House, defaultColor: "primary", labelId: "Rumah" },
  Transportasi: { icon: CarFront, defaultColor: "azure", labelId: "Transportasi" },
  Peralatan: { icon: LampDesk, defaultColor: "ochre", labelId: "Peralatan" },
  Kopi: { icon: Coffee, defaultColor: "ochre", labelId: "Kopi" },
  Hadiah: { icon: Trophy, defaultColor: "ochre", labelId: "Hadiah" },
  Pekerjaan: { icon: BriefcaseBusiness, defaultColor: "azure", labelId: "Pekerjaan" },
  Gaji: { icon: Banknote, defaultColor: "pine", labelId: "Gaji" },
  Lainnya: { icon: CircleEllipsis, defaultColor: "primary", labelId: "Lainnya" },
  Kesehatan: { icon: HeartPulse, defaultColor: "berry", labelId: "Kesehatan" },
  Tagihan: { icon: ReceiptText, defaultColor: "primary", labelId: "Tagihan" },
  Pesawat: { icon: Plane, defaultColor: "azure", labelId: "Pesawat" },
  Buku: { icon: BookOpen, defaultColor: "iris", labelId: "Buku" },
  Pendidikan: { icon: GraduationCap, defaultColor: "iris", labelId: "Pendidikan" },
  Hewan: { icon: PawPrint, defaultColor: "ochre", labelId: "Hewan" },
  Musik: { icon: Music, defaultColor: "iris", labelId: "Musik" },
  Telepon: { icon: Phone, defaultColor: "azure", labelId: "Telepon" },
  Bus: { icon: Bus, defaultColor: "azure", labelId: "Bus" },
  Internet: { icon: Wifi, defaultColor: "azure", labelId: "Internet" },
  Olahraga: { icon: Dumbbell, defaultColor: "pine", labelId: "Olahraga" },
  Pakaian: { icon: Shirt, defaultColor: "berry", labelId: "Pakaian" },
  Bensin: { icon: Fuel, defaultColor: "ochre", labelId: "Bensin" },
  Kereta: { icon: TrainFront, defaultColor: "azure", labelId: "Kereta" },
  Sepeda: { icon: Bike, defaultColor: "pine", labelId: "Sepeda" },
  Film: { icon: Clapperboard, defaultColor: "iris", labelId: "Film" },
  Listrik: { icon: Zap, defaultColor: "ochre", labelId: "Listrik" },
  Liburan: { icon: Palmtree, defaultColor: "pine", labelId: "Liburan" },
  Asuransi: { icon: ShieldCheck, defaultColor: "pine", labelId: "Asuransi" },
  Donasi: { icon: HandHeart, defaultColor: "berry", labelId: "Donasi" },
};

export const CATEGORY_PALETTE: { id: PaletteColor; labelId: string }[] = [
  { id: "primary", labelId: "Grafit" },
  { id: "azure", labelId: "Biru" },
  { id: "iris", labelId: "Ungu" },
  { id: "ochre", labelId: "Emas" },
  { id: "pine", labelId: "Hijau" },
  { id: "berry", labelId: "Mawar" },
];

export const CATEGORY_ICON_IDS = Object.keys(CATEGORY_ICON_MAP) as CanonicalIconId[];

const LEGACY_ICON_ALIASES: Record<string, string> = {
  utensils: "Makanan",
  coffee: "Kopi",
  car: "Transportasi",
  "shopping-bag": "Belanja",
  receipt: "Tagihan",
  film: "Film",
  "heart-pulse": "Kesehatan",
  briefcase: "Gaji",
  sparkles: "Hadiah",
  tag: "Lainnya",
  home: "Rumah",
  plane: "Pesawat",
};

export function resolveCategoryVisual(
  iconName?: string | null,
  colorName?: string | null,
  categoryName?: string | null
): { iconKey: CanonicalIconId; icon: LucideIcon; color: PaletteColor } {
  const byIcon: CanonicalIconId | null = isCanonicalIconId(iconName)
    ? iconName
    : iconName && isCanonicalIconId(LEGACY_ICON_ALIASES[iconName.toLowerCase()])
      ? (LEGACY_ICON_ALIASES[iconName.toLowerCase()] as CanonicalIconId)
      : null;

  const byName: CanonicalIconId | null = isCanonicalIconId(categoryName)
    ? categoryName
    : null;

  const iconKey: CanonicalIconId = byIcon ?? byName ?? "Lainnya";
  const def = CATEGORY_ICON_MAP[iconKey] ?? CATEGORY_ICON_MAP.Lainnya;

  const color: PaletteColor = isCanonicalPaletteColor(colorName)
    ? colorName
    : def.defaultColor;

  return { iconKey, icon: def.icon, color };
}

export function resolveTargetVisual(
  iconName?: string | null,
  colorName?: string | null
): { iconKey: CanonicalIconId; icon: LucideIcon; color: PaletteColor } {
  const iconKey: CanonicalIconId = isCanonicalIconId(iconName)
    ? iconName
    : DEFAULT_TARGET_ICON;
  const def = CATEGORY_ICON_MAP[iconKey] ?? CATEGORY_ICON_MAP[DEFAULT_TARGET_ICON];
  const color: PaletteColor = isCanonicalPaletteColor(colorName)
    ? colorName
    : DEFAULT_TARGET_COLOR;

  return { iconKey, icon: def.icon, color };
}

export function resolveAccountVisual(type: AccountType): {
  icon: LucideIcon;
  color: PaletteColor;
  labelId: string;
} {
  switch (type) {
    case "bank":
      return { icon: Landmark, color: "primary", labelId: "Bank" };
    case "ewallet":
      return { icon: Wallet, color: "iris", labelId: "Dompet digital" };
    case "savings":
      return { icon: PiggyBank, color: "ochre", labelId: "Tabungan" };
    case "credit_card":
      return { icon: CreditCard, color: "berry", labelId: "Kartu kredit" };
    case "cash":
      return { icon: Banknote, color: "pine", labelId: "Tunai" };
    default:
      return { icon: Wallet, color: "primary", labelId: "Lainnya" };
  }
}
