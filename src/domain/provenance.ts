import { ValidationError } from "@/domain/errors";

export const PROVENANCE_FIELD_NAMES = [
  "source_system",
  "source_external_id",
  "migration_batch_id",
  "source_checksum",
] as const;

export interface TransactionProvenance {
  source_system?: string | null;
  source_external_id?: string | null;
  migration_batch_id?: string | null;
  source_checksum?: string | null;
}

export interface NormalizedTransactionProvenance {
  source_system: string | null;
  source_external_id: string | null;
  migration_batch_id: string | null;
  source_checksum: string | null;
}

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

/**
 * Returns true if a raw request payload attempts to supply any server-only
 * import provenance field (regardless of value).
 */
export function hasProvenanceFields(obj: unknown): boolean {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  const record = obj as Record<string, unknown>;
  return PROVENANCE_FIELD_NAMES.some((key) =>
    Object.prototype.hasOwnProperty.call(record, key)
  );
}

function normalizeOptionalText(val: string | null | undefined): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function normalizeTransactionProvenance(
  input: TransactionProvenance
): NormalizedTransactionProvenance {
  const source_system = normalizeOptionalText(input.source_system);
  const source_external_id = normalizeOptionalText(input.source_external_id);
  const migration_batch_id = normalizeOptionalText(input.migration_batch_id);
  const rawChecksum = normalizeOptionalText(input.source_checksum);
  const source_checksum = rawChecksum ? rawChecksum.toLowerCase() : null;

  if ((source_system === null) !== (source_external_id === null)) {
    throw new ValidationError(
      "source_system dan source_external_id wajib diisi bersamaan.",
      "provenance_pair_required"
    );
  }

  if (
    (migration_batch_id !== null || source_checksum !== null) &&
    (source_system === null || source_external_id === null)
  ) {
    throw new ValidationError(
      "migration_batch_id dan source_checksum memerlukan source_system dan source_external_id.",
      "provenance_required"
    );
  }

  if (
    source_system !== null &&
    source_external_id !== null &&
    source_checksum === null
  ) {
    throw new ValidationError(
      "source_checksum wajib diisi ketika source_system dan source_external_id disertakan.",
      "provenance_checksum_required"
    );
  }

  if (source_system !== null && source_system.length > 64) {
    throw new ValidationError(
      "source_system maksimal 64 karakter.",
      "provenance_invalid_source_system"
    );
  }

  if (source_external_id !== null && source_external_id.length > 255) {
    throw new ValidationError(
      "source_external_id maksimal 255 karakter.",
      "provenance_invalid_source_external_id"
    );
  }

  if (migration_batch_id !== null && migration_batch_id.length > 128) {
    throw new ValidationError(
      "migration_batch_id maksimal 128 karakter.",
      "provenance_invalid_migration_batch_id"
    );
  }

  if (source_checksum !== null && !SHA256_HEX_REGEX.test(source_checksum)) {
    throw new ValidationError(
      "source_checksum harus berupa SHA-256 hex 64 karakter.",
      "provenance_invalid_source_checksum"
    );
  }

  return {
    source_system,
    source_external_id,
    migration_batch_id,
    source_checksum,
  };
}
