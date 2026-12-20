export interface TransactionDisplayInput {
  input_source?: string | null;
  merchant?: string | null;
  description?: string | null;
  category_name_snapshot?: string | null;
  type?: string | null;
}

export interface TransactionDisplayTitleOptions {
  categoryName?: string | null;
  fallback?: string | null;
}

const RECEIPT_DERIVED_SOURCES = new Set(["receipt", "shortcut_image"]);

function normalizeSpace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function extractLegacyWrappedFilename(description: string): string | null {
  const match = description.trim().match(/^struk\s*\(([^()]+)\)$/i);
  if (!match) return null;
  const inner = match[1].trim();
  return inner.length > 0 ? inner : null;
}

function isExactLegacyMerchantWrapper(
  description: string,
  merchant: string
): boolean {
  const descMatch = description.trim().match(/^struk:\s*(.+)$/i);
  if (!descMatch) return false;
  return (
    normalizeSpace(descMatch[1]).toLowerCase() ===
    normalizeSpace(merchant).toLowerCase()
  );
}

export function isLegacyGeneratedReceiptDescription(
  tx: Pick<TransactionDisplayInput, "input_source" | "merchant" | "description">
): boolean {
  const source = tx.input_source?.trim().toLowerCase() ?? "";
  if (!RECEIPT_DERIVED_SOURCES.has(source)) return false;

  const description = tx.description?.trim() ?? "";
  if (!description) return false;

  const merchant = tx.merchant?.trim() ?? "";
  if (merchant) {
    return isExactLegacyMerchantWrapper(description, merchant);
  }

  return extractLegacyWrappedFilename(description) !== null;
}

export function getTransactionDisplayTitle(
  tx: TransactionDisplayInput,
  options?: TransactionDisplayTitleOptions
): string {
  const description = tx.description?.trim() ?? "";
  const merchant = tx.merchant?.trim() ?? "";
  const source = tx.input_source?.trim().toLowerCase() ?? "";

  if (RECEIPT_DERIVED_SOURCES.has(source) && description) {
    if (merchant && isExactLegacyMerchantWrapper(description, merchant)) {
      return merchant;
    }
    if (!merchant) {
      const wrappedFilename = extractLegacyWrappedFilename(description);
      if (wrappedFilename) {
        return wrappedFilename;
      }
    }
  }

  if (description) return description;
  if (merchant) return merchant;

  const categoryName = options?.categoryName?.trim() ?? "";
  if (categoryName) return categoryName;

  const snapshot = tx.category_name_snapshot?.trim() ?? "";
  if (snapshot) return snapshot;

  const fallback = options?.fallback?.trim() ?? "";
  if (fallback) return fallback;

  return tx.type?.trim() || "";
}

export function getTransactionEditableDescription(
  tx: Pick<TransactionDisplayInput, "input_source" | "merchant" | "description">
): string {
  const rawDescription = tx.description ?? "";
  if (!isLegacyGeneratedReceiptDescription(tx)) {
    return rawDescription;
  }

  const merchant = tx.merchant?.trim() ?? "";
  if (merchant) {
    return "";
  }

  return extractLegacyWrappedFilename(rawDescription) ?? "";
}
