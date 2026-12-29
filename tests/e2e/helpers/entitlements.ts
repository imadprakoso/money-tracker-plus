import fs from "node:fs";
import path from "node:path";

const STORE_PATH = path.resolve(
  process.cwd(),
  process.env.LOCAL_DATA_DIR || ".local-data-e2e",
  "store.json"
);

interface StoreShape {
  users: Array<{ id: string; email: string }>;
  user_feature_entitlements?: Array<{
    user_id: string;
    feature_key: string;
    enabled: boolean;
    granted_at: string | null;
    updated_at: string;
  }>;
}

/**
 * Simulates an authorized Supabase admin SQL grant/revoke against the local E2E store file.
 * No public HTTP entitlement write endpoint exists in the application.
 */
export function setLocalE2eEntitlement(
  email: string,
  featureKey: "ai_receipt_scan",
  enabled: boolean
): string {
  const raw = fs.readFileSync(STORE_PATH, "utf8");
  const store = JSON.parse(raw) as StoreShape;
  const user = store.users.find(
    (u) => u.email.toLowerCase() === email.toLowerCase()
  );
  if (!user) {
    throw new Error(`E2E user not found in ${STORE_PATH}: ${email}`);
  }
  if (!store.user_feature_entitlements) {
    store.user_feature_entitlements = [];
  }
  const now = new Date().toISOString();
  const existing = store.user_feature_entitlements.find(
    (row) => row.user_id === user.id && row.feature_key === featureKey
  );
  if (existing) {
    existing.enabled = enabled;
    existing.granted_at = enabled ? existing.granted_at ?? now : existing.granted_at;
    existing.updated_at = now;
  } else {
    store.user_feature_entitlements.push({
      user_id: user.id,
      feature_key: featureKey,
      enabled,
      granted_at: enabled ? now : null,
      updated_at: now,
    });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2));
  return user.id;
}
