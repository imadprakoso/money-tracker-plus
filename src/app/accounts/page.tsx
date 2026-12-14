"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, Plus, RefreshCw } from "lucide-react";
import type { Account, AccountType, Budget, Category, CategoryKind, SavingsGoal } from "@/domain/types";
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

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [accRes, catRes, budRes, goalRes] = await Promise.all([
      fetch("/api/accounts?includeArchived=true").then((r) => r.json()),
      fetch("/api/categories?includeArchived=true").then((r) => r.json()),
      fetch(`/api/budgets?month=${encodeURIComponent(budgetMonth)}`).then((r) => r.json()),
      fetch("/api/savings-goals").then((r) => r.json()),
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
    await fetch(`/api/accounts/${acc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_archived: !acc.is_archived }),
    });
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
    await fetch(`/api/categories/${cat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_archived: !cat.is_archived }),
    });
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
              <div key={acc.id} className="p-3.5 flex items-center justify-between gap-2">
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
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-bold tabular-nums">
                    {formatMoney(acc.current_balance_minor, acc.currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleArchiveAccount(acc)}
                    title={acc.is_archived ? "Aktifkan kembali" : "Arsipkan akun"}
                    className="p-2 rounded-lg border border-cardBorder text-mutedForeground hover:bg-muted touch-target"
                  >
                    {acc.is_archived ? <RefreshCw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                  </button>
                </div>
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
              <div key={cat.id} className="p-3 flex items-center justify-between gap-2">
                <div>
                  <div className={`text-sm font-medium ${cat.is_archived ? "line-through text-mutedForeground" : ""}`}>
                    {cat.name}
                  </div>
                  <div className="text-xs text-mutedForeground capitalize">{cat.kind}</div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleArchiveCategory(cat)}
                  className="px-2.5 py-1.5 rounded-lg border border-cardBorder text-xs touch-target"
                >
                  {cat.is_archived ? "Aktifkan" : "Arsipkan"}
                </button>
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
                <div key={b.id} className="py-2 flex justify-between text-xs">
                  <span>{catNameMap.get(b.category_id) || "Kategori"} ({b.month_key})</span>
                  <span className="font-semibold tabular-nums">{formatMoney(b.amount_minor)}</span>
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
              {goals.map((g) => (
                <div key={g.id} className="py-2 flex justify-between text-xs">
                  <span>{g.name}</span>
                  <span className="font-semibold tabular-nums">{formatMoney(g.target_amount_minor)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
