/**
 * API Response types — strongly typed interfaces for every API endpoint.
 * Uses existing database types from ./database.ts where possible.
 */

import type { AccentName } from "@/components/system/themes";
import type {
	Account,
	Transaction,
	Category,
	Budget,
	Goal,
	Debt,
	DebtPayment,
} from "./database";

// ─── Auth ────────────────────────────────────────────────────────────────────

export interface AuthUser {
	id: string;
	email?: string;
	user_metadata: {
		full_name?: string;
		avatar_url?: string | null;
	};
	app_metadata: Record<string, unknown>;
	aud: string;
	created_at: string;
}

export interface AuthResponse {
	user: AuthUser;
}

export interface LogoutResponse {
	ok: boolean;
}

// ─── Profile ─────────────────────────────────────────────────────────────────

export interface UserPreferences {
	currency?: string;
	dateFormat?: string;
	hideBalances?: boolean;
	aiProvider?: string;
	kilocodeApiKeyConfigured?: boolean;
	kilocodeModel?: string;
	/**
	 * Accent id (see `ACCENT_OPTIONS`). Previously missing here, so
	 * `savePreferences({ accent })` type-checked only because excess-property
	 * checks don't apply to non-literal objects — the field was being sent
	 * without the type contract documenting it.
	 */
	accent?: AccentName;
}

export interface ProviderApiKeyUpdate {
	kilocodeApiKey?: string | null;
}

export interface ProfileResponse {
	preferences: UserPreferences | null;
	currency: string | null;
}

export interface ProfileUpdateResponse {
	ok: boolean;
	preferences: UserPreferences | null;
	currency: string | null;
}

export interface ProfileUpdatePayload {
	preferences?: UserPreferences;
	apiKeys?: ProviderApiKeyUpdate;
	currency?: string;
	full_name?: string;
	avatar_url?: string | null;
}

// ─── Accounts ────────────────────────────────────────────────────────────────

export interface AccountsListResponse {
	accounts: Account[];
}

export interface AccountResponse {
	account: Account;
}

export interface AccountCreatePayload {
	name: string;
	type: Account["type"];
	balance?: number;
	currency?: string;
	color?: string;
	icon?: string;
	is_active?: boolean;
}

export type AccountUpdatePayload = Partial<AccountCreatePayload>;

export interface LinkedCountResponse {
	count: number;
}

export interface AccountReconcilePayload {
	targetBalance: number;
	date?: string;
	description?: string;
}

export interface AccountReconcileResponse {
	account: Account;
	adjustmentTransaction: Transaction | null;
	difference: number;
}

// ─── Categories ──────────────────────────────────────────────────────────────

export interface CategoriesListResponse {
	categories: Category[];
}

export interface CategoryResponse {
	category: Category;
}

export interface CategoryPayload {
	name: string;
	type: Category["type"];
	color?: string;
	icon?: string;
	parent_id?: string | null;
}

// ─── Transactions ────────────────────────────────────────────────────────────

export interface TransactionsListResponse {
	transactions: Transaction[];
	/** Rows matching the query BEFORE any `limit` was applied. */
	total?: number;
	/** True when `limit` dropped rows, i.e. this is a partial view. */
	truncated?: boolean;
}

export interface TransactionSummaryMonthlyPoint {
	month: string;
	income: number;
	expenses: number;
	net: number;
	count: number;
}

export interface TransactionSummaryCategoryPoint {
	category_id: string | null;
	name: string;
	color: string | null;
	amount: number;
	count: number;
}

export interface TransactionsSummaryResponse {
	monthly: TransactionSummaryMonthlyPoint[];
	categories: TransactionSummaryCategoryPoint[];
	totals: {
		income: number;
		expenses: number;
		net: number;
		count: number;
	};
}

export interface BulkDeleteTransactionsResponse {
	deletedCount: number;
}

export interface BulkCategorizeTransactionsResponse {
	updatedCount: number;
}

export interface ImportTransactionRowPayload {
	date: string;
	description: string;
	amount: number;
	type: Transaction["type"];
	category_id?: string | null;
}

export interface ImportTransactionsPayload {
	account_id: string;
	rows: ImportTransactionRowPayload[];
	skipDuplicates?: boolean;
}

export interface ImportTransactionsResponse {
	imported: number;
	skippedDuplicates: number;
	transactions: Transaction[];
}

export interface TransactionResponse {
	transaction: Transaction;
}

export interface TransactionCreatePayload {
	account_id: string;
	category_id?: string | null;
	to_account_id?: string | null;
	type: Transaction["type"];
	amount: number;
	description?: string | null;
	notes?: string | null;
	date: string;
	is_recurring?: boolean;
	recurring_frequency?: Transaction["recurring_frequency"];
	recurring_end_date?: string | null;
}

export type TransactionUpdatePayload = Partial<TransactionCreatePayload>;

/** Result of the recurring-occurrence materialization endpoint. */
export interface ProcessRecurringResponse {
	created: Transaction[];
	completed: number;
	/**
	 * Templates that could not be materialized (e.g. the account or category was
	 * deleted). Surfaced so a partial run is visible instead of silently
	 * reporting fewer created rows than the user expected.
	 */
	failed?: number;
}

// ─── Budgets ─────────────────────────────────────────────────────────────────

export interface BudgetsListResponse {
	budgets: Budget[];
}

export interface BudgetResponse {
	budget: Budget;
}

export interface BudgetPayload {
	category_id: string;
	amount: number;
	period: Budget["period"];
	start_date: string;
	end_date?: string | null;
}

// ─── Goals ───────────────────────────────────────────────────────────────────

export interface GoalsListResponse {
	goals: Goal[];
}

export interface GoalResponse {
	goal: Goal;
}

export interface GoalPayload {
	name: string;
	target_amount: number;
	current_amount?: number;
	deadline?: string | null;
	color?: string;
	icon?: string;
}

// ─── Debts ───────────────────────────────────────────────────────────────────

export interface DebtsListResponse {
	debts: Debt[];
}

export interface DebtResponse {
	debt: Debt;
}

export interface DebtPayload {
	name: string;
	type: Debt["type"];
	original_amount: number;
	current_balance: number;
	interest_rate: number;
	minimum_payment: number;
	due_day?: number | null;
	start_date: string;
	end_date?: string | null;
	lender?: string | null;
	notes?: string | null;
	color?: string;
	icon?: string;
	is_active?: boolean;
}

export interface DebtPaymentsListResponse {
	payments: DebtPayment[];
}

export interface DebtPaymentResponse {
	payment: DebtPayment;
	/**
	 * Updated debt row returned by the server (with server-computed
	 * current_balance). Optional so older backends without it still work —
	 * consumers fall back to refetching the debts list.
	 */
	debt?: Debt;
}

export interface DebtPaymentPayload {
	/**
	 * The debt this payment settles.
	 *
	 * Sent as the `?debtId=` query parameter by `api.debts.payments.create`,
	 * so it is NOT part of the POST body. Omitted rather than `string` because
	 * leaving it required made the client type lie: every real call omitted it.
	 */
	debt_id?: string;
	amount: number;
	principal_amount?: number;
	interest_amount?: number;
	payment_date: string;
	notes?: string | null;
}

// ─── AI ──────────────────────────────────────────────────────────────────────

export interface AiInsight {
	id: string;
	type: "anomaly" | "coaching" | "kudo";
	title: string;
	description: string;
	category?: string;
	amount?: number;
	date?: string;
	is_dismissed?: boolean;
	created_at?: string;
}

export interface AiInsightsResponse {
	insights: AiInsight[];
}

/** Fields extracted by the AI from a natural-language transaction instruction. */
export interface AiParsedTransaction {
	type: "income" | "expense" | "transfer";
	amount: number;
	description: string | null;
	date: string;
	category_id: string | null;
	account_id: string | null;
	to_account_id: string | null;
	currency: string;
}

export interface AiParseResponse {
	parsed: AiParsedTransaction;
}

export interface AiDigest {
	id: string;
	user_id: string;
	week_start: string;
	content: string;
	created_at: string;
}

export interface AiDigestResponse {
	digest: AiDigest | null;
	history?: AiDigest[];
}

// ─── Generic ─────────────────────────────────────────────────────────────────

export interface OkResponse {
	ok: boolean;
}

export interface SystemLogEntry {
	id: string;
	timestamp: string;
	action: string;
	resource: string;
	oldValue: string | null;
	newValue: string | null;
	userId: string | null;
	userEmail: string | null;
	severity: "info" | "warning" | "error" | "critical";
	status: "success" | "failure";
	metadata: Record<string, unknown>;
}

export interface SystemLogsResponse {
	logs: SystemLogEntry[];
	/** Full matched count for the user's scope before the server limit. */
	total?: number;
}

// Alias used by the system-logs UI (logs page, log-formatter, useSystemLogs)
export type LogEntry = SystemLogEntry;

// Re-export database types for convenience
export type {
	Account,
	Transaction,
	Category,
	Budget,
	Goal,
	Debt,
	DebtPayment,
};
