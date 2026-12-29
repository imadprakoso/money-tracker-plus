import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "public/icons");
const EVIDENCE_DIR =
  "/Users/imadprakoso/.gemini/antigravity/brain/6904e7aa-c695-4d11-8631-bc9830bfa008/phase5-1-evidence";

const WALLET_PATHS = `
  <rect width="18" height="18" x="3" y="3" rx="2" />
  <path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2" />
  <path d="M3 11h3c.8 0 1.6.3 2.1.9l1.1.9c1.6 1.6 4.1 1.6 5.7 0l1.1-.9c.5-.5 1.3-.9 2.1-.9H21" />
`;

function buildSvg({ size, rx, glyphScale, strokeWidth = 1.75 }) {
  // WalletCards viewBox is 24x24 (inner content spans ~3..21 => 18/24 = 75%).
  // At base viewBox 128x128:
  //   - rx=44 (any icon): glyphScale 2.8 => 18*2.8 = 50.4 / 128 = 39.4%? Wait: 24*2.8 = 67.2, offset = (128-67.2)/2 = 30.4
  //   - maskable (full-bleed rx=0): keep all strokes well inside 80% safe-zone circle (diameter 102.4px).
  //     At glyphScale 2.9: 18*2.9 = 52.2px diagonal ~= 73.8px (< 102.4px safe zone!).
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
    ${WALLET_PATHS}
  </g>
</svg>`;
}

const ICONS = [
  { file: "icon-192.png", size: 192, rx: 44, glyphScale: 2.8 },
  { file: "icon-512.png", size: 512, rx: 44, glyphScale: 2.8 },
  // Full-bleed maskable icon: zero rounded corners, artwork centered inside 80% adaptive safe zone
  { file: "icon-maskable-512.png", size: 512, rx: 0, glyphScale: 2.85, strokeWidth: 1.8 },
  // Full-bleed Apple touch icon: iOS applies its own squircle mask
  { file: "apple-touch-icon.png", size: 180, rx: 0, glyphScale: 2.95, strokeWidth: 1.8 },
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
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

  const browser = await chromium.launch({ executablePath: resolveChromium() });
  const dataUrls = {};

  try {
    for (const icon of ICONS) {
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

    // Generate visual verification preview sheet (all 4 assets + adaptive mask previews)
    const previewPage = await browser.newPage({ viewport: { width: 1080, height: 680 } });
    await previewPage.setContent(`<!doctype html>
<html>
<head>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, Inter, sans-serif; background: #f6f6f7; color: #212121; padding: 28px; }
  h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
  p { margin: 0 0 22px; font-size: 13px; color: #595959; }
  .row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 18px; margin-bottom: 24px; }
  .card { background: #fff; border: 1px solid #e2e2e4; border-radius: 18px; padding: 16px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .checker { background-image: linear-gradient(45deg, #ececef 25%, transparent 25%), linear-gradient(-45deg, #ececef 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ececef 75%), linear-gradient(-45deg, transparent 75%, #ececef 75%); background-size: 16px 16px; background-position: 0 0, 0 8px, 8px -8px, -8px 0; border-radius: 14px; padding: 12px; display: grid; place-items: center; }
  .label { font-size: 12px; font-weight: 600; }
  .sub { font-size: 11px; color: #595959; }
  .mask-wrap { position: relative; width: 140px; height: 140px; overflow: hidden; display: grid; place-items: center; box-shadow: 0 6px 18px rgba(0,0,0,0.12); }
  .mask-wrap img { width: 140px; height: 140px; display: block; }
  .safe-ring { position: absolute; width: 80%; height: 80%; border-radius: 50%; border: 2px dashed rgba(255,255,255,0.92); box-sizing: border-box; pointer-events: none; }
</style>
</head>
<body>
  <h1>DuitPlus Phase 5.1 — PWA Application Icon Verification</h1>
  <p>Reused metallic Silver/Chrome WalletCards geometry (#d8d8d8 → #8d8d8d → #525252). SVG favicon public/icon.svg unchanged.</p>
  <div class="row">
    <div class="card">
      <div class="checker"><img src="${dataUrls["icon-192.png"]}" width="112" height="112" /></div>
      <div class="label">icon-192.png</div>
      <div class="sub">192×192 · purpose: any</div>
    </div>
    <div class="card">
      <div class="checker"><img src="${dataUrls["icon-512.png"]}" width="112" height="112" /></div>
      <div class="label">icon-512.png</div>
      <div class="sub">512×512 · purpose: any</div>
    </div>
    <div class="card">
      <div class="checker"><img src="${dataUrls["icon-maskable-512.png"]}" width="112" height="112" /></div>
      <div class="label">icon-maskable-512.png</div>
      <div class="sub">512×512 · full-bleed maskable</div>
    </div>
    <div class="card">
      <div class="checker"><img src="${dataUrls["apple-touch-icon.png"]}" width="112" height="112" /></div>
      <div class="label">apple-touch-icon.png</div>
      <div class="sub">180×180 · full-bleed iOS</div>
    </div>
  </div>
  <div class="row">
    <div class="card">
      <div class="mask-wrap" style="border-radius:0;"><img src="${dataUrls["icon-maskable-512.png"]}" /><div class="safe-ring"></div></div>
      <div class="label">80% Safe-Zone Guide</div>
      <div class="sub">Dashed circle = guaranteed visible</div>
    </div>
    <div class="card">
      <div class="mask-wrap" style="border-radius:50%;"><img src="${dataUrls["icon-maskable-512.png"]}" /></div>
      <div class="label">Circle Mask (Pixel/Android)</div>
      <div class="sub">Zero clipped strokes</div>
    </div>
    <div class="card">
      <div class="mask-wrap" style="border-radius:36px;"><img src="${dataUrls["icon-maskable-512.png"]}" /></div>
      <div class="label">Squircle (Samsung One UI)</div>
      <div class="sub">No double-rounded border</div>
    </div>
    <div class="card">
      <div class="mask-wrap" style="border-radius:22px;"><img src="${dataUrls["icon-maskable-512.png"]}" /></div>
      <div class="label">Rounded Square</div>
      <div class="sub">Full-bleed gradient edges</div>
    </div>
  </div>
</body>
</html>`);
    await previewPage.screenshot({ path: path.join(EVIDENCE_DIR, "05-pwa-icon-preview.png") });
    await previewPage.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
