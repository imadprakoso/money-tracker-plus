import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public/icons");
const EVIDENCE_DIR_P51 =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-1-evidence";
const EVIDENCE_DIR_P53 =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-3-evidence";

const WALLET_PATHS = `
  <rect width="18" height="18" x="3" y="3" rx="2" />
  <path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2" />
  <path d="M3 11h3c.8 0 1.6.3 2.1.9l1.1.9c1.6 1.6 4.1 1.6 5.7 0l1.1-.9c.5-.5 1.3-.9 2.1-.9H21" />
`;

// Lucide ArrowUpRight, ArrowDownLeft, ArrowLeftRight
const ARROW_UP_RIGHT_PATHS = `
  <path d="M7 7h10v10" />
  <path d="M7 17 17 7" />
`;
const ARROW_DOWN_LEFT_PATHS = `
  <path d="M17 7 7 17" />
  <path d="M17 17H7V7" />
`;
const ARROW_LEFT_RIGHT_PATHS = `
  <path d="M8 3 4 7l4 4" />
  <path d="M4 7h16" />
  <path d="m16 21 4-4-4-4" />
  <path d="M20 17H4" />
`;

function buildSvg({ size, rx, glyphScale, strokeWidth = 1.75, paths = WALLET_PATHS }) {
  const box = 24 * glyphScale;
  const offset = (128 - box) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128" fill="none">
  <defs>
    <linearGradient id="dp-metal-gradient" x1="0" y1="0" x2="128" y2="128" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#d8d8d8" />
      <stop offset="50%" stop-color="#8d8d8d" />
      <stop offset="100%" stop-color="#525252" />
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="${rx}" fill="url(#dp-metal-gradient)" />
  <g transform="translate(${offset.toFixed(2)} ${offset.toFixed(2)}) scale(${glyphScale})" stroke="#ffffff" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" fill="none">
    ${paths}
  </g>
</svg>`;
}

const MAIN_ICONS = [
  { file: "icon-192.png", size: 192, rx: 44, glyphScale: 2.8, paths: WALLET_PATHS },
  { file: "icon-512.png", size: 512, rx: 44, glyphScale: 2.8, paths: WALLET_PATHS },
  { file: "icon-maskable-512.png", size: 512, rx: 0, glyphScale: 2.85, strokeWidth: 1.8, paths: WALLET_PATHS },
  { file: "apple-touch-icon.png", size: 180, rx: 0, glyphScale: 2.95, strokeWidth: 1.8, paths: WALLET_PATHS },
];

const SHORTCUT_ICONS = [
  { file: "shortcut-expense-192.png", size: 192, rx: 44, glyphScale: 2.9, strokeWidth: 2.2, paths: ARROW_UP_RIGHT_PATHS, label: "Catat Pengeluaran", sub: "Expense · up-right arrow" },
  { file: "shortcut-income-192.png", size: 192, rx: 44, glyphScale: 2.9, strokeWidth: 2.2, paths: ARROW_DOWN_LEFT_PATHS, label: "Catat Pemasukan", sub: "Income · down-left arrow" },
  { file: "shortcut-transfer-192.png", size: 192, rx: 44, glyphScale: 2.75, strokeWidth: 2.1, paths: ARROW_LEFT_RIGHT_PATHS, label: "Transfer", sub: "Transfer · bidirectional" },
];

function resolveChromium() {
  const headless = path.join(
    os.homedir(),
    "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell"
  );
  return fs.existsSync(headless) ? headless : undefined;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(EVIDENCE_DIR_P51, { recursive: true });
  fs.mkdirSync(EVIDENCE_DIR_P53, { recursive: true });

  const browser = await chromium.launch({ executablePath: resolveChromium() });
  const dataUrls = {};

  try {
    for (const icon of [...MAIN_ICONS, ...SHORTCUT_ICONS]) {
      const page = await browser.newPage({
        viewport: { width: icon.size, height: icon.size },
        deviceScaleFactor: 1,
      });
      const svg = buildSvg(icon);
      await page.setContent(
        `<!doctype html><html><body style="margin:0;padding:0;background:transparent;overflow:hidden;width:${icon.size}px;height:${icon.size}px;">${svg}</body></html>`
      );
      const outPath = path.join(OUT_DIR, icon.file);
      const buf = await page.screenshot({ path: outPath, omitBackground: icon.rx > 0 });
      dataUrls[icon.file] = `data:image/png;base64,${buf.toString("base64")}`;
      await page.close();
      console.log(`generated ${outPath} (${icon.size}x${icon.size}, ${buf.length} bytes)`);
    }

    // Generate Phase 5.3 shortcut icon verification sheet
    const scPage = await browser.newPage({ viewport: { width: 1080, height: 560 } });
    await scPage.setContent(`<!doctype html>
<html>
<head>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; background: #f6f6f7; color: #212121; padding: 28px; }
  h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
  p { margin: 0 0 22px; font-size: 13px; color: #595959; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
  .card { background: #fff; border: 1px solid #e2e2e4; border-radius: 18px; padding: 20px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .sizes { display: flex; align-items: center; justify-content: center; gap: 18px; }
  .circle { width: 64px; height: 64px; border-radius: 50%; overflow: hidden; display: grid; place-items: center; box-shadow: 0 4px 12px rgba(0,0,0,0.12); background: linear-gradient(135deg, #d8d8d8, #8d8d8d 50%, #525252); }
  .label { font-size: 14px; font-weight: 600; }
  .sub { font-size: 12px; color: #595959; }
  .file { font-size: 11px; color: #595959; font-family: ui-monospace, SFMono-Regular, monospace; }
</style>
</head>
<body>
  <h1>DuitPlus Phase 5.3 — Android App Shortcut Icons Preview</h1>
  <p>Silver/Chrome metallic treatment (#d8d8d8 → #8d8d8d → #525252) with high-contrast white directional strokes. Main app icon unchanged.</p>
  <div class="grid">
    ${SHORTCUT_ICONS.map(
      (i) => `
      <div class="card">
        <img src="${dataUrls[i.file]}" width="144" height="144" />
        <div class="sizes">
          <img src="${dataUrls[i.file]}" width="64" height="64" />
          <img src="${dataUrls[i.file]}" width="48" height="48" />
          <div class="circle"><img src="${dataUrls[i.file]}" width="64" height="64" /></div>
        </div>
        <div style="text-align:center;">
          <div class="label">${i.label}</div>
          <div class="sub">${i.sub}</div>
          <div class="file">${i.file} (192×192)</div>
        </div>
      </div>`
    ).join("")}
  </div>
</body>
</html>`);
    await scPage.screenshot({ path: path.join(EVIDENCE_DIR_P53, "02-shortcut-icons-preview.png") });
    await scPage.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
