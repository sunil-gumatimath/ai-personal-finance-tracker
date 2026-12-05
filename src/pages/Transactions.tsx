import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import {
	Download,
	Filter,
	Plus,
	Repeat,
	Search,
	Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/system/ErrorState";
import {
	TransactionDialog,
	type TransactionFormData,
} from "@/features/transactions/components/TransactionDialog";
import { TransactionTable } from "@/features/transactions/components/TransactionTable";
import { transactionSubmitError } from "@/features/transactions/form-validation";
import { useAuth } from "@/contexts/AuthContext";
import { usePreferences } from "@/hooks/usePreferences";
import { PageHeading } from "@/components/layout";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/errors";
import { downloadTransactionsCsv } from "@/lib/transaction-csv";
import { toNumber } from "@/lib/number";
import { formatUserDate } from "@/lib/format-date";
import { parseTransactionDate } from "@/lib/date-utils";
import type {
	Account,
	Category,
	Transaction,
	TransactionCreatePayload,
} from "@/types";

const EMPTY_FORM: TransactionFormData = {
	type: "expense",
	amount: "",
	description: "",
	category_id: "",
	account_id: "",
	to_account_id: "",
	date: format(new Date(), "yyyy-MM-dd"),
	is_recurring: false,
	recurring_frequency: "",
	recurring_end_date: "",
};

export function Transactions() {
	const { user } = useAuth();
	const { formatCurrency, getCurrencySymbol, preferences } = usePreferences();
	const symbol = getCurrencySymbol();
	const formatDate = useCallback(
		(date: Date) => formatUserDate(date, preferences),
		[preferences],
	);
	const [loading, setLoading] = useState(true);
	const [fetchError, setFetchError] = useState(false);
	const [transactions, setTransactions] = useState<Transaction[]>([]);
	const [categories, setCategories] = useState<Category[]>([]);
	const [accounts, setAccounts] = useState<Account[]>([]);
	const [allAccounts, setAllAccounts] = useState<Account[]>([]);
	const [isDialogOpen, setIsDialogOpen] = useState(false);
	const [editingTransaction, setEditingTransaction] =
		useState<Transaction | null>(null);
	const [formData, setFormData] = useState<TransactionFormData>(EMPTY_FORM);
	const [formError, setFormError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [aiPrompt, setAiPrompt] = useState("");
	const [aiLoading, setAiLoading] = useState(false);
	const [processingRecurring, setProcessingRecurring] = useState(false);

	// Search and type filter live in the URL so views are shareable/refreshable.
	const [searchParams, setSearchParams] = useSearchParams();
	const searchQuery = searchParams.get("q") ?? "";
	const filterType = searchParams.get("type") ?? "all";

	const setSearchQueryParam = useCallback(
		(value: string) => {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					if (value) next.set("q", value);
					else next.delete("q");
					return next;
				},
				{ replace: true },
			);
		},
		[setSearchParams],
	);

	const setFilterTypeParam = useCallback(
		(value: string) => {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					if (value !== "all") next.set("type", value);
					else next.delete("type");
					return next;
				},
				{ replace: true },
			);
		},
		[setSearchParams],
	);

	const clearFilters = useCallback(() => {
		setSearchParams(
			(prev) => {
				const next = new URLSearchParams(prev);
				next.delete("q");
				next.delete("type");
				return next;
			},
			{ replace: true },
		);
	}, [setSearchParams]);

	// TODO(product): the transactions page loads the full history without a
	// limit; decide on pagination/virtualization for large datasets.
	const fetchData = useCallback(async () => {
		if (!user) {
			setLoading(false);
			return;
		}

		try {
			const [transactionsRes, categoriesRes, accountsRes] = await Promise.all([
				api.transactions.list(),
				api.categories.list(),
				api.accounts.list(),
			]);

			setTransactions(
				(Array.isArray(transactionsRes.transactions)
					? transactionsRes.transactions
					: []) as Transaction[],
			);
			setCategories(
				(Array.isArray(categoriesRes.categories)
					? categoriesRes.categories
					: []) as Category[],
			);
			const rawAccounts = (Array.isArray(accountsRes.accounts)
				? accountsRes.accounts
				: []) as Account[];
			setAllAccounts(rawAccounts);
			setAccounts(rawAccounts.filter((a: Account) => a.is_active));
			setFetchError(false);
		} catch (error) {
			console.error("Error fetching data:", error);
			setFetchError(true);
		} finally {
			setLoading(false);
		}
	}, [user]);

	useEffect(() => {
		fetchData();
	}, [fetchData]);

	const handleRetry = useCallback(() => {
		setFetchError(false);
		setLoading(true);
		void fetchData();
	}, [fetchData]);

	const filteredTransactions = useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		return transactions.filter((t) => {
			// Match descriptions, category AND account names, plus raw amounts
			// ("12.5" or "12.50" both find $12.50).
			const matchesSearch =
				query === "" ||
				(t.description?.toLowerCase().includes(query) ?? false) ||
				(t.category?.name?.toLowerCase().includes(query) ?? false) ||
				(t.account?.name?.toLowerCase().includes(query) ?? false) ||
				String(toNumber(t.amount)).includes(query) ||
				toNumber(t.amount).toFixed(2).includes(query);
			const matchesType = filterType === "all" || t.type === filterType;
			return matchesSearch && matchesType;
		});
	}, [transactions, searchQuery, filterType]);

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!user || isSaving) return;

		// Field-level validation lives in TransactionDialog; these are defensive
		// guards so NaN/zero amounts and missing accounts never reach the API.
		// Report WHY instead of returning silently with the dialog still open.
		const guardError = transactionSubmitError(formData);
		if (guardError) {
			setFormError(guardError);
			return;
		}

		const amount = Number.parseFloat(formData.amount);
		setFormError(null);
		setIsSaving(true);

		try {
			const transactionData: TransactionCreatePayload = {
				type: formData.type,
				amount,
				description: formData.description || null,
				category_id: formData.category_id || null,
				account_id: formData.account_id,
				date: formData.date,
				is_recurring: formData.is_recurring,
				recurring_frequency: formData.is_recurring
					? ((formData.recurring_frequency ||
							null) as TransactionCreatePayload["recurring_frequency"])
					: null,
				recurring_end_date: formData.is_recurring
					? formData.recurring_end_date || null
					: null,
				to_account_id:
					formData.type === "transfer" ? formData.to_account_id || null : null,
			};

			if (editingTransaction) {
				await api.transactions.update(editingTransaction.id, transactionData);
				toast.success("Transaction updated successfully");
			} else {
				await api.transactions.create(transactionData);
				toast.success("Transaction added successfully");
			}

			resetForm();
			setIsDialogOpen(false); // keep the dialog open until the save resolves
			fetchData();
		} catch (error) {
			console.error("Error saving transaction:", error);
			// Surface API failures via the inline banner only — no duplicate toast.
			setFormError(
				error instanceof ApiError && error.message
					? error.message
					: "Failed to save transaction",
			);
		} finally {
			setIsSaving(false);
		}
	};

	const handleDelete = async (id: string) => {
		try {
			await api.transactions.delete(id);
			toast.success("Transaction deleted");
			fetchData();
		} catch (error) {
			console.error("Error deleting transaction:", error);
			toast.error("Failed to delete transaction");
		}
	};

	/**
	 * `<input type="date">` only accepts `yyyy-MM-dd`. The API can hand back a
	 * full timestamp, which made the native control render blank and would have
	 * written an empty date on save — so normalise through the shared parser
	 * (which also keeps the value in LOCAL time, avoiding off-by-one days).
	 */
	const toDateInputValue = (value: string | null | undefined): string => {
		if (!value) return "";
		const parsed = parseTransactionDate(value);
		if (Number.isNaN(parsed.getTime())) return "";
		return format(parsed, "yyyy-MM-dd");
	};

	const handleEdit = (transaction: Transaction) => {
		setEditingTransaction(transaction);
		setFormData({
			type: transaction.type,
			amount: transaction.amount.toString(),
			description: transaction.description || "",
			category_id: transaction.category_id || "",
			account_id: transaction.account_id,
			to_account_id: transaction.to_account_id || "",
			date: toDateInputValue(transaction.date),
			is_recurring: transaction.is_recurring || false,
			recurring_frequency: transaction.recurring_frequency || "",
			recurring_end_date: toDateInputValue(transaction.recurring_end_date),
		});
		setFormError(null);
		setIsDialogOpen(true);
	};

	const resetForm = useCallback(() => {
		setEditingTransaction(null);
		setFormData({ ...EMPTY_FORM, account_id: accounts[0]?.id || "" });
		setFormError(null);
	}, [accounts]);

	const openAddDialog = useCallback(() => {
		resetForm();
		setIsDialogOpen(true);
	}, [resetForm]);

	// Deep link support: /transactions?action=new opens the create dialog once,
	// then strips the param (keeping q/type filters!) so back/refresh don't
	// re-trigger it.
	useEffect(() => {
		if (searchParams.get("action") === "new" && !loading) {
			setSearchParams(
				(prev) => {
					const next = new URLSearchParams(prev);
					next.delete("action");
					return next;
				},
				{ replace: true },
			);
			openAddDialog();
		}
	}, [searchParams, setSearchParams, loading, openAddDialog]);

	/** Natural-language quick entry: parse the prompt, prefill the dialog. */
	const handleAiParse = async () => {
		const prompt = aiPrompt.trim();
		if (!prompt) return;
		setAiLoading(true);
		try {
			const { parsed } = await api.ai.parseTransaction(prompt);
			const defaultAccountId = accounts[0]?.id || "";
			setEditingTransaction(null);
			setFormData({
				type: parsed.type,
				amount: parsed.amount.toString(),
				description: parsed.description || "",
				category_id: parsed.category_id || "",
				account_id: parsed.account_id || defaultAccountId,
				to_account_id: parsed.to_account_id || "",
				date: parsed.date || format(new Date(), "yyyy-MM-dd"),
				is_recurring: false,
				recurring_frequency: "",
				recurring_end_date: "",
			});
			setAiPrompt("");
			setIsDialogOpen(true);
			toast.success("Parsed — review and save");
		} catch (error) {
			console.error("AI parse error:", error);
			const message =
				error instanceof ApiError
					? error.message
					: "Could not parse that as a transaction";
			toast.error(message);
		} finally {
			setAiLoading(false);
		}
	};

	/** Materialize due recurring occurrences for this user right now. */
	const handleProcessRecurring = async () => {
		setProcessingRecurring(true);
		try {
			const result = await api.transactions.processRecurring();
			const created = Array.isArray(result.created) ? result.created.length : 0;
			if (created > 0) {
				toast.success(
					`Created ${created} recurring transaction${created === 1 ? "" : "s"}` +
						(result.completed > 0
							? `, completed ${result.completed} series`
							: ""),
				);
			} else {
				toast.info("No recurring transactions are due right now");
			}
			fetchData();
		} catch (error) {
			console.error("Process recurring error:", error);
			toast.error("Failed to process recurring transactions");
		} finally {
			setProcessingRecurring(false);
		}
	};

	// Include inactive accounts referenced by the currently edited transaction so
	// its Account / To Account selector never renders blank as "Select account".
	const dialogAccounts = useMemo(() => {
		if (!editingTransaction) return accounts;
		const activeIds = new Set(accounts.map((a) => a.id));
		const extras = allAccounts.filter(
			(a) =>
				!activeIds.has(a.id) &&
				(a.id === editingTransaction.account_id ||
					a.id === editingTransaction.to_account_id),
		);
		return extras.length > 0 ? [...accounts, ...extras] : accounts;
	}, [accounts, allAccounts, editingTransaction]);

	if (loading) {
		return <TransactionsSkeleton />;
	}

	if (fetchError) {
		return (
			<div className="py-8">
				<ErrorState
					title="Couldn't load transactions"
					message="We couldn't load your transactions, categories, or accounts. Check your connection and try again."
					onRetry={handleRetry}
				/>
			</div>
		);
	}

	const hasActiveFilters = Boolean(searchQuery || filterType !== "all");

	return (
		<div className="space-y-6">
			{/* Header */}
			<PageHeading
				path="/transactions"
				actions={
					<>
						<Button
							variant="outline"
							onClick={handleProcessRecurring}
							disabled={processingRecurring}
							title="Create occurrences for due recurring transactions"
							className="flex-1 sm:flex-none"
						>
							<Repeat
								className={cn(
									"mr-2 h-4 w-4",
									processingRecurring && "motion-safe:animate-spin",
								)}
							/>
							<span className="hidden sm:inline">Process Recurring</span>
							<span className="sm:hidden">Recurring</span>
						</Button>
						<Button
							variant="outline"
							onClick={() => downloadTransactionsCsv(filteredTransactions)}
							className="flex-1 sm:flex-none"
						>
							<Download className="mr-2 h-4 w-4" />
							<span className="hidden sm:inline">Export CSV</span>
							<span className="sm:hidden">Export</span>
						</Button>
						<Button onClick={openAddDialog} className="flex-1 sm:flex-none">
							<Plus className="mr-2 h-4 w-4" />
							<span className="hidden sm:inline">Add Transaction</span>
							<span className="sm:hidden">Add</span>
						</Button>
					</>
				}
			/>

			{/* AI Quick Add */}
			<div className="group surface surface-hover backdrop-blur-sm p-6 transition-[border-color,background-color] duration-200 hover:border-border hover:bg-card/80">
				<div className="surface-sheen absolute inset-0 pointer-events-none" />
				<div className="relative flex flex-col gap-3">
					<div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
						<Sparkles className="h-4 w-4 text-primary" />
						<span>Add with AI</span>
					</div>
					<div className="flex flex-col gap-2 sm:flex-row">
						<Input
							placeholder={`Try: paid ${symbol}45 for groceries yesterday, or salary of ${symbol}2,000 on the 1st`}
							value={aiPrompt}
							onChange={(e) => setAiPrompt(e.target.value)}
							disabled={aiLoading}
							aria-label="Describe the transaction to add"
							spellCheck={false}
							autoComplete="off"
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									handleAiParse();
								}
							}}
							className="flex-1"
						/>
						<Button
							onClick={handleAiParse}
							disabled={aiLoading || !aiPrompt.trim()}
							variant="secondary"
						>
							<Sparkles
								className={`mr-2 h-4 w-4 ${
									aiLoading ? "motion-safe:animate-pulse" : ""
								}`}
							/>
							{aiLoading ? "Parsing…" : "Parse"}
						</Button>
					</div>
				</div>
			</div>

			{/* Filters */}
			<div className="group surface surface-hover backdrop-blur-sm p-6 transition-[border-color,background-color] duration-200 hover:border-border hover:bg-card/80">
				<div className="surface-sheen absolute inset-0 pointer-events-none" />
				<div className="relative flex flex-col gap-4 sm:flex-row">
					<div className="relative flex-1">
						<Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							placeholder="Search transactions…"
							value={searchQuery}
							onChange={(e) => setSearchQueryParam(e.target.value)}
							className="pl-10"
							aria-label="Search transactions by description, category, account, or amount"
						/>
					</div>
					<div className="flex gap-2">
						<Select value={filterType} onValueChange={setFilterTypeParam}>
							<SelectTrigger className="w-[140px]" aria-label="Filter by type">
								<Filter className="mr-2 h-4 w-4" />
								<SelectValue placeholder="Filter" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All Types</SelectItem>
								<SelectItem value="income">Income</SelectItem>
								<SelectItem value="expense">Expense</SelectItem>
								<SelectItem value="transfer">Transfer</SelectItem>
							</SelectContent>
						</Select>
					</div>
				</div>
			</div>

			{/* Transactions Table */}
			<div className="group surface surface-hover backdrop-blur-sm transition-[border-color,background-color] duration-200 hover:border-border hover:bg-card/80">
				<div className="surface-sheen absolute inset-0 pointer-events-none" />
				{/* Count lives in the table's own pagination bar (which knows about
				    sorting + paging) — a second "Showing X of Y" here reported a
				    different number for the same data. */}
				<div className="relative px-6 pt-6">
					<h3 className="text-base font-semibold">All Transactions</h3>
				</div>
				<div className="relative px-6 pb-6">
					<TransactionTable
						transactions={filteredTransactions}
						formatCurrency={formatCurrency}
						formatDate={formatDate}
						hasActiveFilters={hasActiveFilters}
						onClearFilters={clearFilters}
						onEdit={handleEdit}
						onDelete={handleDelete}
						onAdd={openAddDialog}
					/>
				</div>
			</div>

			{/* Add/Edit Dialog */}
			<TransactionDialog
				open={isDialogOpen}
				onOpenChange={setIsDialogOpen}
				editingTransaction={editingTransaction}
				formData={formData}
				setFormData={setFormData}
				categories={categories}
				accounts={dialogAccounts}
				onSubmit={handleSubmit}
				error={formError}
				isSaving={isSaving}
			/>
		</div>
	);
}

/** Loading skeleton shaped like the loaded page layout. */
function TransactionsSkeleton() {
	return (
		<div className="space-y-6 animate-in fade-in duration-200">
			{/* Header */}
			<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
				<div className="space-y-2">
					<Skeleton className="h-8 w-48" />
					<Skeleton className="h-4 w-72" />
				</div>
				<div className="flex items-center gap-2">
					<Skeleton className="h-9 flex-1 rounded-md sm:w-36 sm:flex-none" />
					<Skeleton className="h-9 flex-1 rounded-md sm:w-28 sm:flex-none" />
					<Skeleton className="h-9 flex-1 rounded-md sm:w-40 sm:flex-none" />
				</div>
			</div>

			{/* AI Quick Add */}
			<Skeleton className="h-[118px] rounded-xl" />

			{/* Filters */}
			<Skeleton className="h-[106px] rounded-xl" />

			{/* Table card */}
			<div className="space-y-4 rounded-xl border border-border/50 bg-card/50 p-6">
				<Skeleton className="h-5 w-44" />
				<div className="space-y-3">
					{Array.from({ length: 8 }, (_, i) => (
						<Skeleton key={i} className="h-10 w-full" />
					))}
				</div>
			</div>
		</div>
	);
}
