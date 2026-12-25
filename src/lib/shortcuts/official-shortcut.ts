export const OFFICIAL_APPLE_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/a17ae10469c44a82b90c68514d33ab81";

export const OFFICIAL_APPLE_SHORTCUT_VERSION = "v1.0.0";

export const DEFAULT_SHORTCUT_TOKEN_LABEL = "iPhone Shortcut";

export const OFFICIAL_SHORTCUT_CAPABILITIES = [
  "Pemasukan & pengeluaran manual",
  "Transfer antar akun",
  "Pindai struk kamera",
  "Unggah foto galeri",
  "Integrasi Share Sheet",
] as const;

export const OFFICIAL_SHORTCUT_INSTALL_STEPS = [
  "Buat token personal baru pada Langkah 1.",
  "Salin token tersebut sebelum meninggalkan halaman ini.",
  "Tekan tombol Dapatkan Apple Shortcut untuk membuka tautan iCloud.",
  "Selesaikan proses pemasangan di aplikasi Apple Shortcuts.",
  "Tempel token personal Anda (tanpa awalan Bearer) saat diminta.",
  "Jalankan shortcut untuk mencatat transaksi atau memindai struk.",
  "Tinjau dan konfirmasi draf yang masuk di Money Tracker+.",
] as const;

/**
 * Copy text using the Clipboard API and return true ONLY when copying actually succeeds.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
