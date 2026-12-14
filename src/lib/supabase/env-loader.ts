import fs from "node:fs";
import path from "node:path";

export type EnvLike = Record<string, string | undefined>;

export interface LoadEnvResult {
  exists: boolean;
  restrictivePermissions: boolean;
  loadedKeys: string[];
}

/**
 * Safely loads variables from `.env.local` (or specified file) into `targetEnv`.
 * - NEVER logs or prints variable names or values.
 * - NEVER overwrites variables already present in `targetEnv` unless undefined/empty.
 */
export function loadLocalEnvFile(
  filePath = ".env.local",
  targetEnv: EnvLike = process.env
): LoadEnvResult {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    return { exists: false, restrictivePermissions: false, loadedKeys: [] };
  }

  const stat = fs.statSync(resolved);
  const restrictivePermissions = (stat.mode & 0o077) === 0;
  const raw = fs.readFileSync(resolved, "utf8");
  const loadedKeys: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const withoutExport = trimmed.startsWith("export ")
      ? trimmed.slice(7).trim()
      : trimmed;
    const eqIdx = withoutExport.indexOf("=");
    if (eqIdx <= 0) continue;

    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = withoutExport.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (targetEnv[key] === undefined || targetEnv[key] === "") {
      targetEnv[key] = value;
      loadedKeys.push(key);
    }
  }

  return {
    exists: true,
    restrictivePermissions,
    loadedKeys,
  };
}
