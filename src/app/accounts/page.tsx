"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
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
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { getCurrentJakartaMonthKey } from "@/domain/dates";

export default function AccountsPage() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<"accounts" | "categories" | "budgets">(
    sp.get("tab") === "budgets"
      ? "budgets"
      : sp.get("tab") === "categories"
        ? "categories"
        : "accounts"
  );

  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);

  // New Account form
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("bank");
  const [accOpening, setAccOpening] = useState("0");

  // New Category form
  const [catName, setCatName] = useState("");
  const [catKind, setCatKind] = useState<CategoryKind>("expense");

  // Budget form
  const [budgetCatId, setBudgetCatId] = useState("");
  const [budgetMonth, setBudgetMonth] = useState(() => getCurrentJakartaMonthKey());
  const [budgetAmt, setBudgetAmt] = useState("");

  // Goal form
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalLinkedAcc, setGoalLinkedAcc] = useState("");

  // Edit / confirmation states (Batch 1 Accounts & Categories)
  const [editingAccount, setEditingAccount] = useState<AccountWithBalance | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccType, setEditAccType] = useState<AccountType>("bank");
  const [editAccOpening, setEditAccOpening] = useState("");
  const [editAccOpeningReason, setEditAccOpeningReason] = useState("");
  const [confirmAccAction, setConfirmAccAction] = useState<{ id: string; kind: "archive" | "delete" } | null>(null);

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatKind, setEditCatKind] = useState<CategoryKind>("expense");
  const [confirmCatAction, setConfirmCatAction] = useState<{ id: string; kind: "archive" | "delete" } | null>(null);

  // Batch 2 Budget & Goal edit/delete states
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetAmt, setEditBudgetAmt] = useState("");
  const [confirmBudgetDeleteId, setConfirmBudgetDeleteId] = useState<string | null>(null);

  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editGoalName, setEditGoalName] = useState("");
  const [editGoalTarget, setEditGoalTarget] = useState("");
  const [editGoalLinkedAcc, setEditGoalLinkedAcc] = useState("");
  const [editGoalStatus, setEditGoalStatus] = useState<SavingsGoalStatus>("active");
  const [confirmGoalAction, setConfirmGoalAction] = useState<{ id: string; kind: "archive" | "delete" } | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [accRes, catRes, budRes, goalRes] = await Promise.all([
      fetch("/api/accounts?includeArchived=true").then((r) => r.json()),
      fetch("/api/categories?includeArchived=true").then((r) => r.json()),
      fetch(`/api/budgets?month=${encodeURIComponent(budgetMonth)}`).then((r) => r.json()),
      fetch("/api/savings-goals?includeArchived=true").then((r) => r.json()),
    ]);
    const accs: AccountWithBalance[] = accRes.accounts ?? [];
    const cats: Category[] = catRes.categories ?? [];
    setAccounts(accs);
    setCategories(cats);
    setBudgets(budRes.budgets ?? []);
    setGoals(goalRes.goals ?? []);
    if (!budgetCatId) {
      setBudgetCatId(cats.find((c) => c.kind === "expense" && !c.is_archived)?.id ?? "");
    }
    if (!goalLinkedAcc && accs[0]) {
      setGoalLinkedAcc(accs[0].id);
    }
  }, [budgetMonth, budgetCatId, goalLinkedAcc]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const openingMinor = accOpening.trim() === "0" || !accOpening.trim() ? 0 : parseIdrAmount(accOpening);
    if (openingMinor === null) {
      setErr("Saldo awal tidak valid.");
      return;
    }
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: accName,
        type: accType,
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
      setErr(typeof json.error === "string" ? json.error : "Gagal mengubah status arsip akun.");
      return;
    }
    setMsg(acc.is_archived ? "Akun diaktifkan kembali." : "Akun diarsipkan.");
    await loadAll();
  };

  const openEditAccount = (acc: AccountWithBalance) => {
    setErr(null);
    setMsg(null);
    setEditingAccount(acc);
    setEditAccName(acc.name);
    setEditAccType(acc.type);
    setEditAccOpening(String(acc.opening_balance_minor));
    setEditAccOpeningReason("");
  };

  const saveEditAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setErr(null);
    setMsg(null);
    const parsedOpening =
      editAccOpening.trim() === "0" || !editAccOpening.trim() ? 0 : parseIdrAmount(editAccOpening);
    if (parsedOpening === null) {
      setErr("Saldo awal tidak valid.");
      return;
    }
    const openingChanged = parsedOpening !== editingAccount.opening_balance_minor;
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

  const deleteAccount = async (accId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/accounts/${accId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmAccAction(null);
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Akun tidak dapat dihapus.");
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
      body: JSON.stringify({ name: catName, kind: catKind }),
    });
    if (!res.ok) {
      setErr("Gagal membuat kategori.");
      return;
    }
    setCatName("");
    setMsg("Kategori baru ditambahkan.");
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
      setErr(typeof json.error === "string" ? json.error : "Gagal mengubah arsip kategori.");
      return;
    }
    setMsg(cat.is_archived ? "Kategori diaktifkan kembali." : "Kategori diarsipkan.");
    await loadAll();
  };

  const openEditCategory = (cat: Category) => {
    setErr(null);
    setMsg(null);
    setEditingCategory(cat);
    setEditCatName(cat.name);
    setEditCatKind(cat.kind);
  };

  const saveEditCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/categories/${editingCategory.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editCatName.trim(), kind: editCatKind }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal memperbarui kategori.");
      return;
    }
    setEditingCategory(null);
    setMsg("Kategori diperbarui.");
    await loadAll();
  };

  const deleteCategory = async (catId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/categories/${catId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmCatAction(null);
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Kategori tidak dapat dihapus.");
      return;
    }
    setMsg("Kategori dihapus.");
    await loadAll();
  };

  const openEditBudget = (b: Budget) => {
    setErr(null);
    setMsg(null);
    setEditingBudget(b);
    setEditBudgetAmt(String(b.amount_minor));
  };

  const saveEditBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBudget) return;
    setErr(null);
    setMsg(null);
    const amt = parseIdrAmount(editBudgetAmt);
    if (!amt) {
      setErr("Nominal budget harus valid (> 0).");
      return;
    }
    const res = await fetch(`/api/budgets/${editingBudget.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount_minor: amt }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal memperbarui budget.");
      return;
    }
    setEditingBudget(null);
    setMsg("Budget diperbarui.");
    await loadAll();
  };

  const deleteBudget = async (budgetId: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/budgets/${budgetId}`, { method: "DELETE" });
    const json = await res.json().catch(() => ({}));
    setConfirmBudgetDeleteId(null);
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal menghapus budget.");
      return;
    }
    setMsg("Budget dihapus (transaksi tetap utuh).");
    await loadAll();
  };

  const openEditGoal = (g: SavingsGoal) => {
    setErr(null);
    setMsg(null);
    setEditingGoal(g);
    setEditGoalName(g.name);
    setEditGoalTarget(String(g.target_amount_minor));
    setEditGoalLinkedAcc(g.linked_account_id ?? "");
    setEditGoalStatus(g.status ?? (g.is_archived ? "archived" : "active"));
  };

  const saveEditGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGoal) return;
    setErr(null);
    setMsg(null);
    const target = parseIdrAmount(editGoalTarget);
    if (!target || !editGoalName.trim()) {
      setErr("Nama dan nominal target wajib valid.");
      return;
    }
    const res = await fetch(`/api/savings-goals/${editingGoal.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editGoalName.trim(),
        target_amount_minor: target,
        linked_account_id: editGoalLinkedAcc || null,
        status: editGoalStatus,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal memperbarui target tabungan.");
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
      setErr(typeof json.error === "string" ? json.error : "Target tidak dapat dihapus.");
      return;
    }
    setMsg("Target tabungan dihapus.");
    await loadAll();
  };

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const amt = parseIdrAmount(budgetAmt);
    if (!amt || !budgetCatId) {
      setErr("Pilih kategori dan nominal budget valid.");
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
      setMsg("Budget disimpan.");
      await loadAll();
    }
  };

  const saveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const target = parseIdrAmount(goalTarget);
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
    }
  };

  const catNameMap = new Map(categories.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Akun, Kategori &amp; Budget</h1>
        <p className="text-xs text-mutedForeground">
          Saldo akun diturunkan otomatis dari saldo awal + transaksi posted.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted border border-cardBorder max-w-md">
        {(
          [
            { id: "accounts", label: "Akun" },
            { id: "categories", label: "Kategori" },
            { id: "budgets", label: "Budget & Target" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`py-2 rounded-lg text-xs font-semibold touch-target ${
              tab === t.id ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {err && <div className="p-3 rounded-xl border border-red-300 bg-red-50 text-xs text-red-700">{err}</div>}
      {msg && <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-xs text-emerald-700">{msg}</div>}

      {/* ACCOUNTS TAB */}
      {tab === "accounts" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={createAccount} className="rounded-xl border border-cardBorder bg-card p-4 space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Tambah Akun Baru</h2>
            <input
              type="text"
              required
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="Nama akun (mis. Seabank / Jago)"
              className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Tipe Akun"
                value={accType}
                onChange={(e) => setAccType(e.target.value as AccountType)}
                className="px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              >
                <option value="bank">Bank</option>
                <option value="ewallet">E-Wallet</option>
                <option value="cash">Cash</option>
                <option value="savings">Tabungan</option>
                <option value="credit_card">Kartu Kredit / Paylater</option>
                <option value="other">Lainnya</option>
              </select>
              <input
                type="text"
                value={accOpening}
                onChange={(e) => setAccOpening(e.target.value)}
                placeholder="Saldo awal (IDR)"
                className="px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm tabular-nums touch-target"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Akun</span>
            </button>
          </form>

          <div className="rounded-xl border border-cardBorder bg-card divide-y divide-cardBorder">
            {accounts.map((acc) => (
              <div key={acc.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium flex items-center gap-2">
                      <span className={acc.is_archived ? "line-through text-mutedForeground" : ""}>
                        {acc.name}
                      </span>
                      {acc.is_archived && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-mutedForeground">
                          Arsip
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-mutedForeground capitalize">
                      {acc.type.replace("_", " ")} • Saldo awal {formatMoney(acc.opening_balance_minor, acc.currency)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-sm font-bold tabular-nums">
                      {formatMoney(acc.current_balance_minor, acc.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditAccount(acc)}
                      aria-label={`Edit akun ${acc.name}`}
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAccAction({ id: acc.id, kind: "archive" })}
                      title={acc.is_archived ? "Aktifkan kembali" : "Arsipkan akun"}
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      {acc.is_archived ? <RefreshCw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAccAction({ id: acc.id, kind: "delete" })}
                      aria-label={`Hapus akun ${acc.name}`}
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmAccAction?.id === acc.id && (
                  <div className="flex items-center gap-2 text-xs pt-1">
                    <span className="text-mutedForeground">
                      {confirmAccAction.kind === "delete"
                        ? "Hapus akun permanen?"
                        : acc.is_archived
                          ? "Aktifkan kembali akun?"
                          : "Arsipkan akun ini?"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        confirmAccAction.kind === "delete"
                          ? deleteAccount(acc.id)
                          : toggleArchiveAccount(acc)
                      }
                      className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold"
                    >
                      Yakin
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAccAction(null)}
                      className="px-2.5 py-1 rounded-lg border border-cardBorder"
                    >
                      Batal
                    </button>
                  </div>
                )}

                {editingAccount?.id === acc.id && (
                  <form onSubmit={saveEditAccount} className="space-y-2 pt-2 border-t border-cardBorder text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={editAccName}
                        onChange={(e) => setEditAccName(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm"
                      />
                      <select
                        value={editAccType}
                        onChange={(e) => setEditAccType(e.target.value as AccountType)}
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm"
                      >
                        <option value="bank">Bank</option>
                        <option value="ewallet">E-Wallet</option>
                        <option value="cash">Cash</option>
                        <option value="savings">Tabungan</option>
                        <option value="credit_card">Kartu Kredit / Paylater</option>
                        <option value="other">Lainnya</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editAccOpening}
                        onChange={(e) => setEditAccOpening(e.target.value)}
                        placeholder="Saldo awal (IDR)"
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm tabular-nums"
                      />
                      <input
                        type="text"
                        value={editAccOpeningReason}
                        onChange={(e) => setEditAccOpeningReason(e.target.value)}
                        placeholder="Alasan koreksi saldo awal (bila berubah)"
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-primaryForeground font-semibold">
                        Simpan
                      </button>
                      <button type="button" onClick={() => setEditingAccount(null)} className="px-3 py-1.5 rounded-lg border border-cardBorder">
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {tab === "categories" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={createCategory} className="rounded-xl border border-cardBorder bg-card p-4 space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Tambah Kategori Baru</h2>
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nama kategori (mis. Skincare / Investasi)"
              className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            />
            <select
              aria-label="Jenis Kategori"
              value={catKind}
              onChange={(e) => setCatKind(e.target.value as CategoryKind)}
              className="w-full px-3 py-2.5 rounded-lg border border-cardBorder bg-background text-sm touch-target"
            >
              <option value="expense">Pengeluaran (Expense)</option>
              <option value="income">Pemasukan (Income)</option>
            </select>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan Kategori</span>
            </button>
          </form>

          <div className="rounded-xl border border-cardBorder bg-card divide-y divide-cardBorder">
            {categories.map((cat) => (
              <div key={cat.id} className="p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className={`text-sm font-medium ${cat.is_archived ? "line-through text-mutedForeground" : ""}`}>
                      {cat.name}
                    </div>
                    <div className="text-xs text-mutedForeground capitalize">{cat.kind}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      aria-label={`Edit kategori ${cat.name}`}
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCatAction({ id: cat.id, kind: "archive" })}
                      className="px-2.5 py-1.5 rounded-lg border border-cardBorder text-xs touch-target"
                    >
                      {cat.is_archived ? "Aktifkan" : "Arsipkan"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCatAction({ id: cat.id, kind: "delete" })}
                      aria-label={`Hapus kategori ${cat.name}`}
                      className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmCatAction?.id === cat.id && (
                  <div className="flex items-center gap-2 text-xs pt-1">
                    <span className="text-mutedForeground">
                      {confirmCatAction.kind === "delete"
                        ? "Hapus kategori permanen?"
                        : cat.is_archived
                          ? "Aktifkan kembali kategori?"
                          : "Arsipkan kategori ini?"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        confirmCatAction.kind === "delete"
                          ? deleteCategory(cat.id)
                          : toggleArchiveCategory(cat)
                      }
                      className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold"
                    >
                      Yakin
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCatAction(null)}
                      className="px-2.5 py-1 rounded-lg border border-cardBorder"
                    >
                      Batal
                    </button>
                  </div>
                )}

                {editingCategory?.id === cat.id && (
                  <form onSubmit={saveEditCategory} className="space-y-2 pt-2 border-t border-cardBorder text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={editCatName}
                        onChange={(e) => setEditCatName(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm"
                      />
                      <select
                        value={editCatKind}
                        onChange={(e) => setEditCatKind(e.target.value as CategoryKind)}
                        className="px-2.5 py-1.5 rounded-lg border border-cardBorder bg-background text-sm"
                      >
                        <option value="expense">Expense</option>
                        <option value="income">Income</option>
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <button type="submit" className="px-3 py-1.5 rounded-lg bg-primary text-primaryForeground font-semibold">
                        Simpan
                      </button>
                      <button type="button" onClick={() => setEditingCategory(null)} className="px-3 py-1.5 rounded-lg border border-cardBorder">
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* BUDGETS & GOALS TAB */}
      {tab === "budgets" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
            <h2 className="text-sm font-semibold">Budget Bulanan</h2>
            <form onSubmit={saveBudget} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="month"
                  value={budgetMonth}
                  onChange={(e) => setBudgetMonth(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                />
                <select
                  value={budgetCatId}
                  onChange={(e) => setBudgetCatId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                >
                  {categories
                    .filter((c) => c.kind === "expense" && !c.is_archived)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
              <input
                type="text"
                value={budgetAmt}
                onChange={(e) => setBudgetAmt(e.target.value)}
                placeholder="Batas budget (mis. 1500000 atau 1,5 juta)"
                className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                Simpan Budget
              </button>
            </form>
            <div className="divide-y divide-cardBorder pt-2">
              {budgets.map((b) => (
                <div key={b.id} className="py-2 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span>{catNameMap.get(b.category_id) || "Kategori"} ({b.month_key})</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold tabular-nums">{formatMoney(b.amount_minor)}</span>
                      <button
                        type="button"
                        onClick={() => openEditBudget(b)}
                        aria-label="Edit budget"
                        className="p-1.5 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBudgetDeleteId(b.id)}
                        aria-label="Hapus budget"
                        className="p-1.5 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  {confirmBudgetDeleteId === b.id && (
                    <div className="flex items-center gap-2">
                      <span className="text-mutedForeground">Reset/hapus budget?</span>
                      <button type="button" onClick={() => deleteBudget(b.id)} className="px-2 py-1 rounded bg-red-600 text-white font-semibold">
                        Yakin
                      </button>
                      <button type="button" onClick={() => setConfirmBudgetDeleteId(null)} className="px-2 py-1 rounded border border-cardBorder">
                        Batal
                      </button>
                    </div>
                  )}
                  {editingBudget?.id === b.id && (
                    <form onSubmit={saveEditBudget} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editBudgetAmt}
                        onChange={(e) => setEditBudgetAmt(e.target.value)}
                        className="flex-1 px-2 py-1 rounded border border-cardBorder bg-background tabular-nums"
                      />
                      <button type="submit" className="px-2.5 py-1 rounded bg-primary text-primaryForeground font-semibold">
                        Simpan
                      </button>
                      <button type="button" onClick={() => setEditingBudget(null)} className="px-2 py-1 rounded border border-cardBorder">
                        Batal
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-cardBorder bg-card p-4 space-y-3">
            <h2 className="text-sm font-semibold">Target Tabungan</h2>
            <form onSubmit={saveGoal} className="space-y-2.5">
              <input
                type="text"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                placeholder="Nama target (mis. Dana Darurat)"
                className="w-full px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  placeholder="Target nominal"
                  className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                />
                <select
                  value={goalLinkedAcc}
                  onChange={(e) => setGoalLinkedAcc(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-cardBorder bg-background text-sm touch-target"
                >
                  {accounts.filter((a) => !a.is_archived).map((a) => (
                    <option key={a.id} value={a.id}>
                      Link: {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                Tambah Target
              </button>
            </form>
            <div className="divide-y divide-cardBorder pt-2">
              {goals.map((g) => {
                const status = g.status ?? (g.is_archived ? "archived" : "active");
                return (
                  <div key={g.id} className="py-2 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`truncate ${g.is_archived ? "line-through text-mutedForeground" : ""}`}>{g.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-mutedForeground capitalize">
                          {status}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-semibold tabular-nums">{formatMoney(g.target_amount_minor)}</span>
                        <button
                          type="button"
                          onClick={() => openEditGoal(g)}
                          aria-label={`Edit target ${g.name}`}
                          className="p-1.5 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmGoalAction({ id: g.id, kind: "archive" })}
                          className="px-2 py-1 rounded-lg border border-cardBorder"
                        >
                          {g.is_archived ? "Aktifkan" : "Arsipkan"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmGoalAction({ id: g.id, kind: "delete" })}
                          aria-label={`Hapus target ${g.name}`}
                          className="p-1.5 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {confirmGoalAction?.id === g.id && (
                      <div className="flex items-center gap-2">
                        <span className="text-mutedForeground">
                          {confirmGoalAction.kind === "delete"
                            ? "Hapus target tabungan?"
                            : g.is_archived
                              ? "Aktifkan kembali target?"
                              : "Arsipkan target tabungan?"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            confirmGoalAction.kind === "delete" ? deleteGoal(g.id) : archiveGoal(g)
                          }
                          className="px-2 py-1 rounded bg-red-600 text-white font-semibold"
                        >
                          Yakin
                        </button>
                        <button type="button" onClick={() => setConfirmGoalAction(null)} className="px-2 py-1 rounded border border-cardBorder">
                          Batal
                        </button>
                      </div>
                    )}
                    {editingGoal?.id === g.id && (
                      <form onSubmit={saveEditGoal} className="space-y-1.5 pt-1 border-t border-cardBorder">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={editGoalName}
                            onChange={(e) => setEditGoalName(e.target.value)}
                            className="px-2 py-1 rounded border border-cardBorder bg-background"
                          />
                          <input
                            type="text"
                            value={editGoalTarget}
                            onChange={(e) => setEditGoalTarget(e.target.value)}
                            className="px-2 py-1 rounded border border-cardBorder bg-background tabular-nums"
                          />
                          <select
                            value={editGoalLinkedAcc}
                            onChange={(e) => setEditGoalLinkedAcc(e.target.value)}
                            className="px-2 py-1 rounded border border-cardBorder bg-background"
                          >
                            <option value="">Tanpa akun tertaut</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={editGoalStatus}
                            onChange={(e) => setEditGoalStatus(e.target.value as SavingsGoalStatus)}
                            className="px-2 py-1 rounded border border-cardBorder bg-background"
                          >
                            <option value="active">Active</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                            <option value="archived">Archived</option>
                          </select>
                        </div>
                        <div className="flex gap-2">
                          <button type="submit" className="px-2.5 py-1 rounded bg-primary text-primaryForeground font-semibold">
                            Simpan
                          </button>
                          <button type="button" onClick={() => setEditingGoal(null)} className="px-2 py-1 rounded border border-cardBorder">
                            Batal
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
