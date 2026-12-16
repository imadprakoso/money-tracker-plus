"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  FolderKanban,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Tag,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import type {
  AccountType,
  Budget,
  Category,
  CategoryKind,
  SavingsGoal,
  SavingsGoalStatus,
  Transaction,
} from "@/domain/types";
import type { AccountWithBalance, MonthlyReportSummary } from "@/domain/ledger";
import { formatMoney, parseIdrAmount } from "@/domain/money";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineFeedback } from "@/components/ui/InlineFeedback";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import {
  getAccountTypeLabel,
  getAllowedGoalTransitions,
  getGoalStatusLabel,
  isGoalSafelyDeletable,
} from "@/components/ui/formatters";

export default function AccountsPage() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<"accounts" | "categories" | "budgets">(
    sp.get("tab") === "budgets"
      ? "budgets"
      : sp.get("tab") === "categories"
        ? "categories"
        : "accounts"
  );

  useEffect(() => {
    const param = sp.get("tab");
    if (param === "budgets") setTab("budgets");
    else if (param === "categories") setTab("categories");
    else if (param === "accounts") setTab("accounts");
  }, [sp]);

  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<MonthlyReportSummary | null>(null);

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

  // Edit states
  const [editingAccount, setEditingAccount] = useState<AccountWithBalance | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccType, setEditAccType] = useState<AccountType>("bank");
  const [editAccOpening, setEditAccOpening] = useState("");
  const [editAccOpeningReason, setEditAccOpeningReason] = useState("");

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatKind, setEditCatKind] = useState<CategoryKind>("expense");

  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetAmt, setEditBudgetAmt] = useState("");

  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editGoalName, setEditGoalName] = useState("");
  const [editGoalTarget, setEditGoalTarget] = useState("");
  const [editGoalLinkedAcc, setEditGoalLinkedAcc] = useState("");
  const [editGoalStatus, setEditGoalStatus] = useState<SavingsGoalStatus>("active");

  // Modal confirmation state
  const [dialogAction, setDialogAction] = useState<
    | { type: "archive_acc" | "delete_acc"; acc: AccountWithBalance }
    | { type: "archive_cat" | "delete_cat"; cat: Category }
    | { type: "delete_budget"; budget: Budget }
    | { type: "archive_goal" | "delete_goal"; goal: SavingsGoal }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const initializedDefaultsRef = useRef(false);

  const loadAll = useCallback(async () => {
    const [accRes, catRes, budRes, goalRes, txRes, dashRes] = await Promise.all([
      fetch("/api/accounts?includeArchived=true").then((r) => r.json()),
      fetch("/api/categories?includeArchived=true").then((r) => r.json()),
      fetch(`/api/budgets?month=${encodeURIComponent(budgetMonth)}`).then((r) => r.json()),
      fetch("/api/savings-goals?includeArchived=true").then((r) => r.json()),
      fetch("/api/transactions").then((r) => r.json()).catch(() => ({ transactions: [] })),
      fetch(`/api/dashboard?month=${encodeURIComponent(budgetMonth)}`).then((r) => r.json()).catch(() => ({ summary: null })),
    ]);
    const accs: AccountWithBalance[] = accRes.accounts ?? [];
    const cats: Category[] = catRes.categories ?? [];
    setAccounts(accs);
    setCategories(cats);
    setBudgets(budRes.budgets ?? []);
    setGoals(goalRes.goals ?? []);
    setTransactions(txRes.transactions ?? []);
    setSummary(dashRes.summary ?? null);

    if (!initializedDefaultsRef.current) {
      initializedDefaultsRef.current = true;
      setBudgetCatId(cats.find((c) => c.kind === "expense" && !c.is_archived)?.id ?? "");
      setGoalLinkedAcc(accs.find((a) => !a.is_archived)?.id ?? "");
    }
  }, [budgetMonth]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Usage sets derived from loaded records to disable destructive delete on historical entities
  const usedAccountIds = new Set<string>();
  for (const t of transactions) {
    if (t.account_id) usedAccountIds.add(t.account_id);
    if (t.destination_account_id) usedAccountIds.add(t.destination_account_id);
  }
  for (const g of goals) {
    if (g.linked_account_id) usedAccountIds.add(g.linked_account_id);
  }

  const usedCategoryIds = new Set<string>();
  for (const t of transactions) {
    if (t.category_id) usedCategoryIds.add(t.category_id);
    if (t.splits) {
      for (const s of t.splits) {
        if (s.category_id) usedCategoryIds.add(s.category_id);
      }
    }
  }
  for (const b of budgets) {
    if (b.category_id) usedCategoryIds.add(b.category_id);
  }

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
    if (openingChanged && !editAccOpeningReason.trim()) {
      setErr("Perubahan saldo awal wajib menyertakan alasan eksplisit.");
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
    setMsg("Data akun diperbarui.");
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
      setMsg("Budget bulanan disimpan.");
      await loadAll();
    } else {
      setErr("Gagal menyimpan budget.");
    }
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
      setErr("Nominal budget harus lebih dari 0.");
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
    } else {
      setErr("Gagal membuat target tabungan.");
    }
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

  const executeDialog = async () => {
    if (!dialogAction) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      if (dialogAction.type === "archive_acc") {
        const res = await fetch(`/api/accounts/${dialogAction.acc.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_archived: !dialogAction.acc.is_archived }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal mengubah status arsip akun.");
          return;
        }
        setMsg(dialogAction.acc.is_archived ? "Akun diaktifkan kembali." : "Akun diarsipkan.");
      } else if (dialogAction.type === "delete_acc") {
        const res = await fetch(`/api/accounts/${dialogAction.acc.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Akun tidak dapat dihapus.");
          return;
        }
        setMsg("Akun dihapus.");
      } else if (dialogAction.type === "archive_cat") {
        const res = await fetch(`/api/categories/${dialogAction.cat.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_archived: !dialogAction.cat.is_archived }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal mengubah arsip kategori.");
          return;
        }
        setMsg(dialogAction.cat.is_archived ? "Kategori diaktifkan kembali." : "Kategori diarsipkan.");
      } else if (dialogAction.type === "delete_cat") {
        const res = await fetch(`/api/categories/${dialogAction.cat.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Kategori tidak dapat dihapus.");
          return;
        }
        setMsg("Kategori dihapus.");
      } else if (dialogAction.type === "delete_budget") {
        const res = await fetch(`/api/budgets/${dialogAction.budget.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal menghapus budget.");
          return;
        }
        setMsg("Budget dihapus (histori transaksi tetap utuh).");
      } else if (dialogAction.type === "archive_goal") {
        const res = await fetch(`/api/savings-goals/${dialogAction.goal.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: dialogAction.goal.is_archived ? "active" : "archived",
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Gagal mengubah arsip target.");
          return;
        }
        setMsg(dialogAction.goal.is_archived ? "Target diaktifkan kembali." : "Target diarsipkan.");
      } else if (dialogAction.type === "delete_goal") {
        const res = await fetch(`/api/savings-goals/${dialogAction.goal.id}`, { method: "DELETE" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(typeof json.error === "string" ? json.error : "Target tidak dapat dihapus.");
          return;
        }
        setMsg("Target tabungan dihapus.");
      }
      setDialogAction(null);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const catNameMap = new Map(categories.map((c) => [c.id, c.name]));
  const accNameMap = new Map(accounts.map((a) => [a.id, a.name]));
  const budgetUsageMap = new Map((summary?.budget_usage ?? []).map((b) => [b.budget_id, b]));
  const goalProgressMap = new Map((summary?.savings_progress ?? []).map((g) => [g.id, g]));

  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const archivedAccounts = accounts.filter((a) => a.is_archived);
  const expenseCategories = categories.filter((c) => c.kind === "expense");
  const incomeCategories = categories.filter((c) => c.kind === "income");
  const activeGoals = goals.filter((g) => (g.status ?? (g.is_archived ? "archived" : "active")) === "active");
  const inactiveGoals = goals.filter((g) => (g.status ?? (g.is_archived ? "archived" : "active")) !== "active");

  const getDialogProps = () => {
    if (!dialogAction) {
      return { open: false, title: "", description: "", confirmLabel: "Konfirmasi", variant: "primary" as const };
    }
    switch (dialogAction.type) {
      case "archive_acc":
        return {
          open: true,
          title: dialogAction.acc.is_archived ? "Aktifkan kembali akun?" : "Arsipkan akun?",
          description: dialogAction.acc.is_archived
            ? `Akun "${dialogAction.acc.name}" akan kembali muncul di pilihan transaksi baru.`
            : `Akun "${dialogAction.acc.name}" disembunyikan dari transaksi baru tanpa menghapus histori saldonya.`,
          confirmLabel: dialogAction.acc.is_archived ? "Aktifkan" : "Arsipkan",
          variant: "primary" as const,
        };
      case "delete_acc":
        return {
          open: true,
          title: "Hapus akun permanen?",
          description: `Akun "${dialogAction.acc.name}" belum memiliki transaksi tertaut dan akan dihapus permanen.`,
          confirmLabel: "Hapus Akun",
          variant: "danger" as const,
        };
      case "archive_cat":
        return {
          open: true,
          title: dialogAction.cat.is_archived ? "Aktifkan kembali kategori?" : "Arsipkan kategori?",
          description: dialogAction.cat.is_archived
            ? `Kategori "${dialogAction.cat.name}" akan tampil lagi saat mencatat transaksi.`
            : `Kategori "${dialogAction.cat.name}" disembunyikan dari input baru; transaksi lama tetap utuh.`,
          confirmLabel: dialogAction.cat.is_archived ? "Aktifkan" : "Arsipkan",
          variant: "primary" as const,
        };
      case "delete_cat":
        return {
          open: true,
          title: "Hapus kategori permanen?",
          description: `Kategori "${dialogAction.cat.name}" belum dipakai dan akan dihapus permanen.`,
          confirmLabel: "Hapus Kategori",
          variant: "danger" as const,
        };
      case "delete_budget":
        return {
          open: true,
          title: "Hapus batas budget?",
          description: `Batas budget untuk "${catNameMap.get(dialogAction.budget.category_id) || "Kategori"}" (${dialogAction.budget.month_key}) akan dihapus tanpa memengaruhi transaksi apa pun.`,
          confirmLabel: "Hapus Budget",
          variant: "danger" as const,
        };
      case "archive_goal":
        return {
          open: true,
          title: dialogAction.goal.is_archived ? "Aktifkan kembali target?" : "Arsipkan target tabungan?",
          description: dialogAction.goal.is_archived
            ? `Target "${dialogAction.goal.name}" akan dipulihkan menjadi aktif.`
            : `Target "${dialogAction.goal.name}" dipindahkan ke arsip dengan histori tetap terjaga.`,
          confirmLabel: dialogAction.goal.is_archived ? "Aktifkan" : "Arsipkan",
          variant: "primary" as const,
        };
      case "delete_goal":
        return {
          open: true,
          title: "Hapus target tabungan?",
          description: `Target "${dialogAction.goal.name}" belum memiliki progres tersimpan dan akan dihapus permanen.`,
          confirmLabel: "Hapus Target",
          variant: "danger" as const,
        };
    }
  };

  const dialogProps = getDialogProps();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Akun, Kategori &amp; Anggaran"
        description="Saldo akun dihitung otomatis dari saldo awal ditambah seluruh transaksi tercatat."
      />

      <div
        role="tablist"
        aria-label="Kelola Akun, Kategori, dan Anggaran"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted border border-cardBorder max-w-md"
      >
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
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`py-2 rounded-lg text-xs font-semibold touch-target transition-colors ${
              tab === t.id ? "bg-card text-foreground shadow-sm" : "text-mutedForeground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {err && <InlineFeedback variant="error" message={err} onDismiss={() => setErr(null)} />}
      {msg && <InlineFeedback variant="success" message={msg} onDismiss={() => setMsg(null)} />}

      {/* ACCOUNTS TAB */}
      {tab === "accounts" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={createAccount} className="rounded-2xl border border-cardBorder bg-card p-4 space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Tambah Akun Baru</h2>
            <div className="space-y-1">
              <label htmlFor="new-acc-name" className="block text-xs font-medium">Nama Akun</label>
              <input
                id="new-acc-name"
                type="text"
                required
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="Nama akun (mis. Seabank / Jago)"
                className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="new-acc-type" className="block text-xs font-medium">Tipe Akun</label>
                <select
                  id="new-acc-type"
                  aria-label="Tipe Akun"
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                >
                  <option value="bank">Bank</option>
                  <option value="ewallet">E-Wallet</option>
                  <option value="cash">Tunai</option>
                  <option value="savings">Tabungan</option>
                  <option value="credit_card">Kartu Kredit / Paylater</option>
                  <option value="other">Lainnya</option>
                </select>
              </div>
              <CurrencyInput
                id="new-acc-opening"
                label="Saldo Awal"
                value={accOpening}
                onChange={setAccOpening}
                placeholder="Saldo awal (0)"
                allowZero
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Simpan Akun</span>
            </button>
          </form>

          <div className="space-y-4">
            {/* Active Accounts */}
            <section className="rounded-2xl border border-cardBorder bg-card divide-y divide-cardBorder">
              <div className="px-4 py-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Akun Aktif ({activeAccounts.length})</h2>
              </div>
              {activeAccounts.length === 0 ? (
                <EmptyState
                  icon={<Wallet className="w-5 h-5" aria-hidden="true" />}
                  title="Belum ada akun aktif"
                  description="Tambahkan akun pertamamu menggunakan form di samping."
                />
              ) : (
                activeAccounts.map((acc) => {
                  const isUsed = usedAccountIds.has(acc.id);
                  return (
                    <div key={acc.id} className="p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-foreground">{acc.name}</span>
                            <StatusBadge tone="active" label="Aktif" />
                          </div>
                          <div className="text-xs text-mutedForeground tabular-nums">
                            {getAccountTypeLabel(acc.type)} • Saldo awal {formatMoney(acc.opening_balance_minor, acc.currency)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-sm font-bold tabular-nums mr-1">
                            {formatMoney(acc.current_balance_minor, acc.currency)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditAccount(acc)}
                            aria-label={`Edit akun ${acc.name}`}
                            className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:bg-muted touch-target inline-flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDialogAction({ type: "archive_acc", acc })}
                            aria-label={`Arsipkan akun ${acc.name}`}
                            title="Arsipkan akun"
                            className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:bg-muted touch-target inline-flex items-center justify-center"
                          >
                            <Archive className="w-4 h-4" aria-hidden="true" />
                          </button>
                          {!isUsed && (
                            <button
                              type="button"
                              onClick={() => setDialogAction({ type: "delete_acc", acc })}
                              aria-label={`Hapus akun ${acc.name}`}
                              className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 hover:bg-muted touch-target inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                      {isUsed && (
                        <div className="text-[11px] text-mutedForeground inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          <span>Memiliki histori — gunakan Arsipkan alih-alih hapus permanen.</span>
                        </div>
                      )}

                      {editingAccount?.id === acc.id && (
                        <form onSubmit={saveEditAccount} className="space-y-3 pt-3 border-t border-cardBorder text-xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="space-y-1">
                              <label htmlFor={`edit-acc-name-${acc.id}`} className="block font-medium">Nama Akun</label>
                              <input
                                id={`edit-acc-name-${acc.id}`}
                                type="text"
                                required
                                value={editAccName}
                                onChange={(e) => setEditAccName(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                              />
                            </div>
                            <div className="space-y-1">
                              <label htmlFor={`edit-acc-type-${acc.id}`} className="block font-medium">Tipe Akun</label>
                              <select
                                id={`edit-acc-type-${acc.id}`}
                                value={editAccType}
                                onChange={(e) => setEditAccType(e.target.value as AccountType)}
                                className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                              >
                                <option value="bank">Bank</option>
                                <option value="ewallet">E-Wallet</option>
                                <option value="cash">Tunai</option>
                                <option value="savings">Tabungan</option>
                                <option value="credit_card">Kartu Kredit / Paylater</option>
                                <option value="other">Lainnya</option>
                              </select>
                            </div>
                          </div>

                          <div className="p-3 rounded-xl border border-amber-300 bg-amber-50/70 dark:bg-amber-950/25 dark:border-amber-800 space-y-2">
                            <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Koreksi Saldo Awal (Tindakan Sensitif)</span>
                            </div>
                            <p className="text-[11px] text-mutedForeground">
                              Mengubah saldo awal memengaruhi saldo total sejak awal buku kas. Alasan wajib diisi bila nilainya diubah.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <CurrencyInput
                                id={`edit-acc-open-${acc.id}`}
                                label="Saldo Awal (IDR)"
                                value={editAccOpening}
                                onChange={setEditAccOpening}
                                allowZero
                              />
                              <div className="space-y-1">
                                <label htmlFor={`edit-acc-reason-${acc.id}`} className="block font-medium">
                                  Alasan Koreksi Saldo Awal
                                </label>
                                <input
                                  id={`edit-acc-reason-${acc.id}`}
                                  type="text"
                                  value={editAccOpeningReason}
                                  onChange={(e) => setEditAccOpeningReason(e.target.value)}
                                  placeholder="Wajib jika saldo awal diubah"
                                  className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-2">
                            <button type="submit" className="px-4 py-2 rounded-xl bg-primary text-primaryForeground font-semibold touch-target">
                              Simpan Perubahan
                            </button>
                            <button type="button" onClick={() => setEditingAccount(null)} className="px-4 py-2 rounded-xl border border-cardBorder font-semibold touch-target">
                              Batal
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* Archived Accounts */}
            {archivedAccounts.length > 0 && (
              <section className="rounded-2xl border border-cardBorder bg-card divide-y divide-cardBorder">
                <div className="px-4 py-3">
                  <h2 className="text-sm font-semibold text-mutedForeground">
                    Akun Diarsipkan ({archivedAccounts.length})
                  </h2>
                </div>
                {archivedAccounts.map((acc) => {
                  const isUsed = usedAccountIds.has(acc.id);
                  return (
                    <div key={acc.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium line-through text-mutedForeground">
                            {acc.name}
                          </span>
                          <StatusBadge tone="archived" label="Arsip" />
                        </div>
                        <div className="text-xs text-mutedForeground tabular-nums">
                          {getAccountTypeLabel(acc.type)} • Saldo terakhir {formatMoney(acc.current_balance_minor, acc.currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDialogAction({ type: "archive_acc", acc })}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-cardBorder text-xs font-semibold hover:bg-muted touch-target"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Aktifkan</span>
                        </button>
                        {!isUsed && (
                          <button
                            type="button"
                            onClick={() => setDialogAction({ type: "delete_acc", acc })}
                            aria-label={`Hapus akun ${acc.name}`}
                            className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 touch-target inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {tab === "categories" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form onSubmit={createCategory} className="rounded-2xl border border-cardBorder bg-card p-4 space-y-3 h-fit">
            <h2 className="text-sm font-semibold">Tambah Kategori Baru</h2>
            <div className="space-y-1">
              <label htmlFor="new-cat-name" className="block text-xs font-medium">Nama Kategori</label>
              <input
                id="new-cat-name"
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Nama kategori (mis. Kopi / Gaji)"
                className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-cat-kind" className="block text-xs font-medium">Jenis Kategori</label>
              <select
                id="new-cat-kind"
                aria-label="Jenis Kategori"
                value={catKind}
                onChange={(e) => setCatKind(e.target.value as CategoryKind)}
                className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
              >
                <option value="expense">Pengeluaran</option>
                <option value="income">Pemasukan</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Simpan Kategori</span>
            </button>
          </form>

          <div className="space-y-4">
            {(
              [
                { title: "Kategori Pengeluaran", list: expenseCategories },
                { title: "Kategori Pemasukan", list: incomeCategories },
              ] as const
            ).map((group) => (
              <section key={group.title} className="rounded-2xl border border-cardBorder bg-card divide-y divide-cardBorder">
                <div className="px-4 py-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">{group.title} ({group.list.length})</h2>
                </div>
                {group.list.length === 0 ? (
                  <EmptyState
                    icon={<Tag className="w-5 h-5" aria-hidden="true" />}
                    title={`Belum ada ${group.title.toLowerCase()}`}
                    description="Buat kategori melalui form untuk mulai mengelompokkan transaksi."
                  />
                ) : (
                  group.list.map((cat) => {
                    const isUsed = usedCategoryIds.has(cat.id);
                    return (
                      <div key={cat.id} className="p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className={`text-sm font-medium ${cat.is_archived ? "line-through text-mutedForeground" : ""}`}>
                                {cat.name}
                              </span>
                              {cat.is_archived && <StatusBadge tone="archived" label="Arsip" />}
                            </div>
                            {isUsed && (
                              <div className="text-[11px] text-mutedForeground inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" aria-hidden="true" />
                                <span>Sudah dipakai transaksi/budget — gunakan Arsipkan.</span>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCategory(cat)}
                              aria-label={`Edit kategori ${cat.name}`}
                              className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:bg-muted touch-target inline-flex items-center justify-center"
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDialogAction({ type: "archive_cat", cat })}
                              className="px-3 py-2 rounded-xl border border-cardBorder text-xs font-semibold touch-target"
                            >
                              {cat.is_archived ? "Aktifkan" : "Arsipkan"}
                            </button>
                            {!isUsed && (
                              <button
                                type="button"
                                onClick={() => setDialogAction({ type: "delete_cat", cat })}
                                aria-label={`Hapus kategori ${cat.name}`}
                                className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 touch-target inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {editingCategory?.id === cat.id && (
                          <form onSubmit={saveEditCategory} className="space-y-2.5 pt-2.5 border-t border-cardBorder text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <div className="space-y-1">
                                <label htmlFor={`edit-cat-name-${cat.id}`} className="block font-medium">Nama Kategori</label>
                                <input
                                  id={`edit-cat-name-${cat.id}`}
                                  type="text"
                                  required
                                  value={editCatName}
                                  onChange={(e) => setEditCatName(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`edit-cat-kind-${cat.id}`} className="block font-medium">Jenis</label>
                                <select
                                  id={`edit-cat-kind-${cat.id}`}
                                  disabled={isUsed}
                                  value={editCatKind}
                                  onChange={(e) => setEditCatKind(e.target.value as CategoryKind)}
                                  className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target disabled:opacity-60"
                                >
                                  <option value="expense">Pengeluaran</option>
                                  <option value="income">Pemasukan</option>
                                </select>
                                {isUsed && (
                                  <p className="text-[11px] text-mutedForeground">
                                    Jenis tidak dapat diubah karena sudah digunakan.
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button type="submit" className="px-4 py-2 rounded-xl bg-primary text-primaryForeground font-semibold touch-target">
                                Simpan
                              </button>
                              <button type="button" onClick={() => setEditingCategory(null)} className="px-4 py-2 rounded-xl border border-cardBorder font-semibold touch-target">
                                Batal
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      {/* BUDGETS & GOALS TAB */}
      {tab === "budgets" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Monthly Budgets */}
          <section className="rounded-2xl border border-cardBorder bg-card p-4 space-y-4">
            <h2 className="text-sm font-semibold">Budget Bulanan</h2>
            <form onSubmit={saveBudget} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="budget-month-input" className="block text-xs font-medium">Bulan</label>
                  <input
                    id="budget-month-input"
                    type="month"
                    value={budgetMonth}
                    onChange={(e) => setBudgetMonth(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="budget-category-select" className="block text-xs font-medium">Kategori Pengeluaran</label>
                  <select
                    id="budget-category-select"
                    value={budgetCatId}
                    onChange={(e) => setBudgetCatId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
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
              </div>
              <CurrencyInput
                id="budget-amount-input"
                label="Batas Budget (IDR)"
                value={budgetAmt}
                onChange={setBudgetAmt}
                placeholder="Mis. 1500000 atau 1,5 juta"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                Simpan Budget
              </button>
            </form>

            <div className="divide-y divide-cardBorder pt-1">
              {budgets.length === 0 ? (
                <EmptyState
                  icon={<FolderKanban className="w-5 h-5" aria-hidden="true" />}
                  title={`Belum ada budget untuk ${budgetMonth}`}
                  description="Tentukan batas pengeluaran kategori agar pemakaian bulanan tetap terkendali."
                />
              ) : (
                budgets.map((b) => {
                  const usage = budgetUsageMap.get(b.id);
                  const spent = usage?.spent_minor ?? 0;
                  const ratio = usage?.ratio ?? 0;
                  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
                  const over = ratio > 1;
                  const remaining = b.amount_minor - spent;
                  return (
                    <div key={b.id} className="py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-foreground">
                            {catNameMap.get(b.category_id) || "Kategori"}
                          </div>
                          <div className="text-mutedForeground tabular-nums">
                            {b.month_key} • Terpakai {formatMoney(spent)} dari {formatMoney(b.amount_minor)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditBudget(b)}
                            aria-label="Edit budget"
                            className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:bg-muted touch-target inline-flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDialogAction({ type: "delete_budget", budget: b })}
                            aria-label="Hapus budget"
                            className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 touch-target inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${over ? "bg-red-500" : "bg-primary"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className={`text-[11px] tabular-nums ${over ? "text-red-600 dark:text-red-400 font-semibold" : "text-mutedForeground"}`}>
                        {remaining < 0
                          ? `Melebihi batas ${formatMoney(Math.abs(remaining))}`
                          : `Sisa ${formatMoney(remaining)} (${100 - pct}%)`}
                      </div>

                      {editingBudget?.id === b.id && (
                        <form onSubmit={saveEditBudget} className="flex flex-wrap items-end gap-2 pt-2 border-t border-cardBorder">
                          <div className="flex-1 min-w-[160px]">
                            <CurrencyInput
                              id={`edit-budget-${b.id}`}
                              label="Nominal Budget Baru"
                              value={editBudgetAmt}
                              onChange={setEditBudgetAmt}
                            />
                          </div>
                          <button type="submit" className="px-3.5 py-2.5 rounded-xl bg-primary text-primaryForeground font-semibold touch-target">
                            Simpan
                          </button>
                          <button type="button" onClick={() => setEditingBudget(null)} className="px-3.5 py-2.5 rounded-xl border border-cardBorder touch-target">
                            Batal
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Savings Goals */}
          <section className="rounded-2xl border border-cardBorder bg-card p-4 space-y-4">
            <h2 className="text-sm font-semibold">Target Tabungan</h2>
            <form onSubmit={saveGoal} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="goal-name-input" className="block text-xs font-medium">Nama Target</label>
                <input
                  id="goal-name-input"
                  type="text"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Mis. Dana Darurat"
                  className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <CurrencyInput
                  id="goal-target-input"
                  label="Target Nominal"
                  value={goalTarget}
                  onChange={setGoalTarget}
                  placeholder="Mis. 5 juta"
                />
                <div className="space-y-1">
                  <label htmlFor="goal-linked-account" className="block text-xs font-medium">Akun Tertaut</label>
                  <select
                    id="goal-linked-account"
                    value={goalLinkedAcc}
                    onChange={(e) => setGoalLinkedAcc(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                  >
                    <option value="">Tanpa akun tertaut</option>
                    {accounts.filter((a) => !a.is_archived).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-primary text-primaryForeground text-sm font-semibold touch-target"
              >
                Tambah Target
              </button>
            </form>

            {goals.length === 0 ? (
              <EmptyState
                icon={<Target className="w-5 h-5" aria-hidden="true" />}
                title="Belum ada target tabungan"
                description="Tentukan target tabungan dan tautkan ke rekening khusus untuk memantau progres otomatis."
              />
            ) : (
              <div className="space-y-4">
                {[
                  { title: "Target Aktif", list: activeGoals },
                  { title: "Selesai / Dibatalkan / Arsip", list: inactiveGoals },
                ]
                  .filter((grp) => grp.list.length > 0)
                  .map((grp) => (
                    <div key={grp.title} className="space-y-2">
                      <h3 className="text-xs font-semibold text-mutedForeground uppercase tracking-wider">
                        {grp.title}
                      </h3>
                      <div className="divide-y divide-cardBorder rounded-xl border border-cardBorder px-3">
                        {grp.list.map((g) => {
                          const status = g.status ?? (g.is_archived ? "archived" : "active");
                          const deletable = isGoalSafelyDeletable(g);
                          const allowedTransitions = getAllowedGoalTransitions(g);
                          const prog = goalProgressMap.get(g.id);
                          const effectiveSaved = prog?.effective_saved_minor ?? g.current_saved_minor;
                          const pct = Math.max(0, Math.min(100, Math.round((effectiveSaved / g.target_amount_minor) * 100)));

                          return (
                            <div key={g.id} className="py-3 space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`font-semibold text-sm ${status === "archived" || status === "cancelled" ? "line-through text-mutedForeground" : ""}`}>
                                      {g.name}
                                    </span>
                                    <StatusBadge tone={status} label={getGoalStatusLabel(status)} />
                                  </div>
                                  <div className="text-mutedForeground tabular-nums">
                                    {formatMoney(effectiveSaved)} / {formatMoney(g.target_amount_minor)} ({pct}%)
                                    {g.linked_account_id
                                      ? ` • Akun: ${accNameMap.get(g.linked_account_id) || "Akun"}`
                                      : ""}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => openEditGoal(g)}
                                    aria-label={`Edit target ${g.name}`}
                                    className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:bg-muted touch-target inline-flex items-center justify-center"
                                  >
                                    <Pencil className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  {status !== "archived" || (!g.completed_at && !g.cancelled_at) ? (
                                    <button
                                      type="button"
                                      onClick={() => setDialogAction({ type: "archive_goal", goal: g })}
                                      className="px-3 py-2 rounded-xl border border-cardBorder font-semibold touch-target"
                                    >
                                      {g.is_archived ? "Aktifkan" : "Arsipkan"}
                                    </button>
                                  ) : null}
                                  {deletable && (
                                    <button
                                      type="button"
                                      onClick={() => setDialogAction({ type: "delete_goal", goal: g })}
                                      aria-label={`Hapus target ${g.name}`}
                                      className="p-2 rounded-xl border border-cardBorder text-mutedForeground hover:text-red-600 touch-target inline-flex items-center justify-center"
                                    >
                                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-emerald-600"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>

                              {editingGoal?.id === g.id && (
                                <form onSubmit={saveEditGoal} className="space-y-2.5 pt-2.5 border-t border-cardBorder">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                      <label htmlFor={`edit-goal-name-${g.id}`} className="block font-medium">Nama</label>
                                      <input
                                        id={`edit-goal-name-${g.id}`}
                                        type="text"
                                        value={editGoalName}
                                        onChange={(e) => setEditGoalName(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                                      />
                                    </div>
                                    <CurrencyInput
                                      id={`edit-goal-target-${g.id}`}
                                      label="Target Nominal"
                                      value={editGoalTarget}
                                      onChange={setEditGoalTarget}
                                    />
                                    <div className="space-y-1">
                                      <label htmlFor={`edit-goal-acc-${g.id}`} className="block font-medium">Akun Tertaut</label>
                                      <select
                                        id={`edit-goal-acc-${g.id}`}
                                        value={editGoalLinkedAcc}
                                        onChange={(e) => setEditGoalLinkedAcc(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                                      >
                                        <option value="">Tanpa akun tertaut</option>
                                        {accounts.map((a) => (
                                          <option key={a.id} value={a.id}>
                                            {a.name}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="space-y-1">
                                      <label htmlFor={`edit-goal-status-${g.id}`} className="block font-medium">Status</label>
                                      <select
                                        id={`edit-goal-status-${g.id}`}
                                        value={editGoalStatus}
                                        onChange={(e) => setEditGoalStatus(e.target.value as SavingsGoalStatus)}
                                        className="w-full px-3 py-2 rounded-xl border border-cardBorder bg-background text-sm touch-target"
                                      >
                                        {allowedTransitions.map((st) => (
                                          <option key={st} value={st}>
                                            {getGoalStatusLabel(st)}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                  <div className="flex gap-2">
                                    <button type="submit" className="px-4 py-2 rounded-xl bg-primary text-primaryForeground font-semibold touch-target">
                                      Simpan
                                    </button>
                                    <button type="button" onClick={() => setEditingGoal(null)} className="px-4 py-2 rounded-xl border border-cardBorder touch-target">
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
                  ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={dialogProps.open}
        title={dialogProps.title}
        description={dialogProps.description}
        confirmLabel={dialogProps.confirmLabel}
        variant={dialogProps.variant}
        busy={busy}
        onCancel={() => setDialogAction(null)}
        onConfirm={executeDialog}
      />
    </div>
  );
}
