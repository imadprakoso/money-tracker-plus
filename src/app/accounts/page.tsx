"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Archive,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Settings2,
  Trash2,
  WalletCards,
} from "lucide-react";
import type {
  Account,
  AccountType,
  Budget,
  Category,
  CategoryKind,
  SavingsGoal,
  SavingsGoalStatus,
  Transaction,
} from "@/domain/types";
import type { AccountWithBalance, MonthlyReportSummary } from "@/domain/ledger";
import { getCurrentJakartaMonthKey } from "@/domain/dates";
import { useApp } from "@/components/Providers";
import { PageHeader } from "@/components/ui/PageHeader";
import { FeedbackPanel, InlineFeedback } from "@/components/ui/Feedback";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Tile } from "@/components/ui/Tile";
import { PrivateMoney, VisibilityButton } from "@/components/ui/VisibilityButton";
import {
  formatMonthHeading,
  minorToInputString,
  parseAmountInputToMinor,
} from "@/components/ui/formatters";
import { WalletCard } from "@/components/dashboard/BalanceCards";
import { AccountReconciliationPanel } from "@/components/accounts/AccountReconciliationPanel";
import { CategoryPicker } from "@/components/categories/CategoryPicker";
import { BudgetCategoryPreview } from "@/components/budgets/BudgetCategoryPreview";
import {
  getBudgetProgressPresentation,
  resolveBudgetVisual,
} from "@/components/budgets/budget-visuals";
import { IconColorPicker } from "@/components/ui/IconColorPicker";
import {
  DEFAULT_TARGET_COLOR,
  DEFAULT_TARGET_ICON,
  resolveCategoryVisual,
  resolveTargetVisual,
  type CanonicalIconId,
  type PaletteColor,
} from "@/components/categories/category-icons";

type TabId = "accounts" | "categories" | "budgets" | "goals";

export default function AccountsPage() {
  const sp = useSearchParams();
  const { currency, hidden, language, t } = useApp();

  const initialTab = (): TabId => {
    const q = sp.get("tab");
    if (q === "categories" || q === "budgets" || q === "goals") return q;
    return "accounts";
  };

  const [tab, setTab] = useState<TabId>(initialTab);
  const [reconciliationOpen, setReconciliationOpen] = useState<boolean>(
    () => sp.get("tab") === "reconciliation"
  );
  const [reconciliationAccountId, setReconciliationAccountId] = useState<
    string | undefined
  >(() => sp.get("accountId") || undefined);
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [dashSummary, setDashSummary] = useState<MonthlyReportSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [showArchivedAccounts, setShowArchivedAccounts] = useState(false);
  const [showArchivedCategories, setShowArchivedCategories] = useState(false);
  const [budgetMonth, setBudgetMonth] = useState(() =>
    getCurrentJakartaMonthKey()
  );

  // Account modals
  const [accountMenuAcc, setAccountMenuAcc] =
    useState<AccountWithBalance | null>(null);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("bank");
  const [accOpening, setAccOpening] = useState("0");

  const [editingAccount, setEditingAccount] =
    useState<AccountWithBalance | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccType, setEditAccType] = useState<AccountType>("bank");

  const [adjustingAccount, setAdjustingAccount] =
    useState<AccountWithBalance | null>(null);
  const [adjOpening, setAdjOpening] = useState("");
  const [adjReason, setAdjReason] = useState("");

  const [confirmAccAction, setConfirmAccAction] = useState<{
    acc: AccountWithBalance;
    kind: "archive" | "delete";
  } | null>(null);

  // Category modals
  const [createCategoryOpen, setCreateCategoryOpen] = useState(false);
  const [catName, setCatName] = useState("");
  const [catKind, setCatKind] = useState<CategoryKind>("expense");
  const [catIcon, setCatIcon] = useState("Lainnya");
  const [catColor, setCatColor] = useState<PaletteColor>("primary");

  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatKind, setEditCatKind] = useState<CategoryKind>("expense");
  const [editCatIcon, setEditCatIcon] = useState("Lainnya");
  const [editCatColor, setEditCatColor] = useState<PaletteColor>("primary");
  const [confirmCatAction, setConfirmCatAction] = useState<{
    cat: Category;
    kind: "archive" | "delete";
  } | null>(null);

  // Budget modals
  const [createBudgetOpen, setCreateBudgetOpen] = useState(false);
  const [budgetCatId, setBudgetCatId] = useState("");
  const [budgetAmt, setBudgetAmt] = useState("");
  const [budgetSubmitting, setBudgetSubmitting] = useState(false);
  const [budgetModalErr, setBudgetModalErr] = useState<string | null>(null);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editBudgetAmt, setEditBudgetAmt] = useState("");
  const [budgetEditSubmitting, setBudgetEditSubmitting] = useState(false);
  const [budgetEditModalErr, setBudgetEditModalErr] = useState<string | null>(
    null
  );
  const [confirmBudgetDeleteId, setConfirmBudgetDeleteId] = useState<
    string | null
  >(null);

  // Goal modals
  const [createGoalOpen, setCreateGoalOpen] = useState(false);
  const [goalName, setGoalName] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalLinkedAcc, setGoalLinkedAcc] = useState("");
  const [goalIcon, setGoalIcon] = useState<CanonicalIconId>(DEFAULT_TARGET_ICON);
  const [goalColor, setGoalColor] = useState<PaletteColor>(DEFAULT_TARGET_COLOR);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editGoalName, setEditGoalName] = useState("");
  const [editGoalTarget, setEditGoalTarget] = useState("");
  const [editGoalSaved, setEditGoalSaved] = useState("");
  const [editGoalLinkedAcc, setEditGoalLinkedAcc] = useState("");
  const [editGoalIcon, setEditGoalIcon] = useState<CanonicalIconId>(DEFAULT_TARGET_ICON);
  const [editGoalColor, setEditGoalColor] = useState<PaletteColor>(DEFAULT_TARGET_COLOR);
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
    const accParam = sp.get("accountId") || undefined;
    if (q === "reconciliation") {
      setTab("accounts");
      setReconciliationOpen(true);
      if (accParam) {
        setReconciliationAccountId(accParam);
      }
      return;
    }
    if (q === "categories" || q === "budgets" || q === "goals" || q === "accounts") {
      setTab(q);
    }
  }, [sp]);

  const loadAll = useCallback(async () => {
    try {
      const [accRes, catRes, budRes, goalRes, txRes, dashRes] = await Promise.all([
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
        fetch("/api/transactions", { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/dashboard?month=${encodeURIComponent(budgetMonth)}`, {
          cache: "no-store",
        }).then((r) => (r.ok ? r.json() : null)),
      ]);
      const accs: AccountWithBalance[] = accRes.accounts ?? [];
      const cats: Category[] = catRes.categories ?? [];
      setAccounts(accs);
      setCategories(cats);
      setBudgets(budRes.budgets ?? []);
      setGoals(goalRes.goals ?? []);
      setTransactions(txRes.transactions ?? []);
      setDashSummary(dashRes?.summary ?? null);

      const defaultExpCat =
        cats.find((c) => c.kind === "expense" && !c.is_archived)?.id ?? "";
      const defaultBookAcc =
        accs.find((a) => a.currency === currency && !a.is_archived)?.id ?? "";
      setBudgetCatId((prev) => prev || defaultExpCat);
      setGoalLinkedAcc((prev) => prev || defaultBookAcc);
    } finally {
      setLoading(false);
    }
  }, [budgetMonth, currency]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>([budgetMonth, getCurrentJakartaMonthKey()]);
    for (const tx of transactions) {
      if (!tx.deleted_at && tx.local_date.length >= 7) {
        keys.add(tx.local_date.slice(0, 7));
      }
    }
    return Array.from(keys).sort().reverse();
  }, [budgetMonth, transactions]);

  const categoryUsageCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.deleted_at || tx.type === "transfer") continue;
      if (tx.splits.length > 0) {
        for (const s of tx.splits) {
          if (s.category_id) {
            counts.set(s.category_id, (counts.get(s.category_id) ?? 0) + 1);
          }
        }
      } else if (tx.category_id) {
        counts.set(tx.category_id, (counts.get(tx.category_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [transactions]);

  const budgetSpentByCat = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of dashSummary?.budget_usage ?? []) {
      map.set(item.category_id, item.spent_minor);
    }
    return map;
  }, [dashSummary]);

  const bookAccounts = useMemo(
    () => accounts.filter((a) => a.currency === currency),
    [accounts, currency]
  );
  const visibleAccounts = useMemo(
    () =>
      bookAccounts.filter((a) => Boolean(a.is_archived) === showArchivedAccounts),
    [bookAccounts, showArchivedAccounts]
  );
  const visibleCategories = useMemo(
    () =>
      categories.filter((c) => Boolean(c.is_archived) === showArchivedCategories),
    [categories, showArchivedCategories]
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
    setCreateAccountOpen(false);
    setMsg("Akun baru ditambahkan.");
    await loadAll();
  };

  const openEditAccount = (acc: AccountWithBalance) => {
    setErr(null);
    setMsg(null);
    setAccountMenuAcc(null);
    setEditingAccount(acc);
    setEditAccName(acc.name);
    setEditAccType(acc.type);
  };

  const saveEditAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/accounts/${editingAccount.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editAccName.trim(),
        type: editAccType,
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

  const openOpeningAdjust = (acc: AccountWithBalance) => {
    setErr(null);
    setMsg(null);
    setAccountMenuAcc(null);
    setAdjustingAccount(acc);
    setAdjOpening(minorToInputString(acc.opening_balance_minor, acc.currency));
    setAdjReason("");
  };

  const saveOpeningAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingAccount) return;
    setErr(null);
    setMsg(null);
    const parsedOpening = parseAmountInputToMinor(
      adjOpening || "0",
      adjustingAccount.currency,
      { allowZero: true, allowNegative: adjustingAccount.type === "credit_card" }
    );
    if (parsedOpening === null) {
      setErr("Saldo awal tidak valid.");
      return;
    }
    if (!adjReason.trim()) {
      setErr("Alasan koreksi saldo awal wajib diisi.");
      return;
    }
    const res = await fetch(`/api/accounts/${adjustingAccount.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        opening_balance_minor: parsedOpening,
        opening_balance_reason: adjReason.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(typeof json.error === "string" ? json.error : "Gagal mengoreksi saldo awal.");
      return;
    }
    setAdjustingAccount(null);
    setMsg("Saldo awal dikoreksi.");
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
    setCreateCategoryOpen(false);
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
    const payload: Record<string, unknown> = {
      name: editCatName.trim(),
      icon: editCatIcon,
      color: editCatColor,
    };
    if (editCatKind !== editingCategory.kind) {
      payload.kind = editCatKind;
    }
    const res = await fetch(`/api/categories/${editingCategory.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(
        typeof json.error === "string" ? json.error : "Gagal memperbarui kategori."
      );
      return;
    }
    if (json.category) {
      const savedCat = json.category as Category;
      setCategories((prev) =>
        prev.map((c) => (c.id === savedCat.id ? savedCat : c))
      );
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

  const activeExpenseCategories = useMemo(
    () => categories.filter((c) => c.kind === "expense" && !c.is_archived),
    [categories]
  );

  const selectedBudgetCat = useMemo(
    () =>
      activeExpenseCategories.find((c) => c.id === budgetCatId) ??
      activeExpenseCategories[0] ??
      null,
    [activeExpenseCategories, budgetCatId]
  );

  const openCreateBudget = () => {
    setErr(null);
    setMsg(null);
    setBudgetModalErr(null);
    setBudgetCatId((prev) =>
      activeExpenseCategories.some((c) => c.id === prev)
        ? prev
        : (activeExpenseCategories[0]?.id ?? "")
    );
    setCreateBudgetOpen(true);
  };

  const saveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (budgetSubmitting) return;
    setErr(null);
    setMsg(null);
    setBudgetModalErr(null);
    const chosenCatId = selectedBudgetCat?.id ?? budgetCatId;
    const amt = parseAmountInputToMinor(budgetAmt, "IDR");
    if (!amt || !chosenCatId) {
      setBudgetModalErr("Pilih kategori dan nominal anggaran yang valid.");
      return;
    }
    setBudgetSubmitting(true);
    try {
      const res = await fetch("/api/budgets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: chosenCatId,
          month_key: budgetMonth,
          amount_minor: amt,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setBudgetAmt("");
        setBudgetModalErr(null);
        setCreateBudgetOpen(false);
        setMsg("Anggaran disimpan.");
        await loadAll();
      } else {
        setBudgetModalErr(
          typeof json.error === "string"
            ? json.error
            : "Gagal menyimpan anggaran."
        );
      }
    } catch {
      setBudgetModalErr("Gagal menyimpan anggaran.");
    } finally {
      setBudgetSubmitting(false);
    }
  };

  const saveEditBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBudget || budgetEditSubmitting) return;
    setErr(null);
    setMsg(null);
    setBudgetEditModalErr(null);
    const amt = parseAmountInputToMinor(editBudgetAmt, editingBudget.currency);
    if (!amt) {
      setBudgetEditModalErr("Nominal anggaran harus lebih dari nol.");
      return;
    }
    setBudgetEditSubmitting(true);
    try {
      const res = await fetch(`/api/budgets/${editingBudget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount_minor: amt }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBudgetEditModalErr(
          typeof json.error === "string"
            ? json.error
            : "Gagal memperbarui anggaran."
        );
        return;
      }
      setEditingBudget(null);
      setBudgetEditModalErr(null);
      setMsg("Anggaran diperbarui.");
      await loadAll();
    } catch {
      setBudgetEditModalErr("Gagal memperbarui anggaran.");
    } finally {
      setBudgetEditSubmitting(false);
    }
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
        icon: goalIcon,
        color: goalColor,
      }),
    });
    if (res.ok) {
      setGoalName("");
      setGoalTarget("");
      setGoalIcon(DEFAULT_TARGET_ICON);
      setGoalColor(DEFAULT_TARGET_COLOR);
      setCreateGoalOpen(false);
      setMsg("Target tabungan dibuat.");
      await loadAll();
    } else {
      setErr("Gagal membuat target tabungan.");
    }
  };

  const openEditGoal = (g: SavingsGoal) => {
    setErr(null);
    setMsg(null);
    const visual = resolveTargetVisual(g.icon, g.color);
    setEditingGoal(g);
    setEditGoalName(g.name);
    setEditGoalTarget(minorToInputString(g.target_amount_minor, g.currency));
    setEditGoalSaved(minorToInputString(g.current_saved_minor, g.currency));
    setEditGoalLinkedAcc(g.linked_account_id ?? "");
    setEditGoalIcon(visual.iconKey);
    setEditGoalColor(visual.color);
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
        icon: editGoalIcon,
        color: editGoalColor,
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

  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const progressBar = (
    used: number,
    target: number,
    label: string,
    over = false,
    accentColor?: PaletteColor
  ) => {
    const safePct =
      target > 0 && Number.isFinite(used) && Number.isFinite(target)
        ? Math.min(100, Math.max(0, Math.round((used / target) * 100)))
        : 0;
    return (
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hidden ? 0 : safePct}
      >
        <div
          className={`h-full rounded-full ${over ? "bg-expense" : accentColor ? "" : "bg-primary"}`}
          style={
            over || !accentColor
              ? { width: `${hidden ? 0 : safePct}%` }
              : {
                  width: `${hidden ? 0 : safePct}%`,
                  backgroundColor: `var(--${accentColor})`,
                }
          }
        />
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Akun Saya"
        actions={<VisibilityButton />}
      />

      <div className="segment" role="group" aria-label={t("Manajemen keuangan")}>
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
            onClick={() => {
              setTab(item.id);
              setErr(null);
              setMsg(null);
            }}
            className="option"
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      {err && <InlineFeedback kind="error">{err}</InlineFeedback>}
      {msg && <InlineFeedback kind="success">{msg}</InlineFeedback>}

      {loading ? (
        <div className="skeleton h-44 rounded-card" />
      ) : (
        <>
          {tab === "accounts" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
                <span>
                  {t(showArchivedAccounts ? "Diarsipkan" : "Aktif")} · {visibleAccounts.length}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="quiet min-h-11"
                    onClick={() => {
                      setReconciliationOpen((prev) => {
                        const next = !prev;
                        if (next) {
                          const firstActive = bookAccounts.find((a) => !a.is_archived)?.id;
                          setReconciliationAccountId(firstActive);
                        }
                        return next;
                      });
                    }}
                  >
                    <Scale size={16} aria-hidden="true" />
                    <span>{t("Rekonsiliasi Saldo")}</span>
                  </button>
                  <button
                    type="button"
                    className="quiet min-h-11"
                    onClick={() => setShowArchivedAccounts((prev) => !prev)}
                  >
                    {showArchivedAccounts ? (
                      <RefreshCw size={16} aria-hidden="true" />
                    ) : (
                      <Archive size={16} aria-hidden="true" />
                    )}
                    <span>{t(showArchivedAccounts ? "Lihat aktif" : "Lihat arsip")}</span>
                  </button>
                </div>
              </div>

              {reconciliationOpen && (
                <AccountReconciliationPanel
                  accounts={bookAccounts}
                  initialAccountId={reconciliationAccountId}
                  onChanged={loadAll}
                />
              )}

              {visibleAccounts.length === 0 ? (
                <FeedbackPanel
                  kind="empty"
                  title={
                    showArchivedAccounts
                      ? "Belum ada akun diarsipkan"
                      : "Belum ada akun aktif"
                  }
                  description={
                    showArchivedAccounts
                      ? "Item yang diarsipkan dapat dipulihkan."
                      : "Tambahkan untuk mulai mengelola keuangan."
                  }
                  action={
                    !showArchivedAccounts ? (
                      <button
                        type="button"
                        className="cta"
                        onClick={() => setCreateAccountOpen(true)}
                      >
                        <Plus size={18} aria-hidden="true" />
                        <span>{t("Tambah Akun")}</span>
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-5">
                  {visibleAccounts.map((acc) => (
                    <WalletCard
                      key={acc.id}
                      account={acc}
                      value={acc.current_balance_minor}
                      large
                      action={
                        <button
                          type="button"
                          className="quiet min-h-11 text-sm"
                          aria-label={t(`Kelola ${acc.name}`)}
                          onClick={() => setAccountMenuAcc(acc)}
                        >
                          <Settings2 size={16} aria-hidden="true" />
                          <span>{t("Kelola")}</span>
                        </button>
                      }
                    />
                  ))}
                  {!showArchivedAccounts && (
                    <button
                      type="button"
                      className="cta w-full"
                      onClick={() => setCreateAccountOpen(true)}
                    >
                      <Plus size={18} aria-hidden="true" />
                      <span>{t("Tambah Akun")}</span>
                    </button>
                  )}
                </div>
              )}

              {otherBookAccountCount > 0 && (
                <p className="text-xs text-secondary">
                  {otherBookAccountCount} akun berada di buku mata uang lain (tidak dikonversi).
                </p>
              )}
            </section>
          )}

          {tab === "categories" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
                <span>
                  {t(showArchivedCategories ? "Diarsipkan" : "Aktif")} · {visibleCategories.length}
                </span>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => setShowArchivedCategories((prev) => !prev)}
                >
                  {showArchivedCategories ? (
                    <RefreshCw size={16} aria-hidden="true" />
                  ) : (
                    <Archive size={16} aria-hidden="true" />
                  )}
                  <span>{t(showArchivedCategories ? "Lihat aktif" : "Lihat arsip")}</span>
                </button>
              </div>

              {visibleCategories.length === 0 ? (
                <FeedbackPanel
                  kind="empty"
                  title={
                    showArchivedCategories
                      ? "Belum ada kategori diarsipkan"
                      : "Belum ada kategori"
                  }
                  description={
                    showArchivedCategories
                      ? "Item yang diarsipkan dapat dipulihkan."
                      : "Tambahkan untuk mulai mengelola keuangan."
                  }
                  action={
                    !showArchivedCategories ? (
                      <button
                        type="button"
                        className="cta"
                        onClick={() => setCreateCategoryOpen(true)}
                      >
                        <Plus size={18} aria-hidden="true" />
                        <span>{t("Tambah Kategori")}</span>
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-5">
                  <div className="panel divide-y px-4 sm:px-7">
                    {visibleCategories.map((cat) => {
                      const visual = resolveCategoryVisual(
                        cat.icon,
                        cat.color,
                        cat.name
                      );
                      const usageCount = categoryUsageCount.get(cat.id) ?? 0;
                      return (
                        <div
                          key={cat.id}
                          data-category-id={cat.id}
                          className="flex min-w-0 items-center gap-3 py-4"
                        >
                          <Tile
                            circle
                            icon={visual.icon}
                            color={visual.color}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-medium">
                              {t(cat.name)}
                            </p>
                            <p className="text-xs text-secondary">
                              {usageCount} {t("transaksi")}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-wrap justify-end gap-1">
                            {cat.is_archived ? (
                              <button
                                type="button"
                                className="round"
                                aria-label={`Pulihkan kategori ${cat.name}`}
                                onClick={() =>
                                  setConfirmCatAction({ cat, kind: "archive" })
                                }
                              >
                                <RefreshCw size={17} aria-hidden="true" />
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="round"
                                  aria-label={`Edit kategori ${cat.name}`}
                                  onClick={() => openEditCategory(cat)}
                                >
                                  <Pencil size={17} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="round"
                                  aria-label={`Arsipkan kategori ${cat.name}`}
                                  onClick={() =>
                                    setConfirmCatAction({ cat, kind: "archive" })
                                  }
                                >
                                  <Archive size={17} aria-hidden="true" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="round text-secondary"
                              aria-label={`Hapus kategori ${cat.name}`}
                              onClick={() =>
                                setConfirmCatAction({ cat, kind: "delete" })
                              }
                            >
                              <Trash2 size={17} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!showArchivedCategories && (
                    <button
                      type="button"
                      className="cta w-full"
                      onClick={() => setCreateCategoryOpen(true)}
                    >
                      <Plus size={18} aria-hidden="true" />
                      <span>{t("Tambah Kategori")}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {tab === "budgets" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
                <span>{t("Penggunaan")}</span>
                <label className="quiet relative cursor-pointer gap-2 text-foreground has-[:focus-visible]:outline has-[:focus-visible]:outline-primary">
                  <CalendarDays
                    size={16}
                    className="hidden text-secondary sm:block"
                    aria-hidden="true"
                  />
                  <span>{formatMonthHeading(budgetMonth, language)}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                  <select
                    aria-label={t("Bulan transaksi")}
                    value={budgetMonth}
                    onChange={(e) => setBudgetMonth(e.target.value)}
                    className="absolute inset-0 w-full cursor-pointer rounded-full opacity-0"
                  >
                    {monthOptions.map((m) => (
                      <option key={m} value={m}>
                        {formatMonthHeading(m, language)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {currency !== "IDR" && (
                <p className="panel p-4 text-sm text-secondary">
                  Anggaran bulanan saat ini tersimpan pada buku IDR untuk menjaga kompatibilitas skema server.
                </p>
              )}

              {bookBudgets.length === 0 ? (
                <FeedbackPanel
                  kind="empty"
                  title="Belum ada anggaran"
                  description="Tambahkan untuk mulai mengelola keuangan."
                  action={
                    currency === "IDR" ? (
                      <button
                        type="button"
                        className="cta"
                        onClick={openCreateBudget}
                      >
                        <Plus size={18} aria-hidden="true" />
                        <span>{t("Tambah Anggaran")}</span>
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-5">
                  {bookBudgets.map((b) => {
                    const cat = catMap.get(b.category_id);
                    const visual = resolveBudgetVisual(cat, b.category_id);
                    const spent = budgetSpentByCat.get(b.category_id) ?? 0;
                    const progress = getBudgetProgressPresentation({
                      spentMinor: spent,
                      limitMinor: b.amount_minor,
                      hidden,
                    });
                    const over = progress.isOverBudget;

                    return (
                      <article
                        key={b.id}
                        data-budget-id={b.id}
                        data-budget-category-id={b.category_id}
                        data-budget-status={progress.status}
                        data-color={visual.color}
                        data-icon={visual.iconKey}
                        className="panel space-y-3 p-5 sm:p-7"
                      >
                        <div className="flex items-center gap-3">
                          <Tile
                            circle
                            icon={visual.icon}
                            color={visual.color}
                          />
                          <h2 className="min-w-0 flex-1 break-words font-medium">
                            {t(cat?.name ?? b.category_id)}
                          </h2>
                          <button
                            type="button"
                            className="round size-11"
                            aria-label={`Edit anggaran ${cat?.name ?? b.id}`}
                            onClick={() => {
                              setErr(null);
                              setMsg(null);
                              setBudgetEditModalErr(null);
                              setEditingBudget(b);
                              setEditBudgetAmt(
                                minorToInputString(b.amount_minor, b.currency)
                              );
                            }}
                          >
                            <Pencil size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="round size-11 text-secondary"
                            aria-label={`Hapus anggaran ${cat?.name ?? b.id}`}
                            onClick={() => setConfirmBudgetDeleteId(b.id)}
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex flex-wrap justify-between gap-1 text-sm">
                          <PrivateMoney
                            minor={spent}
                            currency={b.currency}
                            className={over ? "text-expense" : ""}
                          />
                          <span className="text-secondary">
                            {t("dari")}{" "}
                            <PrivateMoney
                              minor={b.amount_minor}
                              currency={b.currency}
                            />
                          </span>
                        </div>

                        {progressBar(
                          spent,
                          b.amount_minor,
                          `${t("Anggaran")} ${t(cat?.name ?? "")}`,
                          over,
                          over ? undefined : visual.color
                        )}

                        <div
                          className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
                            over ? "text-expense" : "text-secondary"
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            {over && <AlertCircle size={15} aria-hidden="true" />}
                            {t(over ? "Melebihi anggaran" : "Sisa")}{" "}
                            <PrivateMoney
                              minor={Math.abs(b.amount_minor - spent)}
                              currency={b.currency}
                            />
                          </span>
                          <span className="tabular-nums">
                            {progress.displayPercentText}
                          </span>
                        </div>
                      </article>
                    );
                  })}

                  <button
                    type="button"
                    disabled={currency !== "IDR"}
                    className="cta w-full"
                    onClick={openCreateBudget}
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>{t("Tambah Anggaran")}</span>
                  </button>
                </div>
              )}
            </section>
          )}

          {tab === "goals" && (
            <section className="space-y-5">
              <p className="text-sm text-secondary">
                {t("Progres tabungan dicatat manual.")}
              </p>

              {currency !== "IDR" && (
                <p className="panel p-4 text-sm text-secondary">
                  Target tabungan saat ini tersimpan pada buku IDR untuk menjaga kompatibilitas skema server.
                </p>
              )}

              {bookGoals.length === 0 ? (
                <FeedbackPanel
                  kind="empty"
                  title="Belum ada target tabungan"
                  description="Tambahkan untuk mulai mengelola keuangan."
                  action={
                    currency === "IDR" ? (
                      <button
                        type="button"
                        className="cta"
                        onClick={() => setCreateGoalOpen(true)}
                      >
                        <Plus size={18} aria-hidden="true" />
                        <span>{t("Tambah Target")}</span>
                      </button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-5">
                  {bookGoals.map((g) => {
                    const reached =
                      g.current_saved_minor >= g.target_amount_minor;
                    const pct =
                      g.target_amount_minor > 0
                        ? Math.round(
                            (g.current_saved_minor / g.target_amount_minor) * 100
                          )
                        : 0;
                    const visual = resolveTargetVisual(g.icon, g.color);
                    return (
                      <article
                        key={g.id}
                        data-goal-id={g.id}
                        className="panel space-y-3 p-5 sm:p-7"
                      >
                        <div className="flex items-center gap-2">
                          <Tile
                            circle
                            icon={visual.icon}
                            color={visual.color}
                          />
                          <h2 className="min-w-0 flex-1 break-words font-medium">
                            {g.name}
                          </h2>
                          <button
                            type="button"
                            className="round"
                            aria-label={`Edit target ${g.name}`}
                            onClick={() => openEditGoal(g)}
                          >
                            <Pencil size={17} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="round"
                            aria-label={
                              g.is_archived
                                ? `Pulihkan target ${g.name}`
                                : `Arsipkan target ${g.name}`
                            }
                            onClick={() =>
                              setConfirmGoalAction({ goal: g, kind: "archive" })
                            }
                          >
                            {g.is_archived ? (
                              <RefreshCw size={17} aria-hidden="true" />
                            ) : (
                              <Archive size={17} aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            className="round text-secondary"
                            aria-label={`Hapus target ${g.name}`}
                            onClick={() =>
                              setConfirmGoalAction({ goal: g, kind: "delete" })
                            }
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        </div>

                        <div className="flex flex-wrap justify-between gap-1 text-sm">
                          <PrivateMoney
                            minor={g.current_saved_minor}
                            currency={g.currency}
                          />
                          <span className="text-secondary">
                            {t("dari")}{" "}
                            <PrivateMoney
                              minor={g.target_amount_minor}
                              currency={g.currency}
                            />
                          </span>
                        </div>

                        {progressBar(
                          g.current_saved_minor,
                          g.target_amount_minor,
                          `${t("Target")} ${g.name}`
                        )}

                        <div className="flex flex-wrap justify-between gap-2 text-xs text-secondary">
                          {reached ? (
                            <span className="flex items-center gap-1 text-income">
                              <CheckCircle2 size={15} aria-hidden="true" />
                              {t("Tercapai")}
                            </span>
                          ) : (
                            <span>
                              {t("Kurang")}{" "}
                              <PrivateMoney
                                minor={Math.max(
                                  0,
                                  g.target_amount_minor - g.current_saved_minor
                                )}
                                currency={g.currency}
                              />
                            </span>
                          )}
                          <span className="tabular-nums">
                            {hidden ? "—" : `${pct}%`}
                          </span>
                        </div>
                      </article>
                    );
                  })}

                  <button
                    type="button"
                    disabled={currency !== "IDR"}
                    className="cta w-full"
                    onClick={() => setCreateGoalOpen(true)}
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>{t("Tambah Target")}</span>
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Account Management Menu Modal */}
      {accountMenuAcc && (
        <Modal title="Kelola akun" close={() => setAccountMenuAcc(null)}>
          <div className="space-y-4">
            <div>
              <p className="font-medium">{accountMenuAcc.name}</p>
              <p className="text-sm text-secondary">
                {t("Saldo")} <PrivateMoney minor={accountMenuAcc.current_balance_minor} currency={accountMenuAcc.currency} />
              </p>
            </div>
            <div className="divide-y">
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left hover:text-primary"
                onClick={() => openEditAccount(accountMenuAcc)}
              >
                <Pencil size={18} aria-hidden="true" />
                <span>{t("Edit akun")}</span>
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left hover:text-primary"
                onClick={() => {
                  const target = accountMenuAcc;
                  setAccountMenuAcc(null);
                  setReconciliationAccountId(target.id);
                  setReconciliationOpen(true);
                }}
              >
                <Scale size={18} aria-hidden="true" />
                <span>{t("Rekonsiliasi Saldo")}</span>
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left hover:text-primary"
                onClick={() => openOpeningAdjust(accountMenuAcc)}
              >
                <WalletCards size={18} aria-hidden="true" />
                <span>{t("Koreksi saldo awal")}</span>
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left hover:text-primary"
                onClick={() => {
                  const target = accountMenuAcc;
                  setAccountMenuAcc(null);
                  setConfirmAccAction({ acc: target, kind: "archive" });
                }}
              >
                {accountMenuAcc.is_archived ? (
                  <RefreshCw size={18} aria-hidden="true" />
                ) : (
                  <Archive size={18} aria-hidden="true" />
                )}
                <span>
                  {t(accountMenuAcc.is_archived ? "Pulihkan" : "Arsipkan")}
                </span>
              </button>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 py-3 text-left text-expense"
                onClick={() => {
                  const target = accountMenuAcc;
                  setAccountMenuAcc(null);
                  setConfirmAccAction({ acc: target, kind: "delete" });
                }}
              >
                <Trash2 size={18} aria-hidden="true" />
                <span>{t("Hapus akun")}</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Create Account Modal */}
      {createAccountOpen && (
        <Modal title="Tambah Akun" close={() => setCreateAccountOpen(false)}>
          <form onSubmit={createAccount} className="space-y-4">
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
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setCreateAccountOpen(false)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan Akun")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Edit Account Modal */}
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

      {/* Opening Balance Adjustment Modal */}
      {adjustingAccount && (
        <Modal
          title="Koreksi saldo awal"
          close={() => setAdjustingAccount(null)}
        >
          <form onSubmit={saveOpeningAdjustment} className="space-y-4">
            <p className="text-sm text-secondary">
              {adjustingAccount.name}
            </p>
            <label className="field">
              <span>
                {t("Saldo awal")} ({adjustingAccount.currency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={adjOpening}
                onChange={(e) => setAdjOpening(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <label className="field">
              <span>{t("Alasan koreksi")}</span>
              <input
                type="text"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Contoh: rekonsiliasi saldo rekening"
                className="control"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                className="quiet"
                onClick={() => setAdjustingAccount(null)}
              >
                {t("Batal")}
              </button>
              <button type="submit" className="cta">
                {t("Simpan Koreksi")}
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

      {/* Create Category Modal */}
      {createCategoryOpen && (
        <Modal
          title="Tambah Kategori"
          close={() => setCreateCategoryOpen(false)}
        >
          <form onSubmit={createCategory} className="space-y-4">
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
              {t("Simpan Kategori")}
            </button>
          </form>
        </Modal>
      )}

      {/* Edit Category Modal */}
      {editingCategory && (
        <Modal title="Edit Kategori" close={() => setEditingCategory(null)}>
          <form onSubmit={saveEditCategory} className="space-y-4">
            <CategoryPicker
              name={editCatName}
              onNameChange={setEditCatName}
              icon={editCatIcon}
              onIconChange={setEditCatIcon}
              color={editCatColor}
              onColorChange={setEditCatColor}
            />
            <button type="submit" className="cta w-full">
              {t("Simpan Kategori")}
            </button>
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

      {/* Create Budget Modal */}
      {createBudgetOpen && (
        <Modal
          title="Tambah Anggaran"
          dismissDisabled={budgetSubmitting}
          close={() => {
            if (!budgetSubmitting) {
              setBudgetModalErr(null);
              setCreateBudgetOpen(false);
            }
          }}
        >
          <form onSubmit={saveBudget} className="space-y-4">
            {budgetModalErr && (
              <InlineFeedback kind="error">{budgetModalErr}</InlineFeedback>
            )}
            <BudgetCategoryPreview
              testId="budget-category-preview"
              category={selectedBudgetCat}
              monthLabel={formatMonthHeading(budgetMonth, language)}
              helperText={t("Ikon & warna mengikuti kategori")}
              live
            />
            <label className="field">
              <span>{t("Kategori")}</span>
              <select
                value={selectedBudgetCat?.id ?? budgetCatId}
                onChange={(e) => setBudgetCatId(e.target.value)}
                disabled={budgetSubmitting || activeExpenseCategories.length === 0}
                className="control"
              >
                {activeExpenseCategories.map((c) => (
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
                disabled={budgetSubmitting}
                value={budgetAmt}
                onChange={(e) => setBudgetAmt(e.target.value)}
                placeholder="Contoh: 1500000"
                className="control tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={budgetSubmitting || activeExpenseCategories.length === 0}
              aria-busy={budgetSubmitting}
              className="cta w-full"
            >
              {t(budgetSubmitting ? "Menyimpan…" : "Simpan Anggaran")}
            </button>
          </form>
        </Modal>
      )}

      {editingBudget && (
        <Modal
          title="Edit Anggaran"
          dismissDisabled={budgetEditSubmitting}
          close={() => {
            if (!budgetEditSubmitting) {
              setBudgetEditModalErr(null);
              setEditingBudget(null);
            }
          }}
        >
          <form onSubmit={saveEditBudget} className="space-y-4">
            {budgetEditModalErr && (
              <InlineFeedback kind="error">
                {budgetEditModalErr}
              </InlineFeedback>
            )}
            <BudgetCategoryPreview
              testId="budget-edit-category-identity"
              category={catMap.get(editingBudget.category_id)}
              fallbackName={editingBudget.category_id}
              monthLabel={formatMonthHeading(editingBudget.month_key, language)}
              helperText={t("Kategori tidak dapat diubah setelah anggaran dibuat.")}
            />
            <label className="field">
              <span>
                {t("Batas per bulan")} ({editingBudget.currency})
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                disabled={budgetEditSubmitting}
                value={editBudgetAmt}
                onChange={(e) => setEditBudgetAmt(e.target.value)}
                className="control tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={budgetEditSubmitting}
              aria-busy={budgetEditSubmitting}
              className="cta w-full"
            >
              {t(budgetEditSubmitting ? "Menyimpan…" : "Simpan")}
            </button>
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

      {/* Create Goal Modal */}
      {createGoalOpen && (
        <Modal title="Tambah Target" close={() => setCreateGoalOpen(false)}>
          <form onSubmit={saveGoal} className="space-y-4">
            <IconColorPicker
              name={goalName}
              onNameChange={setGoalName}
              icon={goalIcon}
              onIconChange={setGoalIcon}
              color={goalColor}
              onColorChange={setGoalColor}
              resolveVisual={(i, c) => resolveTargetVisual(i, c)}
              nameLabel="Nama target"
              nameInputName="goal_name"
              namePlaceholder="Contoh: Dana darurat"
              emptyPreviewName="Target baru"
              previewTestId="target-preview-tile"
            />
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
            <button type="submit" className="cta w-full">
              {t("Simpan Target")}
            </button>
          </form>
        </Modal>
      )}

      {editingGoal && (
        <Modal title="Edit Target" close={() => setEditingGoal(null)}>
          <form onSubmit={saveEditGoal} className="space-y-4">
            <IconColorPicker
              name={editGoalName}
              onNameChange={setEditGoalName}
              icon={editGoalIcon}
              onIconChange={setEditGoalIcon}
              color={editGoalColor}
              onColorChange={setEditGoalColor}
              resolveVisual={(i, c) => resolveTargetVisual(i, c)}
              nameLabel="Nama target"
              nameInputName="goal_name"
              namePlaceholder="Contoh: Dana darurat"
              emptyPreviewName="Target baru"
              previewTestId="target-preview-tile"
            />
            <label className="field">
              <span>
                {t("Target Tabungan")} ({editingGoal.currency})
              </span>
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
            <button type="submit" className="cta w-full">
              {t("Simpan Target")}
            </button>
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
