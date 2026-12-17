"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  CheckCircle2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type {
  Account,
  AccountType,
  Budget,
  Category,
  CategoryKind,
  SavingsGoal,
  SavingsGoalStatus,
} from "@/domain/types";
import type { AccountWithBalance } from "@/domain/ledger";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney } from "@/components/ui/VisibilityButton";
import {
  minorToInputString,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";
import { CategoryPicker } from "@/components/categories/CategoryPicker";
import {
  resolveAccountVisual,
  resolveCategoryVisual,
  type PaletteColor,
} from "@/components/categories/category-icons";

type TabId = "accounts" | "categories" | "budgets" | "goals";

export default function AccountsPage() {
  const sp = useSearchParams();
  const { currency, t } = useApp();

  const initialTab = (): TabId => {
    const q = sp.get("tab");
    if (q === "categories" || q === "budgets" || q === "goals") return q;
    return "accounts";
  };

  const [tab, setTab] = useState<TabId>(initialTab);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);

  // Create Account
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("bank");
  const [accOpening, setAccOpening] = useState("0");

  // Create Category (Slice 6 with CategoryPicker)
  const [catName, setCatName] = useState("");
  const [catKind, setCatKind] = useState<CategoryKind>("expense");
  const [catIcon, setCatIcon] = useState("Lainnya");
  const [catColor, setCatColor] = useState<PaletteColor>("primary");

  // Create Budget & Goal
  const [budgetCatId, setBudgetCatId] = useState("");
  const [budgetMonth, setBudgetMonth] = useState(() =>
    getCurrentJakartaMonthKey()
  );
  const [budgetAmt, setBudgetAmt] = useState("");
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalLinkedAcc, setGoalLinkedAcc] = useState("");

  // Edit / Confirm modals
  const [editingAccount, setEditingAccount] =
    useState<AccountWithBalance | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccType, setEditAccType] = useState<AccountType>("bank");
  const [editAccOpening, setEditAccOpening] = useState("");
  const [editAccOpeningReason, setEditAccOpeningReason] = useState("");
  const [confirmAccAction, setConfirmAccAction] = useState<{
    acc: AccountWithBalance;
    kind: "archive" | "delete";
  } | null>(null);

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatKind, setEditCatKind] = useState<CategoryKind>("expense");
  const [editCatIcon, setEditCatIcon] = useState("Lainnya");
  const [editCatColor, setEditCatColor] = useState<PaletteColor>("primary");
  const [confirmCatAction, setConfirmCatAction] = useState<{
    cat: Category;
    kind: "archive" | "delete";
  } | null>(null);

  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetAmt, setEditBudgetAmt] = useState("");
  const [confirmBudgetDeleteId, setConfirmBudgetDeleteId] = useState<
    string | null
  >(null);

  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editGoalName, setEditGoalName] = useState("");
  const [editGoalTarget, setEditGoalTarget] = useState("");
  const [editGoalSaved, setEditGoalSaved] = useState("");
  const [editGoalLinkedAcc, setEditGoalLinkedAcc] = useState("");
  const [editGoalStatus, setEditGoalStatus] =
    useState<SavingsGoalStatus>("active");
  const [confirmGoalAction, setConfirmGoalAction] = useState<{
    goal: SavingsGoal;
    kind: "archive" | "delete";
  } | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const q = sp.get("tab");
    if (q === "categories" || q === "budgets" || q === "goals" || q === "accounts") {
      setTab(q);
    }
  }, [sp]);

  const loadAll = useCallback(async () => {
    const [accRes, catRes, budRes, goalRes] = await Promise.all([
      fetch("/api/accounts?includeArchived=true", { cache: "no-store" }).then(
        (r) => r.json()
      ),
      fetch("/api/categories?includeArchived=true", { cache: "no-store" }).then(
        (r) => r.json()
      ),
      fetch(`/api/budgets?month=${encodeURIComponent(budgetMonth)}`, {
        cache: "no-store",
      }).then((r) => r.json()),
      fetch("/api/savings-goals?includeArchived=true", {
        cache: "no-store",
      }).then((r) => r.json()),
    ]);
    const accs: AccountWithBalance[] = accRes.accounts ?? [];
    const cats: Category[] = catRes.categories ?? [];
    setAccounts(accs);
    setCategories(cats);
    setBudgets(budRes.budgets ?? []);
    setGoals(goalRes.goals ?? []);
    const defaultExpCat =
      cats.find((c) => c.kind === "expense" && !c.is_archived)?.id ?? "";
    const defaultBookAcc =
      accs.find((a) => a.currency === currency && !a.is_archived)?.id ?? "";
    setBudgetCatId((prev) => prev || defaultExpCat);
    setGoalLinkedAcc((prev) => prev || defaultBookAcc);
  }, [budgetMonth, currency]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );
  const otherBookAccountCount = accounts.length - bookAccounts.length;
  const bookBudgets = useMemo(
    () => budgets.filter((b) => b.currency === currency),
    [budgets, currency]
  );
  const bookGoals = useMemo(
    () => goals.filter((g) => g.currency === currency),
    [goals, currency]
  );

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const openingMinor = parseAmountInputToMinor(accOpening || "0", currency, {
      allowZero: true,
      allowNegative: accType === "credit_card",
    });
    if (openingMinor === null) {
      setErr("Saldo awal tidak valid.");
      return;
    }
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: accName.trim(),
        type: accType,
        currency,
        opening_balance_minor: openingMinor,
      }),
    });
    if (!res.ok) {
      setErr("Gagal membuat akun.");
      return;
    }
    setAccName("");
    setAccOpening("0");
    setMsg("Akun baru ditambahkan.");
    await loadAll();
  };

  const openEditAccount = (acc: AccountWithBalance) => {
    setErr(null);
    setMsg(null);
    setEditingAccount(acc);
    setEditAccName(acc.name);
    setEditAccType(acc.type);
    setEditAccOpening(minorToInputString(acc.opening_balance_minor, acc.currency));
    setEditAccOpeningReason("");
  };

  const saveEditAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setErr(null);
    setMsg(null);
    const parsedOpening = parseAmountInputToMinor(
      editAccOpening || "0",
      editingAccount.currency,
      { allowZero: true, allowNegative: editingAccount.type === "credit_card" }
    );
    if (parsedOpening === null) {
      setErr("Saldo awal tidak valid.");
      return;
    }
    const openingChanged = parsedOpening !== editingAccount.opening_balance_minor;
    if (openingChanged && !editAccOpeningReason.trim()) {
      setErr("Alasan koreksi saldo awal wajib diisi.");
      return;
    }
    const res = await fetch(`/api/accounts/${editingAccount.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editAccName.trim(),
        type: editAccType,
        ...(openingChanged
          ? {
              opening_balance_minor: parsedOpening,
              opening_balance_reason: editAccOpeningReason.trim(),
            }
          : {}),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal memperbarui akun.");
      return;
    }
    setEditingAccount(null);
    setMsg("Akun diperbarui.");
    await loadAll();
  };

  const toggleArchiveAccount = async (acc: Account) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/accounts/${acc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_archived: !acc.is_archived }),
    });
    const json = await res.json().catch(() => ({}));
    setConfirmAccAction(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string"
          ? json.error
          : "Gagal mengubah status arsip akun."
      );
      return;
    }
    setMsg(acc.is_archived ? "Akun diaktifkan kembali." : "Akun diarsipkan.");
    await loadAll();
  };

  const deleteAccount = async (accId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/accounts/${accId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmAccAction(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string" ? json.error : "Akun tidak dapat dihapus."
      );
      return;
    }
    setMsg("Akun dihapus.");
    await loadAll();
  };

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: catName.trim(),
        kind: catKind,
        icon: catIcon,
        color: catColor,
      }),
    });
    if (!res.ok) {
      setErr("Gagal membuat kategori.");
      return;
    }
    setCatName("");
    setCatIcon("Lainnya");
    setCatColor("primary");
    setMsg("Kategori baru ditambahkan.");
    await loadAll();
  };

  const openEditCategory = (cat: Category) => {
    setErr(null);
    setMsg(null);
    const visual = resolveCategoryVisual(cat.icon, cat.color, cat.name);
    setEditingCategory(cat);
    setEditCatName(cat.name);
    setEditCatKind(cat.kind);
    setEditCatIcon(visual.iconKey);
    setEditCatColor(visual.color);
  };

  const saveEditCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/categories/${editingCategory.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editCatName.trim(),
        kind: editCatKind,
        icon: editCatIcon,
        color: editCatColor,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(
        typeof json.error === "string" ? json.error : "Gagal memperbarui kategori."
      );
      return;
    }
    setEditingCategory(null);
    setMsg("Kategori diperbarui.");
    await loadAll();
  };

  const toggleArchiveCategory = async (cat: Category) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/categories/${cat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_archived: !cat.is_archived }),
    });
    const json = await res.json().catch(() => ({}));
    setConfirmCatAction(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string"
          ? json.error
          : "Gagal mengubah arsip kategori."
      );
      return;
    }
    setMsg(cat.is_archived ? "Kategori diaktifkan kembali." : "Kategori diarsipkan.");
    await loadAll();
  };

  const deleteCategory = async (catId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/categories/${catId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmCatAction(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string"
          ? json.error
          : "Kategori tidak dapat dihapus."
      );
      return;
    }
    setMsg("Kategori dihapus.");
    await loadAll();
  };

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const amt = parseAmountInputToMinor(budgetAmt, "IDR");
    if (!amt || !budgetCatId) {
      setErr("Pilih kategori dan nominal anggaran yang valid.");
      return;
    }
    const res = await fetch("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category_id: budgetCatId,
        month_key: budgetMonth,
        amount_minor: amt,
      }),
    });
    if (res.ok) {
      setBudgetAmt("");
      setMsg("Anggaran disimpan.");
      await loadAll();
    } else {
      setErr("Gagal menyimpan anggaran.");
    }
  };

  const saveEditBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBudget) return;
    setErr(null);
    setMsg(null);
    const amt = parseAmountInputToMinor(editBudgetAmt, editingBudget.currency);
    if (!amt) {
      setErr("Nominal anggaran harus lebih dari nol.");
      return;
    }
    const res = await fetch(`/api/budgets/${editingBudget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount_minor: amt }),
    });
    if (!res.ok) {
      setErr("Gagal memperbarui anggaran.");
      return;
    }
    setEditingBudget(null);
    setMsg("Anggaran diperbarui.");
    await loadAll();
  };

  const deleteBudget = async (budgetId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/budgets/${budgetId}`, { method: "DELETE" });
    setConfirmBudgetDeleteId(null);
    if (!res.ok) {
      setErr("Gagal menghapus anggaran.");
      return;
    }
    setMsg("Anggaran dihapus. Transaksi tetap utuh.");
    await loadAll();
  };

  const saveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const target = parseAmountInputToMinor(goalTarget, "IDR");
    if (!target || !goalName.trim()) {
      setErr("Nama target dan nominal wajib valid.");
      return;
    }
    const res = await fetch("/api/savings-goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: goalName.trim(),
        target_amount_minor: target,
        linked_account_id: goalLinkedAcc || null,
      }),
    });
    if (res.ok) {
      setGoalName("");
      setGoalTarget("");
      setMsg("Target tabungan dibuat.");
      await loadAll();
    } else {
      setErr("Gagal membuat target tabungan.");
    }
  };

  const openEditGoal = (g: SavingsGoal) => {
    setErr(null);
    setMsg(null);
    setEditingGoal(g);
    setEditGoalName(g.name);
    setEditGoalTarget(minorToInputString(g.target_amount_minor, g.currency));
    setEditGoalSaved(minorToInputString(g.current_saved_minor, g.currency));
    setEditGoalLinkedAcc(g.linked_account_id ?? "");
    setEditGoalStatus(g.status ?? (g.is_archived ? "archived" : "active"));
  };

  const saveEditGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoal) return;
    setErr(null);
    setMsg(null);
    const target = parseAmountInputToMinor(editGoalTarget, editingGoal.currency);
    const saved = parseAmountInputToMinor(editGoalSaved || "0", editingGoal.currency, {
      allowZero: true,
    });
    if (!target || saved === null || !editGoalName.trim()) {
      setErr("Nama, target, dan progres wajib valid.");
      return;
    }
    const res = await fetch(`/api/savings-goals/${editingGoal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editGoalName.trim(),
        target_amount_minor: target,
        current_saved_minor: saved,
        linked_account_id: editGoalLinkedAcc || null,
        status: editGoalStatus,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(
        typeof json.error === "string"
          ? json.error
          : "Gagal memperbarui target tabungan."
      );
      return;
    }
    setEditingGoal(null);
    setMsg("Target tabungan diperbarui.");
    await loadAll();
  };

  const archiveGoal = async (g: SavingsGoal) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/savings-goals/${g.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: g.is_archived ? "active" : "archived" }),
    });
    const json = await res.json().catch(() => ({}));
    setConfirmGoalAction(null);
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal mengubah arsip target.");
      return;
    }
    setMsg(g.is_archived ? "Target diaktifkan kembali." : "Target diarsipkan.");
    await loadAll();
  };

  const deleteGoal = async (goalId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/savings-goals/${goalId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmGoalAction(null);
    if (!res.ok) {
      setErr(
        typeof json.error === "string" ? json.error : "Target tidak dapat dihapus."
      );
      return;
    }
    setMsg("Target tabungan dihapus.");
    await loadAll();
  };

  const catMap = new Map(categories.map((c) => [c.id, c]));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Manajemen keuangan"
        subtitle={`Buku ${currency} · saldo akun dihitung otomatis dari saldo awal dan transaksi posted`}
      />

      <div className="segment max-w-xl" role="group" aria-label={t("Manajemen keuangan")}>
        {(
          [
            { id: "accounts", label: "Akun" },
            { id: "categories", label: "Kategori" },
            { id: "budgets", label: "Anggaran" },
            { id: "goals", label: "Target" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className="option"
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      {tab === "accounts" && (
        <div className="grid gap-5 lg:grid-cols-[0.95fr_1.35fr]">
          <form onSubmit={createAccount} className="panel h-fit space-y-4 p-5 sm:p-6">
            <h2 className="text-base font-medium">{t("Tambah Akun")}</h2>
            <label className="field">
              <span>{t("Nama akun")}</span>
              <input
                type="text"
                required
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Nama akun (mis. Seabank / Jago)"
                className="control"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                <span>{t("Jenis akun")}</span>
                <select
                  aria-label="Tipe Akun"
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="control"
                >
                  <option value="bank">Bank</option>
                  <option value="ewallet">E-Wallet</option>
                  <option value="cash">Cash</option>
                  <option value="savings">Tabungan</option>
                  <option value="credit_card">Kartu Kredit / Paylater</option>
                  <option value="other">Lainnya</option>
                </select>
              </label>
              <label className="field">
                <span>
                  {t("Saldo awal")} ({currency})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={accOpening}
                  onChange={(e) => setAccOpening(e.target.value)}
                  placeholder={`Saldo awal (${currency})`}
                  className="control tabular-nums"
                />
              </label>
            </div>
            <button type="submit" className="cta w-full">
              <Plus size={16} aria-hidden="true" />
              <span>Simpan Akun</span>
            </button>
          </form>

          <section className="panel divide-y px-5 sm:px-6">
            {bookAccounts.length === 0 ? (
              <p className="py-8 text-center text-sm text-secondary">
                Belum ada akun pada buku {currency}.
              </p>
            ) : (
              bookAccounts.map((acc) => {
                const visual = resolveAccountVisual(acc.type);
                return (
                  <div
                    key={acc.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-4"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Tile icon={visual.icon} color={visual.color} />
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-medium">
                          <span
                            className={`truncate ${
                              acc.is_archived ? "line-through text-secondary" : ""
                            }`}
                          >
                            {acc.name}
                          </span>
                          {acc.is_archived && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-secondary">
                              {t("Diarsipkan")}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-secondary">
                          {t(visual.labelId)} · {t("Saldo awal")}{" "}
                          <PrivateMoney
                            minor={acc.opening_balance_minor}
                            currency={acc.currency}
                          />
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <PrivateMoney
                        minor={acc.current_balance_minor}
                        currency={acc.currency}
                        className="mr-1 font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => openEditAccount(acc)}
                        aria-label={`Edit akun ${acc.name}`}
                        className="round border"
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAccAction({ acc, kind: "archive" })
                        }
                        aria-label={
                          acc.is_archived
                            ? `Pulihkan akun ${acc.name}`
                            : `Arsipkan akun ${acc.name}`
                        }
                        className="round border"
                      >
                        {acc.is_archived ? (
                          <RefreshCw size={15} aria-hidden="true" />
                        ) : (
                          <Archive size={15} aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAccAction({ acc, kind: "delete" })
                        }
                        aria-label={`Hapus akun ${acc.name}`}
                        className="round border text-expense"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {otherBookAccountCount > 0 && (
              <p className="py-3 text-xs text-secondary">
                {otherBookAccountCount} akun berada di buku mata uang lain (tidak dikonversi).
              </p>
            )}
          </section>
        </div>
      )}

      {tab === "categories" && (
        <div className="grid gap-5 lg:grid-cols-[0.95fr_1.35fr]">
          <form onSubmit={createCategory} className="panel h-fit space-y-4 p-5 sm:p-6">
            <h2 className="text-base font-medium">{t("Tambah Kategori")}</h2>
            <label className="field">
              <span>{t("Jenis")}</span>
              <select
                value={catKind}
                onChange={(e) => setCatKind(e.target.value as CategoryKind)}
                className="control"
              >
                <option value="expense">{t("Pengeluaran")}</option>
                <option value="income">{t("Pemasukan")}</option>
              </select>
            </label>
            <CategoryPicker
              name={catName}
              onNameChange={setCatName}
              icon={catIcon}
              onIconChange={setCatIcon}
              color={catColor}
              onColorChange={setCatColor}
              namePlaceholder="Nama kategori (mis. Kesehatan)"
            />
            <button type="submit" className="cta w-full">
              <Plus size={16} aria-hidden="true" />
              <span>Simpan Kategori</span>
            </button>
          </form>

          <section className="panel divide-y px-5 sm:px-6">
            {categories.map((cat) => {
              const visual = resolveCategoryVisual(cat.icon, cat.color, cat.name);
              return (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-3 py-3.5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Tile circle icon={visual.icon} color={visual.color} />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 font-medium">
                        <span
                          className={`truncate ${
                            cat.is_archived ? "line-through text-secondary" : ""
                          }`}
                        >
                          {t(cat.name)}
                        </span>
                        {cat.is_archived && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-secondary">
                            {t("Diarsipkan")}
                          </span>
                        )}
                      </p>
                      <p className="text-xs capitalize text-secondary">
                        {cat.kind === "income" ? t("Pemasukan") : t("Pengeluaran")}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      aria-label={`Edit kategori ${cat.name}`}
                      className="round border"
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmCatAction({ cat, kind: "archive" })
                      }
                      aria-label={
                        cat.is_archived
                          ? `Pulihkan kategori ${cat.name}`
                          : `Arsipkan kategori ${cat.name}`
                      }
                      className="round border"
                    >
                      {cat.is_archived ? (
                        <RefreshCw size={15} aria-hidden="true" />
                      ) : (
                        <Archive size={15} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmCatAction({ cat, kind: "delete" })
                      }
                      aria-label={`Hapus kategori ${cat.name}`}
                      className="round border text-expense"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      )}

      {tab === "budgets" && (
        <div className="space-y-4">
          {currency !== "IDR" && (
            <p className="panel p-4 text-sm text-secondary">
              Anggaran bulanan saat ini tersimpan pada buku IDR untuk menjaga kompatibilitas skema server.
            </p>
          )}
          <div className="grid gap-5 lg:grid-cols-[0.95fr_1.35fr]">
            <form onSubmit={saveBudget} className="panel h-fit space-y-4 p-5 sm:p-6">
              <h2 className="text-base font-medium">{t("Tambah Anggaran")}</h2>
              <label className="field">
                <span>{t("Bulan transaksi")}</span>
                <input
                  type="month"
                  value={budgetMonth}
                  onChange={(e) => setBudgetMonth(e.target.value)}
                  className="control"
                />
              </label>
              <label className="field">
                <span>{t("Kategori")}</span>
                <select
                  value={budgetCatId}
                  onChange={(e) => setBudgetCatId(e.target.value)}
                  className="control"
                >
                  {categories
                    .filter((c) => c.kind === "expense" && !c.is_archived)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {t(c.name)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                <span>{t("Batas per bulan")} (IDR)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={budgetAmt}
                  onChange={(e) => setBudgetAmt(e.target.value)}
                  placeholder="Contoh: 1500000"
                  className="control tabular-nums"
                />
              </label>
              <button
                type="submit"
                disabled={currency !== "IDR"}
                className="cta w-full"
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t("Simpan Anggaran")}</span>
              </button>
            </form>

            <section className="panel divide-y px-5 sm:px-6">
              {bookBudgets.length === 0 ? (
                <p className="py-8 text-center text-sm text-secondary">
                  {t("Belum ada anggaran.")}
                </p>
              ) : (
                bookBudgets.map((b) => {
                  const cat = catMap.get(b.category_id);
                  const visual = resolveCategoryVisual(
                    cat?.icon,
                    cat?.color,
                    cat?.name
                  );
                  return (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-3 py-4"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <Tile circle icon={visual.icon} color={visual.color} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {t(cat?.name ?? b.category_id)}
                          </p>
                          <p className="text-xs text-secondary">{b.month_key}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <PrivateMoney
                          minor={b.amount_minor}
                          currency={b.currency}
                          className="mr-1 font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBudget(b);
                            setEditBudgetAmt(
                              minorToInputString(b.amount_minor, b.currency)
                            );
                          }}
                          aria-label={`Edit anggaran ${cat?.name ?? b.id}`}
                          className="round border"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBudgetDeleteId(b.id)}
                          aria-label={`Hapus anggaran ${cat?.name ?? b.id}`}
                          className="round border text-expense"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        </div>
      )}

      {tab === "goals" && (
        <div className="space-y-4">
          {currency !== "IDR" && (
            <p className="panel p-4 text-sm text-secondary">
              Target tabungan saat ini tersimpan pada buku IDR untuk menjaga kompatibilitas skema server.
            </p>
          )}
          <div className="grid gap-5 lg:grid-cols-[0.95fr_1.35fr]">
            <form onSubmit={saveGoal} className="panel h-fit space-y-4 p-5 sm:p-6">
              <h2 className="text-base font-medium">{t("Tambah Target")}</h2>
              <label className="field">
                <span>{t("Nama target")}</span>
                <input
                  type="text"
                  required
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Contoh: Dana darurat"
                  className="control"
                />
              </label>
              <label className="field">
                <span>{t("Target Tabungan")} (IDR)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder="Contoh: 15000000"
                  className="control tabular-nums"
                />
              </label>
              <label className="field">
                <span>Akun Tertaut (opsional)</span>
                <select
                  value={goalLinkedAcc}
                  onChange={(e) => setGoalLinkedAcc(e.target.value)}
                  className="control"
                >
                  <option value="">Manual</option>
                  {accounts
                    .filter((a) => a.currency === "IDR" && !a.is_archived)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={currency !== "IDR"}
                className="cta w-full"
              >
                <Plus size={16} aria-hidden="true" />
                <span>{t("Simpan Target")}</span>
              </button>
            </form>

            <section className="panel divide-y px-5 sm:px-6">
              {bookGoals.length === 0 ? (
                <p className="py-8 text-center text-sm text-secondary">
                  {t("Belum ada target tabungan.")}
                </p>
              ) : (
                bookGoals.map((g) => {
                  const status = g.status ?? (g.is_archived ? "archived" : "active");
                  const pct = Math.min(
                    100,
                    Math.round((g.current_saved_minor / g.target_amount_minor) * 100)
                  );
                  return (
                    <div
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="flex items-center gap-2 font-medium">
                          <span className="truncate">{g.name}</span>
                          {status === "completed" && (
                            <span className="inline-flex items-center gap-1 text-xs text-income">
                              <CheckCircle2 size={14} aria-hidden="true" />
                              {t("Tercapai")}
                            </span>
                          )}
                          {status !== "active" && status !== "completed" && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] capitalize text-secondary">
                              {status}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-secondary tabular-nums">
                          <PrivateMoney
                            minor={g.current_saved_minor}
                            currency={g.currency}
                          />{" "}
                          /{" "}
                          <PrivateMoney
                            minor={g.target_amount_minor}
                            currency={g.currency}
                          />{" "}
                          ({pct}%)
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditGoal(g)}
                          aria-label={`Edit target ${g.name}`}
                          className="round border"
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmGoalAction({ goal: g, kind: "archive" })
                          }
                          aria-label={
                            g.is_archived
                              ? `Pulihkan target ${g.name}`
                              : `Arsipkan target ${g.name}`
                          }
                          className="round border"
                        >
                          {g.is_archived ? (
                            <RefreshCw size={15} aria-hidden="true" />
                          ) : (
                            <Archive size={15} aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmGoalAction({ goal: g, kind: "delete" })
                          }
                          aria-label={`Hapus target ${g.name}`}
                          className="round border text-expense"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        </div>
      )}

      {editingAccount && (
        <Modal title="Edit Akun" close={() => setEditingAccount(null)}>
          <form onSubmit={saveEditAccount} className="space-y-4">
            <label className="field">
              <span>{t("Nama akun")}</span>
              <input
                type="text"
                required
                value={editAccName}
                onChange={(e) => setEditAccName(e.target.value)}
                className="control"
              />
            </label>
            <label className="field">
              <span>{t("Jenis akun")}</span>
              <select
                value={editAccType}
                onChange={(e) => setEditAccType(e.target.value as AccountType)}
                className="control"
              >
                <option value="bank">Bank</option>
                <option value="ewallet">E-Wallet</option>
                <option value="cash">Cash</option>
                <option value="savings">Tabungan</option>
                <option value="credit_card">Kartu Kredit / Paylater</option>
                <option value="other">Lainnya</option>
              </select>
            </label>
            <label className="field">
              <span>
                {t("Saldo awal")} ({editingAccount.currency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={editAccOpening}
                onChange={(e) => setEditAccOpening(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <label className="field">
              <span>{t("Alasan koreksi")}</span>
              <input
                type="text"
                value={editAccOpeningReason}
                onChange={(e) => setEditAccOpeningReason(e.target.value)}
                placeholder="Wajib diisi jika saldo awal berubah"
                className="control"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setEditingAccount(null)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmAccAction && (
        <ConfirmDialog
          title={
            confirmAccAction.kind === "delete"
              ? "Hapus akun?"
              : confirmAccAction.acc.is_archived
                ? "Pulihkan akun?"
                : "Arsipkan akun?"
          }
          message={
            confirmAccAction.kind === "delete"
              ? "Hanya akun tanpa riwayat transaksi yang dapat dihapus permanen."
              : "Akun yang diarsipkan mempertahankan seluruh riwayat transaksinya."
          }
          confirmLabel={
            confirmAccAction.kind === "delete"
              ? "Hapus"
              : confirmAccAction.acc.is_archived
                ? "Pulihkan"
                : "Arsipkan"
          }
          destructive={confirmAccAction.kind === "delete"}
          onConfirm={() =>
            confirmAccAction.kind === "delete"
              ? deleteAccount(confirmAccAction.acc.id)
              : toggleArchiveAccount(confirmAccAction.acc)
          }
          onCancel={() => setConfirmAccAction(null)}
        />
      )}

      {editingCategory && (
        <Modal title="Edit Kategori" close={() => setEditingCategory(null)}>
          <form onSubmit={saveEditCategory} className="space-y-4">
            <label className="field">
              <span>{t("Jenis")}</span>
              <select
                value={editCatKind}
                onChange={(e) => setEditCatKind(e.target.value as CategoryKind)}
                className="control"
              >
                <option value="expense">{t("Pengeluaran")}</option>
                <option value="income">{t("Pemasukan")}</option>
              </select>
            </label>
            <CategoryPicker
              name={editCatName}
              onNameChange={setEditCatName}
              icon={editCatIcon}
              onIconChange={setEditCatIcon}
              color={editCatColor}
              onColorChange={setEditCatColor}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setEditingCategory(null)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmCatAction && (
        <ConfirmDialog
          title={
            confirmCatAction.kind === "delete"
              ? "Hapus kategori?"
              : confirmCatAction.cat.is_archived
                ? "Pulihkan kategori?"
                : "Arsipkan kategori?"
          }
          message={
            confirmCatAction.kind === "delete"
              ? "Kategori dengan riwayat transaksi sebaiknya diarsipkan agar laporan tetap akurat."
              : "Kategori yang diarsipkan tetap menjaga histori transaksi."
          }
          confirmLabel={
            confirmCatAction.kind === "delete"
              ? "Hapus"
              : confirmCatAction.cat.is_archived
                ? "Pulihkan"
                : "Arsipkan"
          }
          destructive={confirmCatAction.kind === "delete"}
          onConfirm={() =>
            confirmCatAction.kind === "delete"
              ? deleteCategory(confirmCatAction.cat.id)
              : toggleArchiveCategory(confirmCatAction.cat)
          }
          onCancel={() => setConfirmCatAction(null)}
        />
      )}

      {editingBudget && (
        <Modal title="Edit Anggaran" close={() => setEditingBudget(null)}>
          <form onSubmit={saveEditBudget} className="space-y-4">
            <label className="field">
              <span>{t("Batas per bulan")} ({editingBudget.currency})</span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={editBudgetAmt}
                onChange={(e) => setEditBudgetAmt(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setEditingBudget(null)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmBudgetDeleteId && (
        <ConfirmDialog
          title="Hapus anggaran?"
          message="Hanya rencana anggaran yang dihapus. Transaksi dan saldo akun tidak berubah."
          confirmLabel="Hapus"
          destructive
          onConfirm={() => deleteBudget(confirmBudgetDeleteId)}
          onCancel={() => setConfirmBudgetDeleteId(null)}
        />
      )}

      {editingGoal && (
        <Modal title="Edit Target" close={() => setEditingGoal(null)}>
          <form onSubmit={saveEditGoal} className="space-y-4">
            <label className="field">
              <span>{t("Nama target")}</span>
              <input
                type="text"
                required
                value={editGoalName}
                onChange={(e) => setEditGoalName(e.target.value)}
                className="control"
              />
            </label>
            <label className="field">
              <span>{t("Target Tabungan")} ({editingGoal.currency})</span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={editGoalTarget}
                onChange={(e) => setEditGoalTarget(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <label className="field">
              <span>Terkumpul ({editingGoal.currency})</span>
              <input
                type="text"
                inputMode="decimal"
                value={editGoalSaved}
                onChange={(e) => setEditGoalSaved(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <label className="field">
              <span>{t("Status")}</span>
              <select
                value={editGoalStatus}
                onChange={(e) =>
                  setEditGoalStatus(e.target.value as SavingsGoalStatus)
                }
                className="control"
              >
                <option value="active">{t("Aktif")}</option>
                <option value="completed">{t("Tercapai")}</option>
                <option value="cancelled">Dibatalkan</option>
                <option value="archived">{t("Diarsipkan")}</option>
              </select>
            </label>
            <label className="field">
              <span>Akun Tertaut</span>
              <select
                value={editGoalLinkedAcc}
                onChange={(e) => setEditGoalLinkedAcc(e.target.value)}
                className="control"
              >
                <option value="">Manual</option>
                {accounts
                  .filter((a) => a.currency === editingGoal.currency)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setEditingGoal(null)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmGoalAction && (
        <ConfirmDialog
          title={
            confirmGoalAction.kind === "delete"
              ? "Hapus target?"
              : confirmGoalAction.goal.is_archived
                ? "Pulihkan target?"
                : "Arsipkan target?"
          }
          message={
            confirmGoalAction.kind === "delete"
              ? "Target yang memiliki progres atau riwayat selesai/batal hanya dapat diarsipkan."
              : "Target yang diarsipkan dapat dikelola kembali dari daftar."
          }
          confirmLabel={
            confirmGoalAction.kind === "delete"
              ? "Hapus"
              : confirmGoalAction.goal.is_archived
                ? "Pulihkan"
                : "Arsipkan"
          }
          destructive={confirmGoalAction.kind === "delete"}
          onConfirm={() =>
            confirmGoalAction.kind === "delete"
              ? deleteGoal(confirmGoalAction.goal.id)
              : archiveGoal(confirmGoalAction.goal)
          }
          onCancel={() => setConfirmGoalAction(null)}
        />
      )}
    </div>
  );
}
