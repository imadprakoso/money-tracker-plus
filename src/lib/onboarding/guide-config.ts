import type { PwaInstallPlatform } from "@/lib/pwa/install";
import type {
  DeviceOfflineState,
  DeviceTrustEvaluation,
} from "@/lib/offline/types";

export type GuideTopicId =
  | "install"
  | "quick-capture"
  | "share-target"
  | "offline"
  | "apple-shortcuts";

export type OfflineReadinessState =
  | "not_enabled"
  | "preparing"
  | "ready"
  | "connection_required";

export interface OfflineReadinessInfo {
  state: OfflineReadinessState;
  label: string;
  tone: "ready" | "warning" | "muted";
}

export interface GuideEntryMeta {
  id: GuideTopicId;
  title: string;
  subtitle: string;
}

export const LAUNCH_PREFERENCE_CHANGED_EVENT = "duitplus-launch-pref-changed";

export function deriveOfflineReadiness(params: {
  deviceState: Pick<DeviceOfflineState, "enabled"> | null;
  trustStatus: DeviceTrustEvaluation["status"];
  onlineHint: boolean;
  busy?: boolean;
}): OfflineReadinessInfo {
  if (params.busy) {
    return {
      state: "preparing",
      label: "Menyiapkan",
      tone: "muted",
    };
  }
  if (params.trustStatus === "allowed") {
    return {
      state: "ready",
      label: "Siap digunakan offline",
      tone: "ready",
    };
  }
  if (Boolean(params.deviceState?.enabled) || !params.onlineHint) {
    return {
      state: "connection_required",
      label: "Perlu koneksi internet",
      tone: "warning",
    };
  }
  return {
    state: "not_enabled",
    label: "Belum aktif",
    tone: "muted",
  };
}

export function getVisibleGuideEntries(params: {
  platform: PwaInstallPlatform;
  isStandalone: boolean;
  isInstalled: boolean;
}): GuideEntryMeta[] {
  const entries: GuideEntryMeta[] = [];

  if (!params.isStandalone && !params.isInstalled) {
    entries.push({
      id: "install",
      title: "Instal Aplikasi",
      subtitle: "Pasang di layar utama",
    });
  }

  entries.push({
    id: "quick-capture",
    title: "Catat Cepat",
    subtitle: "Pintasan & halaman awal",
  });

  if (params.platform !== "ios-safari") {
    entries.push({
      id: "share-target",
      title: "Bagikan Struk",
      subtitle: "Kirim foto dari galeri",
    });
  }

  entries.push({
    id: "offline",
    title: "Pencatatan Offline",
    subtitle: "Catat tanpa internet",
  });

  if (
    params.platform !== "android-chrome" &&
    params.platform !== "android-samsung"
  ) {
    entries.push({
      id: "apple-shortcuts",
      title: "Apple Shortcuts",
      subtitle: "Catat cepat di iPhone",
    });
  }

  return entries;
}

export function getInstallGuideSteps(platform: PwaInstallPlatform): string[] {
  switch (platform) {
    case "android-chrome":
      return [
        "Buka menu browser (⋮).",
        "Pilih Instal aplikasi.",
        "Buka DuitPlus dari layar utama.",
      ];
    case "android-samsung":
      return [
        "Buka menu Samsung Internet (≡).",
        "Pilih Tambahkan halaman ke Layar depan.",
        "Buka DuitPlus dari layar utama.",
      ];
    case "ios-safari":
      return [
        "Ketuk Bagikan di Safari.",
        "Pilih Tambah ke Layar Utama.",
        "Buka DuitPlus.",
      ];
    case "desktop":
    case "other":
    default:
      return [
        "Klik ikon instal di bilah alamat atau menu browser.",
        "Pilih Instal DuitPlus.",
        "Buka DuitPlus dari aplikasi Anda.",
      ];
  }
}

export function getInstallGuideTabFromPlatform(
  platform: PwaInstallPlatform
): "android" | "iphone" | "desktop" {
  if (platform === "ios-safari") return "iphone";
  if (platform === "android-chrome" || platform === "android-samsung") {
    return "android";
  }
  return "desktop";
}
