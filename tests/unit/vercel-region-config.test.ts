import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const VERCEL_CONFIG_PATH = path.resolve(process.cwd(), "vercel.json");

interface VercelConfig {
  $schema?: unknown;
  regions?: unknown;
  functionFailoverRegions?: unknown;
  functions?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

function readVercelConfig(): VercelConfig {
  expect(fs.existsSync(VERCEL_CONFIG_PATH)).toBe(true);
  const raw = fs.readFileSync(VERCEL_CONFIG_PATH, "utf8");
  const parsed: unknown = JSON.parse(raw);
  expect(parsed).toBeTypeOf("object");
  expect(parsed).not.toBeNull();
  expect(Array.isArray(parsed)).toBe(false);
  return parsed as VercelConfig;
}

describe("vercel.json function region configuration", () => {
  it("pins project-level Vercel Functions strictly to bom1 (ap-south-1 / Mumbai)", () => {
    const config = readVercelConfig();

    expect(config.$schema).toBe("https://openapi.vercel.sh/vercel.json");
    expect(Array.isArray(config.regions)).toBe(true);
    expect(config.regions).toHaveLength(1);
    expect(config.regions).toEqual(["bom1"]);
  });

  it("does not configure failover regions, per-function region overrides, or unrelated settings", () => {
    const config = readVercelConfig();

    expect(config.functionFailoverRegions).toBeUndefined();

    if (config.functions !== undefined) {
      for (const fnConfig of Object.values(config.functions)) {
        expect(fnConfig.regions).toBeUndefined();
      }
    }

    expect(Object.keys(config).sort()).toEqual(["$schema", "regions"]);
  });
});
