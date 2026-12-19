import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ConfigurationError,
  requireServiceRoleConfigured,
  resolveDataProvider,
} from "@/lib/config";
import type { AiProviderId } from "@/lib/ai/registry";
import { getLocalRepository } from "@/lib/data";
import { createSupabaseServiceClient } from "@/lib/supabase/server";

if (typeof window !== "undefined") {
  throw new Error("src/lib/ai/config-store.ts is server-only and must never run in the browser.");
}

export type AiConfigStatus = "configured" | "verified" | "invalid" | "disabled";

export interface AiProviderConfigRecord {
  id: string;
  owner_id: string;
  provider: AiProviderId;
  model: string;
  encrypted_api_key: string;
  key_iv: string;
  key_auth_tag: string;
  key_version: number;
  key_hint: string;
  status: AiConfigStatus;
  last_tested_at: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface UpsertAiProviderConfigInput {
  provider: AiProviderId;
  model: string;
  encrypted_api_key: string;
  key_iv: string;
  key_auth_tag: string;
  key_version: number;
  key_hint: string;
  status: AiConfigStatus;
  last_tested_at: string | null;
  last_error_code: string | null;
}

export interface AiConfigAuditParams {
  entityId: string;
  action: "create" | "edit" | "delete" | "rotate";
  event: string;
  provider: AiProviderId;
  model: string;
  key_hint: string | null;
  status: string;
}

export interface AiConfigStore {
  getForOwner(ownerId: string): Promise<AiProviderConfigRecord | null>;
  upsertForOwner(
    ownerId: string,
    input: UpsertAiProviderConfigInput
  ): Promise<AiProviderConfigRecord>;
  updateTestStatusForOwner(
    ownerId: string,
    patch: {
      status: "verified" | "invalid";
      last_tested_at: string;
      last_error_code: string | null;
    }
  ): Promise<AiProviderConfigRecord | null>;
  deleteForOwner(ownerId: string): Promise<boolean>;
  logAuditForOwner(
    ownerId: string,
    params: AiConfigAuditParams,
    actor?: string
  ): Promise<void>;
  checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean>;
}

function isMissingAiConfigTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    Boolean(error.message && error.message.includes("ai_provider_configs"))
  );
}

class SupabaseAiConfigStore implements AiConfigStore {
  private requirePrivilegedClient(): SupabaseClient {
    try {
      requireServiceRoleConfigured();
      return createSupabaseServiceClient();
    } catch {
      throw new ConfigurationError(
        "Penyimpanan konfigurasi AI memerlukan kunci layanan server.",
        "AI_CONFIG_STORAGE_UNAVAILABLE"
      );
    }
  }

  async getForOwner(ownerId: string): Promise<AiProviderConfigRecord | null> {
    const svc = this.requirePrivilegedClient();
    const { data, error } = await svc
      .from("ai_provider_configs")
      .select("*")
      .eq("owner_id", ownerId)
      .maybeSingle();

    if (error) {
      if (isMissingAiConfigTableError(error)) {
        return null;
      }
      throw new Error("Failed to read AI provider configuration.");
    }
    return (data as AiProviderConfigRecord | null) ?? null;
  }

  async upsertForOwner(
    ownerId: string,
    input: UpsertAiProviderConfigInput
  ): Promise<AiProviderConfigRecord> {
    const svc = this.requirePrivilegedClient();
    const { data, error } = await svc
      .from("ai_provider_configs")
      .upsert(
        {
          owner_id: ownerId,
          provider: input.provider,
          model: input.model,
          encrypted_api_key: input.encrypted_api_key,
          key_iv: input.key_iv,
          key_auth_tag: input.key_auth_tag,
          key_version: input.key_version,
          key_hint: input.key_hint,
          status: input.status,
          last_tested_at: input.last_tested_at,
          last_error_code: input.last_error_code,
        },
        { onConflict: "owner_id" }
      )
      .select("*")
      .single();

    if (error) {
      if (isMissingAiConfigTableError(error)) {
        throw new ConfigurationError(
          "Penyimpanan konfigurasi AI belum aktif di database. Jalankan migrasi 202612170001 terlebih dahulu.",
          "AI_CONFIG_STORAGE_UNAVAILABLE"
        );
      }
      throw new Error("Failed to persist AI provider configuration.");
    }
    return data as AiProviderConfigRecord;
  }

  async updateTestStatusForOwner(
    ownerId: string,
    patch: {
      status: "verified" | "invalid";
      last_tested_at: string;
      last_error_code: string | null;
    }
  ): Promise<AiProviderConfigRecord | null> {
    const svc = this.requirePrivilegedClient();
    const { data, error } = await svc
      .from("ai_provider_configs")
      .update({
        status: patch.status,
        last_tested_at: patch.last_tested_at,
        last_error_code: patch.last_error_code,
      })
      .eq("owner_id", ownerId)
      .select("*")
      .maybeSingle();

    if (error) {
      if (isMissingAiConfigTableError(error)) {
        throw new ConfigurationError(
          "Penyimpanan konfigurasi AI belum aktif di database. Jalankan migrasi 202612170001 terlebih dahulu.",
          "AI_CONFIG_STORAGE_UNAVAILABLE"
        );
      }
      throw new Error("Failed to update AI provider test status.");
    }
    return (data as AiProviderConfigRecord | null) ?? null;
  }

  async deleteForOwner(ownerId: string): Promise<boolean> {
    const svc = this.requirePrivilegedClient();
    const { data, error } = await svc
      .from("ai_provider_configs")
      .delete()
      .eq("owner_id", ownerId)
      .select("id")
      .maybeSingle();

    if (error) {
      if (isMissingAiConfigTableError(error)) {
        throw new ConfigurationError(
          "Penyimpanan konfigurasi AI belum aktif di database. Jalankan migrasi 202612170001 terlebih dahulu.",
          "AI_CONFIG_STORAGE_UNAVAILABLE"
        );
      }
      throw new Error("Failed to delete AI provider configuration.");
    }
    return Boolean(data);
  }

  async logAuditForOwner(
    ownerId: string,
    params: AiConfigAuditParams,
    actor?: string
  ): Promise<void> {
    try {
      const svc = this.requirePrivilegedClient();
      const { error } = await svc.from("audit_logs").insert({
        owner_id: ownerId,
        entity_type: "ai_provider_config",
        entity_id: params.entityId,
        action: params.action,
        actor: actor || ownerId,
        metadata: {
          event: params.event,
          provider: params.provider,
          model: params.model,
          key_hint: params.key_hint,
          status: params.status,
        },
      });
      if (error) {
        const safeCode =
          typeof error.code === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(error.code)
            ? error.code
            : "audit_insert_error";
        console.warn(
          JSON.stringify({
            event: "ai_config.audit_insert_failed",
            audit_event: params.event,
            action: params.action,
            provider: params.provider,
            error_code: safeCode,
          })
        );
      }
    } catch {
      console.warn(
        JSON.stringify({
          event: "ai_config.audit_insert_failed",
          audit_event: params.event,
          action: params.action,
          provider: params.provider,
          error_code: "audit_insert_error",
        })
      );
    }
  }

  async checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean> {
    const svc = this.requirePrivilegedClient();
    const { data, error } = await svc.rpc("check_and_increment_rate_limit", {
      p_bucket_key: bucketKey,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) throw new Error("Failed to check AI configuration rate limit.");
    return Boolean(data);
  }
}

class LocalAiConfigStore implements AiConfigStore {
  getForOwner(ownerId: string): Promise<AiProviderConfigRecord | null> {
    return getLocalRepository().getAiProviderConfig(ownerId);
  }

  upsertForOwner(
    ownerId: string,
    input: UpsertAiProviderConfigInput
  ): Promise<AiProviderConfigRecord> {
    return getLocalRepository().upsertAiProviderConfig(ownerId, input, ownerId);
  }

  updateTestStatusForOwner(
    ownerId: string,
    patch: {
      status: "verified" | "invalid";
      last_tested_at: string;
      last_error_code: string | null;
    }
  ): Promise<AiProviderConfigRecord | null> {
    return getLocalRepository().updateAiProviderTestStatus(ownerId, patch, ownerId);
  }

  deleteForOwner(ownerId: string): Promise<boolean> {
    return getLocalRepository().deleteAiProviderConfig(ownerId, ownerId);
  }

  logAuditForOwner(
    ownerId: string,
    params: AiConfigAuditParams,
    actor?: string
  ): Promise<void> {
    return getLocalRepository().logAiConfigAudit(ownerId, params, actor ?? ownerId);
  }

  checkRateLimit(
    bucketKey: string,
    limit: number,
    windowSeconds: number
  ): Promise<boolean> {
    return getLocalRepository().checkAndIncrementRateLimit(
      bucketKey,
      limit,
      windowSeconds
    );
  }
}

export function getAiConfigStore(): AiConfigStore {
  if (resolveDataProvider() === "supabase") {
    return new SupabaseAiConfigStore();
  }
  return new LocalAiConfigStore();
}
