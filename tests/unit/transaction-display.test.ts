import { describe, expect, it } from "vitest";
import {
  getTransactionDisplayTitle,
  getTransactionEditableDescription,
  isLegacyGeneratedReceiptDescription,
} from "@/components/transactions/transaction-display";

describe("transaction-display helpers (Slice A)", () => {
  it("strips legacy 'Struk: <merchant>' for receipt input_source (including trim/case variance)", () => {
    const tx = {
      input_source: "receipt",
      merchant: "KA Coffeeshop & Roastery",
      description: "  struk:  ka coffeeshop & roastery  ",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(tx)).toBe(true);
    expect(getTransactionDisplayTitle(tx)).toBe("KA Coffeeshop & Roastery");
  });

  it("strips legacy 'Struk: <merchant>' for shortcut_image input_source", () => {
    const tx = {
      input_source: "shortcut_image",
      merchant: "KA Coffeeshop & Roastery",
      description: "Struk: KA Coffeeshop & Roastery",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(tx)).toBe(true);
    expect(getTransactionDisplayTitle(tx)).toBe("KA Coffeeshop & Roastery");
  });

  it("unwraps legacy 'Struk (<filename>)' when merchant is absent on receipt source", () => {
    const tx = {
      input_source: "receipt",
      merchant: null,
      description: "Struk (receipt.jpg)",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(tx)).toBe(true);
    expect(getTransactionDisplayTitle(tx)).toBe("receipt.jpg");
  });

  it("preserves manual descriptions that start with 'Struk:'", () => {
    const tx = {
      input_source: "manual",
      merchant: null,
      description: "Struk: beli map kantor",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(tx)).toBe(false);
    expect(getTransactionDisplayTitle(tx)).toBe("Struk: beli map kantor");
  });

  it("preserves custom receipt-derived descriptions that do not match the generated pattern", () => {
    const customNote = {
      input_source: "receipt",
      merchant: "KA Coffeeshop & Roastery",
      description: "Meeting dengan klien",
      type: "expense",
    };
    const customStruk = {
      input_source: "receipt",
      merchant: "KA Coffeeshop & Roastery",
      description: "Struk: meeting tim",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(customNote)).toBe(false);
    expect(getTransactionDisplayTitle(customNote)).toBe("Meeting dengan klien");
    expect(isLegacyGeneratedReceiptDescription(customStruk)).toBe(false);
    expect(getTransactionDisplayTitle(customStruk)).toBe("Struk: meeting tim");
  });

  it("uses merchant when description is empty", () => {
    const tx = {
      input_source: "receipt",
      merchant: "KA Coffeeshop & Roastery",
      description: "   ",
      type: "expense",
    };

    expect(isLegacyGeneratedReceiptDescription(tx)).toBe(false);
    expect(getTransactionDisplayTitle(tx)).toBe("KA Coffeeshop & Roastery");
  });

  it("falls back to categoryName, category_name_snapshot, and fallback/type when description and merchant are missing", () => {
    const base = {
      input_source: "manual",
      merchant: null,
      description: "",
      category_name_snapshot: "Kopi",
      type: "expense",
    };

    expect(getTransactionDisplayTitle(base, { categoryName: "Minuman", fallback: "Pengeluaran" })).toBe(
      "Minuman"
    );
    expect(getTransactionDisplayTitle(base, { fallback: "Pengeluaran" })).toBe("Kopi");
    expect(
      getTransactionDisplayTitle(
        { ...base, category_name_snapshot: null },
        { fallback: "Pengeluaran" }
      )
    ).toBe("Pengeluaran");
    expect(
      getTransactionDisplayTitle({ ...base, category_name_snapshot: null })
    ).toBe("expense");
  });

  it("normalizes editable description: empties legacy merchant wrapper, unwraps filename wrapper, keeps custom notes", () => {
    expect(
      getTransactionEditableDescription({
        input_source: "receipt",
        merchant: "KA Coffeeshop & Roastery",
        description: "Struk: KA Coffeeshop & Roastery",
      })
    ).toBe("");

    expect(
      getTransactionEditableDescription({
        input_source: "shortcut_image",
        merchant: "KA Coffeeshop & Roastery",
        description: "Struk: KA Coffeeshop & Roastery",
      })
    ).toBe("");

    expect(
      getTransactionEditableDescription({
        input_source: "receipt",
        merchant: null,
        description: "Struk (receipt.jpg)",
      })
    ).toBe("receipt.jpg");

    expect(
      getTransactionEditableDescription({
        input_source: "manual",
        merchant: null,
        description: "Struk: beli map kantor",
      })
    ).toBe("Struk: beli map kantor");

    expect(
      getTransactionEditableDescription({
        input_source: "receipt",
        merchant: "KA Coffeeshop & Roastery",
        description: "Meeting dengan klien",
      })
    ).toBe("Meeting dengan klien");
  });
});
