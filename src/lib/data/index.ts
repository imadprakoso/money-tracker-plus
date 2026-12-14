import {
  createSupabaseServerClient,
  createSupabaseServiceClient,
} from "@/lib/supabase/server";
import { requireServiceRoleConfigured, resolveDataProvider } from "@/lib/config";
import { LocalLedgerRepository } from "./local-repository";
import { SupabaseLedgerRepository } from "./supabase-repository";
import type { LedgerRepository } from "./types";

let cachedLocalRepo: LocalLedgerRepository | null = null;
let cachedBaseDir: string | undefined;

export function getLocalRepository(customBaseDir?: string): LocalLedgerRepository {
  // Always enforce fail-closed check before accessing local disk store
  if (resolveDataProvider() !== "local" && !customBaseDir) {
    throw new Error("LocalLedgerRepository cannot be used when DATA_PROVIDER is not local.");
  }
  const envDir = customBaseDir || process.env.LOCAL_DATA_DIR;
  if (!cachedLocalRepo || cachedBaseDir !== envDir) {
    cachedBaseDir = envDir;
    cachedLocalRepo = new LocalLedgerRepository(envDir);
  }
  return cachedLocalRepo;
}

/**
 * User-scoped repository. Never attaches privileged service-role client.
 */
export async function getRepository(): Promise<LedgerRepository> {
  if (resolveDataProvider() === "supabase") {
    const client = await createSupabaseServerClient();
    return new SupabaseLedgerRepository(client);
  }
  return getLocalRepository();
}

/**
 * Service-role repository ONLY for Apple Shortcut personal-token verification / ingestion.
 */
export function getServiceRepository(): LedgerRepository {
  if (resolveDataProvider() === "supabase") {
    requireServiceRoleConfigured();
    const admin = createSupabaseServiceClient();
    return new SupabaseLedgerRepository(admin, admin);
  }
  return getLocalRepository();
}

export function resetLocalRepositoryCacheForTest() {
  cachedLocalRepo = null;
  cachedBaseDir = undefined;
}
