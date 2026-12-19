import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const cachedHeadlessShell = path.join(
  os.homedir(),
  "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell"
);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
    ...(fs.existsSync(cachedHeadlessShell)
      ? { launchOptions: { executablePath: cachedHeadlessShell } }
      : {}),
  },
  webServer: {
    command: "PORT=3100 APP_ENV=test DATA_PROVIDER=local AI_PROVIDER=mock AI_CONFIG_TEST_MODE=stub LOCAL_DATA_DIR=.local-data-e2e npm run start",
    url: "http://127.0.0.1:3100/login",
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
