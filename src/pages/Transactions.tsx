import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import {
	Download,
	Loader2,
	Plus,
	Repeat,
	Search,
	Sparkles,
	Tags,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import { toast } from "sonner";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { CsvImportDialog } from "@/features/transactions/components/CsvImportDialog";
import {
	TransactionDialog,
	type TransactionFormData,
} from "@/features/transactions/components/TransactionDialog";
import {
	TransactionTable,
	type TransactionSortDir,
	type TransactionSortField,
} from "@/features/transactions/components/TransactionTable";
import { transactionSubmitError } from "@/features/transactions/form-validation";
import { useAuth } from "@/contexts/AuthContext";
import { usePreferences } from "@/hooks/usePreferences";
import { PageHeading } from "@/components/layout";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/errors";
import { downloadTransactionsCsv } from "@/lib/transaction-csv";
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
	const [isFetchingPage, setIsFetchingPage] = useState(false);
	const [fetchError, setFetchError] = useState(false);
	const [transactions, setTransactions] = useState<Transaction[]>([]);
	const [totalTransactions, setTotalTransactions] = useState(0);
	const [categories, setCategories] = useState<Category[]>([]);
	const [accounts, setAccounts] = useState<Account[]>([]);
	const [allAccounts, setAllAccounts] = useState<Account[]>([]);
	const [page, setPage] = useState(1);
	const [pageSize, setPageSize] = useState(25);
	const [sortField, setSortField] = useState<TransactionSortField>("date");
	const [sortDir, setSortDir] = useState<TransactionSortDir>("desc");
	const [isDialogOpen, setIsDialogOpen] = useState(false);
	const [editingTransaction, setEditingTransaction] =
		useState<Transaction | null>(null);
	const [formData, setFormData] = useState<TransactionFormData>(EMPTY_FORM);
	const [formError, setFormError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);
	const [aiPrompt, setAiPrompt] = useState("");
	const [aiLoading, setAiLoading] = useState(false);
	const [processingRecurring, setProcessingRecurring] = useState(false);
	const [isExportingCsv, setIsExportingCsv] = useState(false);
	const [isImportOpen, setIsImportOpen] = useState(false);
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
	const [bulkCategoryId, setBulkCategoryId] = useState<string>("");
	const [isBulkCategorizing, setIsBulkCategorizing] = useState(false);
	const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
	const [isBulkDeleting, setIsBulkDeleting] = useState(false);

	// Search and type filter live in the URL so views are shareable/refreshable.
	const [searchParams, setSearchParams] = useSearchParams();
	const searchQuery = searchParams.get("q") ?? "";
	const filterType = searchParams.get("type") ?? "all";
	const [debouncedQuery, setDebouncedQuery] = useState(searchQuery);

	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedQuery(searchQuery.trim());
			setPage(1);
		}, 250);
		return () => clearTimeout(timer);
	}, [searchQuery]);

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
			setPage(1);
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
		setPage(1);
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

	const fetchMetadata = useCallback(async () => {
		if (!user) return;
		const [categoriesRes, accountsRes] = await Promise.all([
			api.categories.list(),
			api.accounts.list(),
		]);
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
	}, [user]);

	const fetchSeqRef = useRef(0);

	const fetchData = useCallback(async () => {
		const seq = ++fetchSeqRef.current;
		if (!user) {
			setLoading(false);
			return;
		}

		setIsFetchingPage(true);
		try {
			const offset = (page - 1) * pageSize;
			const [transactionsRes] = await Promise.all([
				api.transactions.list({
					limit: pageSize,
					offset,
					q: debouncedQuery || undefined,
					type: filterType !== "all" ? filterType : undefined,
					sortField,
					sortDir,
				}),
				fetchMetadata(),
			]);

			if (seq !== fetchSeqRef.current) return;
			const rows = (Array.isArray(transactionsRes.transactions)
				? transactionsRes.transactions
				: []) as Transaction[];
			setTransactions(rows);
			setTotalTransactions(
				typeof transactionsRes.total === "number"
					? transactionsRes.total
					: rows.length,
			);
			setFetchError(false);
		} catch (error) {
			if (seq !== fetchSeqRef.current) return;
			console.error("Error fetching data:", error);
			setFetchError(true);
		} finally {
			if (seq === fetchSeqRef.current) {
				setLoading(false);
				setIsFetchingPage(false);
			}
		}
	}, [
		user,
		page,
		pageSize,
		debouncedQuery,
		filterType,
		sortField,
		sortDir,
		fetchMetadata,
	]);

	useEffect(() => {
		fetchData();
	}, [fetchData]);

	// Clear row selection whenever the visible slice changes so stale IDs from
	// another page or filter never linger in bulk actions.
	useEffect(() => {
		setSelectedIds(new Set());
	}, [page, pageSize, debouncedQuery, filterType, sortField, sortDir]);

	const toggleSelect = useCallback((id: string) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}, []);

	const toggleSelectAll = useCallback((ids: string[], checked: boolean) => {
		setSelectedIds((prev) => {
			const next = new Set(prev);
			for (const id of ids) {
				if (checked) next.add(id);
				else next.delete(id);
			}
			return next;
		});
	}, []);

	const selectedTransactions = useMemo(
		() => transactions.filter((t) => selectedIds.has(t.id)),
		[transactions, selectedIds],
	);

	const selectedTypes = useMemo(() => {
		const types = new Set(selectedTransactions.map((t) => t.type));
		return types;
	}, [selectedTransactions]);

	const uniformBulkType =
		selectedTypes.size === 1
			? ([...selectedTypes][0] as Transaction["type"])
			: null;

	const bulkCategories = useMemo(() => {
		if (uniformBulkType !== "income" && uniformBulkType !== "expense") {
			return [];
		}
		return categories.filter((c) => c.type === uniformBulkType);
	}, [categories, uniformBulkType]);

	const handleBulkCategorize = async () => {
		if (selectedIds.size === 0 || !bulkCategoryId || isBulkCategorizing) return;
		setIsBulkCategorizing(true);
		try {
			const categoryId = bulkCategoryId === "__clear__" ? null : bulkCategoryId;
			const res = await api.transactions.bulkCategorize(
				[...selectedIds],
				categoryId,
			);
			toast.success(
				`Updated ${res.updatedCount} transaction${res.updatedCount === 1 ? "" : "s"}`,
			);
			setSelectedIds(new Set());
			setBulkCategoryId("");
			void fetchData();
		} catch (error) {
			toast.error(
				error instanceof ApiError && error.message
					? error.message
					: "Failed to categorize transactions",
			);
		} finally {
			setIsBulkCategorizing(false);
		}
	};

	const handleBulkDelete = async () => {
		if (selectedIds.size === 0 || isBulkDeleting) return;
		setIsBulkDeleting(true);
		try {
			const res = await api.transactions.bulkDelete([...selectedIds]);
			toast.success(
				`Deleted ${res.deletedCount} transaction${res.deletedCount === 1 ? "" : "s"}`,
			);
			setSelectedIds(new Set());
			setIsBulkDeleteOpen(false);
			void fetchData();
		} catch (error) {
			toast.error(
				error instanceof ApiError && error.message
					? error.message
					: "Failed to delete transactions",
			);
		} finally {
			setIsBulkDeleting(false);
		}
	};

	const handleRetry = useCallback(() => {
		api.cache.invalidate("/api/transactions");
		api.cache.invalidate("/api/categories");
		api.cache.invalidate("/api/accounts");
		setFetchError(false);
		setLoading(true);
		void fetchData();
	}, [fetchData]);

	const handleExportCsv = async () => {
		setIsExportingCsv(true);
		try {
			const allRows: Transaction[] = [];
			const pageLimit = 1000;
			let offset = 0;
			let total = Infinity;
			// Paginate through all matching rows (hard safety cap at 10,000 rows).
			while (allRows.length < total && offset < 10_000) {
				const res = await api.transactions.list({
					limit: pageLimit,
					offset,
					q: debouncedQuery || undefined,
					type: filterType !== "all" ? filterType : undefined,
					sortField,
					sortDir,
				});
				const batch = (Array.isArray(res.transactions)
					? res.transactions
					: []) as Transaction[];
				if (batch.length === 0) break;
				allRows.push(...batch);
				total = typeof res.total === "number" ? res.total : allRows.length;
				if (!res.truncated && batch.length < pageLimit) break;
				offset += batch.length;
			}
			downloadTransactionsCsv(allRows);
			if (total > allRows.length) {
				toast.warning(
					`Export capped at ${allRows.length} of ${total} matching transactions`,
				);
			}
		} catch (error) {
			console.error("Error exporting CSV:", error);
			toast.error("Failed to export CSV");
		} finally {
			setIsExportingCsv(false);
		}
	};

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
							onClick={() => setIsImportOpen(true)}
							className="flex-1 sm:flex-none"
						>
							<Upload className="mr-2 h-4 w-4" />
							<span className="hidden sm:inline">Import CSV</span>
							<span className="sm:hidden">Import</span>
						</Button>
						<Button
							variant="outline"
							onClick={handleExportCsv}
							disabled={isExportingCsv}
							className="flex-1 sm:flex-none"
						>
							<Download className="mr-2 h-4 w-4" />
							<span className="hidden sm:inline">
								{isExportingCsv ? "Exporting…" : "Export CSV"}
							</span>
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

			{/* AI Quick Add — compact inline strip */}
			<div className="surface px-3.5 py-2.5">
				<div className="flex flex-col gap-2 sm:flex-row sm:items-center">
					<div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground shrink-0">
						<Sparkles className="h-3.5 w-3.5 text-primary" />
						<span>AI Entry</span>
					</div>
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
						size="sm"
						className="sm:h-8 shrink-0"
					>
						<Sparkles
							className={cn(
								"h-3.5 w-3.5",
								aiLoading && "motion-safe:animate-pulse",
							)}
						/>
						{aiLoading ? "Parsing…" : "Parse"}
					</Button>
				</div>
			</div>

			{/* Unified Filter Toolbar + Transactions Table */}
			<div className="surface overflow-hidden">
				<div className="flex flex-col gap-2.5 border-b border-border px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
					<div className="relative flex-1 max-w-sm">
						<Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
						<Input
							placeholder="Search transactions…"
							value={searchQuery}
							onChange={(e) => setSearchQueryParam(e.target.value)}
							className="pl-8"
							aria-label="Search transactions by description, category, account, or amount"
						/>
					</div>
					<div
						role="group"
						aria-label="Filter by transaction type"
						className="inline-flex items-center rounded-md bg-muted p-0.5 gap-0.5 self-start sm:self-auto overflow-x-auto max-w-full"
					>
						{(
							[
								{ value: "all", label: "All" },
								{ value: "income", label: "Income" },
								{ value: "expense", label: "Expense" },
								{ value: "transfer", label: "Transfer" },
							] as const
						).map((opt) => {
							const active = filterType === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() => setFilterTypeParam(opt.value)}
									aria-pressed={active}
									className={cn(
										"h-[24px] px-2.5 rounded-[5px] text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
										active
											? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06),0_0_0_1px_var(--border)]"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{opt.label}
								</button>
							);
						})}
					</div>
				</div>
				{selectedIds.size > 0 && (
					<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2 text-xs">
						<div className="flex items-center gap-2">
							<span className="font-semibold">
								{selectedIds.size} selected
							</span>
							<Button
								variant="ghost"
								size="sm"
								className="h-7 px-2 text-xs"
								onClick={() => setSelectedIds(new Set())}
							>
								<X className="mr-1 h-3.5 w-3.5" />
								Clear
							</Button>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							<Select
								value={bulkCategoryId}
								onValueChange={setBulkCategoryId}
							>
								<SelectTrigger
									className="h-7 w-[180px] text-xs"
									aria-label="Bulk category"
								>
									<SelectValue
										placeholder={
											bulkCategories.length > 0
												? "Assign category…"
												: "Clear category…"
										}
									/>
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="__clear__">
										Uncategorized (clear)
									</SelectItem>
									{bulkCategories.map((cat) => (
										<SelectItem key={cat.id} value={cat.id}>
											{cat.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Button
								variant="secondary"
								size="sm"
								className="h-7 text-xs"
								disabled={!bulkCategoryId || isBulkCategorizing}
								onClick={() => void handleBulkCategorize()}
							>
								<Tags className="mr-1.5 h-3.5 w-3.5" />
								{isBulkCategorizing ? "Applying…" : "Apply"}
							</Button>
							<Button
								variant="destructive"
								size="sm"
								className="h-7 text-xs"
								onClick={() => setIsBulkDeleteOpen(true)}
							>
								<Trash2 className="mr-1.5 h-3.5 w-3.5" />
								Delete
							</Button>
						</div>
					</div>
				)}
				<TransactionTable
					transactions={transactions}
					totalCount={totalTransactions}
					page={page}
					pageSize={pageSize}
					sortField={sortField}
					sortDir={sortDir}
					onPageChange={setPage}
					onPageSizeChange={(nextSize) => {
						setPageSize(nextSize);
						setPage(1);
					}}
					onSortChange={(field, dir) => {
						setSortField(field);
						setSortDir(dir);
						setPage(1);
					}}
					isFetching={isFetchingPage}
					selectedIds={selectedIds}
					onToggleSelect={toggleSelect}
					onToggleSelectAll={toggleSelectAll}
					formatCurrency={formatCurrency}
					formatDate={formatDate}
					hasActiveFilters={hasActiveFilters}
					onClearFilters={clearFilters}
					onEdit={handleEdit}
					onDelete={handleDelete}
					onAdd={openAddDialog}
				/>
			</div>

			{/* Add/Edit Drawer */}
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

			<CsvImportDialog
				open={isImportOpen}
				onOpenChange={setIsImportOpen}
				accounts={accounts}
				categories={categories}
				formatCurrency={formatCurrency}
				onImported={() => void fetchData()}
			/>

			<AlertDialog
				open={isBulkDeleteOpen}
				onOpenChange={(open) => {
					if (!isBulkDeleting) setIsBulkDeleteOpen(open);
				}}
			>
				<AlertDialogContent className="sm:max-w-[425px]">
					<AlertDialogHeader>
						<AlertDialogTitle className="text-destructive">
							Delete {selectedIds.size} Transaction
							{selectedIds.size === 1 ? "" : "s"}
						</AlertDialogTitle>
						<AlertDialogDescription>
							Permanently delete the {selectedIds.size} selected transaction
							{selectedIds.size === 1 ? "" : "s"}? Account balances will be
							recalculated automatically.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter className="gap-2 sm:gap-2">
						<AlertDialogCancel disabled={isBulkDeleting}>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
							disabled={isBulkDeleting}
							onClick={(e) => {
								e.preventDefault();
								void handleBulkDelete();
							}}
						>
							{isBulkDeleting ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
									Deleting…
								</>
							) : (
								"Delete Selected"
							)}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}

/** Loading skeleton shaped like the loaded page layout. */
function TransactionsSkeleton() {
	return (
		<div className="space-y-4">
			{/* Header */}
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div className="space-y-2">
					<Skeleton className="h-7 w-40" />
					<Skeleton className="h-4 w-64" />
				</div>
				<div className="flex items-center gap-2">
					<Skeleton className="h-8 flex-1 rounded-md sm:w-32 sm:flex-none" />
					<Skeleton className="h-8 flex-1 rounded-md sm:w-24 sm:flex-none" />
					<Skeleton className="h-8 flex-1 rounded-md sm:w-36 sm:flex-none" />
				</div>
			</div>

			{/* AI Quick Add */}
			<Skeleton className="h-12 rounded-[10px]" />

			{/* Unified toolbar + table card */}
			<div className="rounded-[10px] border border-border bg-card overflow-hidden">
				<div className="flex items-center justify-between border-b border-border px-4 py-2.5">
					<Skeleton className="h-8 w-64" />
					<Skeleton className="h-7 w-56" />
				</div>
				<div className="divide-y divide-border/60">
					{Array.from({ length: 8 }, (_, i) => (
						<div key={i} className="px-4 py-2.5">
							<Skeleton className="h-5 w-full" />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}
