export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, code = "validation_error", details?: Record<string, unknown>) {
    super(message, 400, code, details);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message: string, code = "forbidden", details?: Record<string, unknown>) {
    super(message, 403, code, details);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, code = "not_found", details?: Record<string, unknown>) {
    super(message, 404, code, details);
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, code = "conflict", details?: Record<string, unknown>) {
    super(message, 409, code, details);
  }
}

export class ReconciliationSchemaNotReadyError extends DomainError {
  constructor(
    message = "Fitur rekonsiliasi belum siap pada database ini.",
    details?: Record<string, unknown>
  ) {
    super(message, 503, "RECONCILIATION_SCHEMA_NOT_READY", details);
  }
}

export class InternalServerError extends DomainError {
  constructor(
    message = "Terjadi kesalahan internal pada server.",
    code = "internal_error"
  ) {
    super(message, 500, code);
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(val: string | null | undefined): boolean {
  if (typeof val !== "string") return false;
  return UUID_REGEX.test(val.trim());
}

export function assertValidUuid(val: string | null | undefined, label = "id"): string {
  if (!isValidUuid(val)) {
    throw new ValidationError(`${label} harus berupa UUID yang valid.`, "invalid_uuid");
  }
  return val!.trim();
}
