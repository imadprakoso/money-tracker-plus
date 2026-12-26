export const OFFICIAL_APPLE_SHORTCUT_URL =
  "https://www.icloud.com/shortcuts/c492ec6c5026449b941ffbdbab3e2852";

export const OFFICIAL_APPLE_SHORTCUT_VERSION = "v1.1";

export const OFFICIAL_APPLE_SHORTCUT_NAME = "Money Tracker+ Public v1.1";

export const DEFAULT_SHORTCUT_TOKEN_LABEL = "iPhone Shortcut";

export const OFFICIAL_SHORTCUT_CAPABILITIES = [
  "Pemasukan & pengeluaran manual",
  "Transfer dinamis antar akun",
  "Sinkronisasi akun otomatis",
  "Sinkronisasi kategori otomatis",
  "Label akun & kategori yang rapi",
  "Pindai struk kamera",
  "Unggah foto galeri",
  "Integrasi Share Sheet",
  "Autentikasi Token Personal",
  "Mendukung banyak pengguna",
  "Masuk ke Tinjau Draf",
] as const;

export const OFFICIAL_SHORTCUT_INSTALL_STEPS = [
  "Masuk ke akun Money Tracker+ Anda.",
  "Buat atau salin Token Personal di Pengaturan → Integrasi & AI → Apple Shortcuts.",
  "Unduh Money Tracker+ Public v1.1 melalui tombol Dapatkan Apple Shortcut.",
  "Buka shortcut tersebut di aplikasi Apple Shortcuts.",
  "Tempel Token Personal Anda (tanpa awalan Bearer) saat diminta, jika shortcut yang diimpor menyediakan pertanyaan pengaturan tersebut.",
  "Selesaikan proses pemasangan shortcut.",
  "Jalankan shortcut, lengkapi izin Apple yang diperlukan, lalu coba satu transaksi uji.",
  "Tinjau transaksi yang masuk pada bagian Tinjau Draf di Money Tracker+.",
] as const;

export const OFFICIAL_SHORTCUT_RELEASE_NOTES = {
  version: OFFICIAL_APPLE_SHORTCUT_VERSION,
  releaseDate: "25 Desember 2026",
  title: "Akun, Kategori & Transfer Dinamis",
  changes: [
    "Menambahkan pemilihan akun secara dinamis.",
    "Menambahkan pemilihan kategori pemasukan dan pengeluaran secara dinamis.",
    "Menambahkan transfer dinamis antar akun yang berbeda.",
    "Menyempurnakan tampilan nama akun dan kategori agar lebih mudah dibaca.",
    "Mempertahankan alur kamera, galeri, dan Share Sheet.",
    "Memverifikasi autentikasi multi-pengguna.",
    "Menyaring dan membersihkan distribusi master publik.",
  ] as const,
} as const;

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
