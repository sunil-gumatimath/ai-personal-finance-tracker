import { useState, useEffect, useCallback } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	StatCard,
	RecentTransactions,
	SpendingChart,
	BudgetOverview,
	BudgetLimitsCard,
	AICoach,
} from "@/features/dashboard";
import { api } from "@/lib/api-client";
import { useAuth } from "@/contexts/AuthContext";
import { usePreferences } from "@/hooks/usePreferences";
import { currencyLocales } from "@/types/preferences";
import { parseTransactionDate } from "@/lib/date-utils";
import { toNumber, formatPercent } from "@/lib/number";
import { toDateKey, savingsRatePercent } from "@/lib/date-range";
import type {
	Transaction,
	DashboardStats,
	SpendingByCategory,
	MonthlyTrend,
	Category,
	Budget,
} from "@/types";
import { Link } from "react-router-dom";
import { useAIInsights, type Insight } from "@/hooks/useAIInsights";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/system/ErrorState";
import { PageHeading } from "@/components/layout";

// Extended stats to include last month for comparisons.
// Deltas are `null` whenever there is no honest baseline (last month was 0),
// so the UI can hide badges instead of fabricating "+100%".
interface ExtendedDashboardStats extends DashboardStats {
	lastMonthIncome: number;
	lastMonthExpenses: number;
	incomeChange: number | null;
	expensesChange: number | null;
}

// Local YYYY-MM-DD for a Date. Same logic as `toDateKey` in @/lib/date-range;
// kept local because it takes a `Date` and is only used to build period
// boundaries here. Transaction dates go through `toDateKey`.
function getLocalDateString(date: Date): string {
	return toDateKey(date);
}

const EMPTY_STATS: ExtendedDashboardStats = {
	totalBalance: 0,
	monthlyIncome: 0,
	monthlyExpenses: 0,
	monthlyNet: 0,
	savingsRate: 0,
	lastMonthIncome: 0,
	lastMonthExpenses: 0,
	incomeChange: null,
	expensesChange: null,
};

/** Mirrors a loaded StatCard cell while its section fetch is in flight. */
function StatCardSkeleton() {
	return (
		<div className="flex flex-col gap-2 px-4 py-3.5" aria-hidden="true">
			<Skeleton className="h-3.5 w-24" />
			<Skeleton className="h-6 w-28" />
			<Skeleton className="h-3 w-20" />
		</div>
	);
}

export function Dashboard() {
	const { user } = useAuth();
	const { formatCurrency, preferences } = usePreferences();
	const locale = currencyLocales[preferences.currency] || "en-US";
	const [stats, setStats] = useState<ExtendedDashboardStats>(EMPTY_STATS);
	const [recentTransactions, setRecentTransactions] = useState<Transaction[]>(
		[],
	);
	const [monthlyTrends, setMonthlyTrends] = useState<MonthlyTrend[]>([]);
	const [spendingByCategory, setSpendingByCategory] = useState<
		SpendingByCategory[]
	>([]);
	const [previousMonthSpending, setPreviousMonthSpending] = useState<
		SpendingByCategory[]
	>([]);
	const [budgets, setBudgets] = useState<Budget[]>([]);

	// Granular loading flags so each section can show its own skeleton
	// instead of holding the whole page hostage behind one spinner.
	const [loadingStats, setLoadingStats] = useState(true);
	const [loadingBalance, setLoadingBalance] = useState(true);
	const [loadingCategories, setLoadingCategories] = useState(true);
	const [loadingTrends, setLoadingTrends] = useState(true);
	const [loadingRecent, setLoadingRecent] = useState(true);
	const [loadingBudgets, setLoadingBudgets] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const loadDashboard = useCallback(async () => {
		// No synchronous state resets here: on mount the loading flags already
		// start `true` and error starts `null`, so the effect below triggers no
		// cascading sync renders. Retries go through `retryDashboard`, which
		// performs the resets from an event handler before calling this.
		if (!user) {
			return;
		}

		try {
			const now = new Date();
			const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
			const startOfLastMonth = new Date(
				now.getFullYear(),
				now.getMonth() - 1,
				1,
			);
			const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

			// Use local date strings to avoid timezone issues
			const startOfMonthStr = getLocalDateString(startOfMonth);
			const startOfLastMonthStr = getLocalDateString(startOfLastMonth);
			const sixMonthsAgoStr = getLocalDateString(sixMonthsAgo);

			const transactionsRes = await api.transactions.list({
				since: sixMonthsAgoStr,
			});
			const allTransactions = (transactionsRes.transactions ||
				[]) as Transaction[];
			setRecentTransactions(allTransactions.slice(0, 10));
			setLoadingRecent(false);

			// Fetch accounts & budgets in parallel
			const accountsPromise = api.accounts.list();
			const budgetsPromise = api.budgets.list();

			type TwoMonthRow = {
				type: Transaction["type"];
				amount: Transaction["amount"];
				date: string | Date;
				category: Category | null;
			};

			const twoMonthData = allTransactions.filter((t) => {
				return toDateKey(t.date) >= startOfLastMonthStr;
			}) as TwoMonthRow[];

			{
				// Split into current and last month. `toDateKey` is the shared
				// local-date extraction; the hand-rolled `normalizeDate` this
				// replaces used `String(date).split("T")[0]`, which silently
				// misbehaves for a `Date` (String(Date) has no "T", so the split
				// returned the whole string).
				const currentMonthData = twoMonthData.filter(
					(t) => toDateKey(t.date) >= startOfMonthStr,
				);
				const lastMonthData = twoMonthData.filter(
					(t) =>
						toDateKey(t.date) >= startOfLastMonthStr &&
						toDateKey(t.date) < startOfMonthStr,
				);

				// Calculate current month stats
				const income = currentMonthData
					.filter((t) => t.type === "income")
					.reduce((sum, t) => sum + toNumber(t.amount), 0);
				const expenses = currentMonthData
					.filter((t) => t.type === "expense")
					.reduce((sum, t) => sum + toNumber(t.amount), 0);

				const lastMonthIncome = lastMonthData
					.filter((t) => t.type === "income")
					.reduce((sum, t) => sum + toNumber(t.amount), 0);
				const lastMonthExpenses = lastMonthData
					.filter((t) => t.type === "expense")
					.reduce((sum, t) => sum + toNumber(t.amount), 0);

				// Percentage changes — only when an honest baseline exists.
				// No last-month data ⇒ null ⇒ the UI hides the badge rather than
				// inventing "+100%" out of thin air.
				const incomeChange =
					lastMonthIncome > 0
						? ((income - lastMonthIncome) / lastMonthIncome) * 100
						: null;
				const expensesChange =
					lastMonthExpenses > 0
						? ((expenses - lastMonthExpenses) / lastMonthExpenses) * 100
						: null;

				setStats({
					totalBalance: 0, // Will be updated by accounts fetch
					monthlyIncome: income,
					monthlyExpenses: expenses,
					monthlyNet: income - expenses,
					savingsRate: savingsRatePercent(income, expenses),
					lastMonthIncome,
					lastMonthExpenses,
					incomeChange,
					expensesChange,
				});
				setLoadingStats(false);

				// Calculate Spending by Category. Shares are computed against the
				// CATEGORIZED subtotal so slices genuinely sum to ~100% (uncategorized
				// spend is excluded from the pie rather than diluting every share).
				const categoryMap = new Map<
					string,
					{ amount: number; color: string }
				>();
				let categorizedTotal = 0;

				currentMonthData
					.filter((t) => t.type === "expense" && t.category)
					.forEach((t) => {
						const amount = toNumber(t.amount);
						categorizedTotal += amount;
						const category = t.category;
						const catName = category?.name || "Uncategorized";
						const catColor = category?.color || "#94a3b8";
						const current = categoryMap.get(catName) || {
							amount: 0,
							color: catColor,
						};
						categoryMap.set(catName, {
							amount: current.amount + amount,
							color: catColor,
						});
					});

				const spendingData: SpendingByCategory[] = Array.from(
					categoryMap.entries(),
				)
					.map(([category, { amount, color }]) => ({
						category,
						amount,
						color,
						percentage:
							categorizedTotal > 0 ? (amount / categorizedTotal) * 100 : 0,
					}))
					.sort((a, b) => b.amount - a.amount);

				setSpendingByCategory(spendingData);
				setLoadingCategories(false);

				// Calculate Spending by Category for last month
				const lastCategoryMap = new Map<
					string,
					{ amount: number; color: string }
				>();
				let lastCategorizedTotal = 0;

				lastMonthData
					.filter((t) => t.type === "expense" && t.category)
					.forEach((t) => {
						const amount = toNumber(t.amount);
						lastCategorizedTotal += amount;
						const category = t.category;
						const catName = category?.name || "Uncategorized";
						const catColor = category?.color || "#94a3b8";
						const current = lastCategoryMap.get(catName) || {
							amount: 0,
							color: catColor,
						};
						lastCategoryMap.set(catName, {
							amount: current.amount + amount,
							color: catColor,
						});
					});

				const lastSpendingData: SpendingByCategory[] = Array.from(
					lastCategoryMap.entries(),
				)
					.map(([category, { amount, color }]) => ({
						category,
						amount,
						color,
						percentage:
							lastCategorizedTotal > 0 ? (amount / lastCategorizedTotal) * 100 : 0,
					}))
					.sort((a, b) => b.amount - a.amount);

				setPreviousMonthSpending(lastSpendingData);
			}

			// Fetch 6-month trend data
			const trendData = allTransactions
				.filter((t) => toDateKey(t.date) >= sixMonthsAgoStr)
				.map((t) => ({
					type: t.type,
					amount: t.amount as number,
					date: String(t.date),
				}));

			{
				// Bucket by the transaction's LOCAL date parts (year-month key).
				// Formatting UTC-parsed dates with toLocaleString shifted months
				// for timezones behind UTC.
				const monthKey = (date: string): string => {
					const d = parseTransactionDate(date);
					return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
				};

				const monthsMap = new Map<
					string,
					{ income: number; expenses: number }
				>();

				// Initialize last 6 months with their year-month keys
				const orderedMonths: Array<{ key: string; label: string }> = [];
				for (let i = 5; i >= 0; i--) {
					const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
					const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
					orderedMonths.push({
						key,
						label: d.toLocaleString("default", { month: "short" }),
					});
					monthsMap.set(key, { income: 0, expenses: 0 });
				}

				trendData.forEach((t) => {
					const key = monthKey(t.date);
					if (monthsMap.has(key)) {
						const current = monthsMap.get(key)!;
						if (t.type === "income") current.income += toNumber(t.amount);
						if (t.type === "expense") current.expenses += toNumber(t.amount);
					}
				});

				const monthlyTrendData: MonthlyTrend[] = orderedMonths.map(
					({ key, label }) => ({
						month: label,
						income: monthsMap.get(key)?.income || 0,
						expenses: monthsMap.get(key)?.expenses || 0,
					}),
				);

				setMonthlyTrends(monthlyTrendData);
				setLoadingTrends(false);
			}

			// Fetch accounts & budgets (already started in parallel)
			const [accountsRes, budgetsRes] = await Promise.all([
				accountsPromise,
				budgetsPromise,
			]);
			const rawAccounts = accountsRes.accounts || [];
			const totalBalance = rawAccounts
				.filter((a) => a.is_active)
				.reduce((sum: number, a) => sum + toNumber(a.balance), 0);
			setStats((prev) => ({ ...prev, totalBalance }));
			setLoadingBalance(false);
			setBudgets((budgetsRes.budgets || []) as Budget[]);
			setLoadingBudgets(false);
		} catch (error) {
			console.error("Error fetching dashboard data:", error);
			// Never render silent zeros over a failed fetch — surface it.
			setError(
				error instanceof Error
					? error.message
					: "We couldn't load your dashboard data.",
			);
			setLoadingStats(false);
			setLoadingBalance(false);
			setLoadingCategories(false);
			setLoadingTrends(false);
			setLoadingRecent(false);
			setLoadingBudgets(false);
		}
	}, [user]);

	useEffect(() => {
		// Explicit async boundary: every setState inside loadDashboard happens
		// after its first await, and the explicit await keeps the compiler lint
		// (react-hooks/set-state-in-effect) able to verify that.
		(async () => {
			await loadDashboard();
		})();
	}, [loadDashboard]);

	// Retry path: resets run synchronously inside an event handler (allowed),
	// then the fetch itself never touches state before its first await.
	const retryDashboard = useCallback(() => {
		setError(null);
		setLoadingStats(true);
		setLoadingBalance(true);
		setLoadingCategories(true);
		setLoadingTrends(true);
		setLoadingRecent(true);
		setLoadingBudgets(true);
		loadDashboard();
	}, [loadDashboard]);

	const {
		insights,
		loading: insightsLoading,
		error: insightsError,
		dismissInsight,
		retry: retryInsights,
	} = useAIInsights();
	const anomalies: Insight[] = insights.filter((i) => i.type === "anomaly");

	// Derived, honest copy for the stat cards
	const incomeDelta = stats.incomeChange;
	const expensesDelta = stats.expensesChange;

	return (
		<div className="space-y-4">
			{/* Header with Quick Actions */}
			<PageHeading
				path="/"
				actions={
					<Button asChild className="w-full sm:w-auto">
						<Link to="/transactions?action=new">
							<Plus className="h-3.5 w-3.5" />
							Add Transaction
						</Link>
					</Button>
				}
			/>

			{/* Unified hairline-divided KPI strip */}
			<div className="grid grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-[10px] border border-border bg-card [&>*:nth-child(even)]:border-l lg:[&>*+*]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 [&>*]:border-border">
				{loadingBalance ? (
					<StatCardSkeleton />
				) : (
					<StatCard
						title="Total Balance"
						value={formatCurrency(stats.totalBalance)}
						trendDescription={
							stats.totalBalance >= 0
								? "Net worth positive"
								: "Net worth negative"
						}
						subtitle="Across all accounts"
						changeType={stats.totalBalance >= 0 ? "positive" : "neutral"}
					/>
				)}
				{loadingStats ? (
					<StatCardSkeleton />
				) : (
					<StatCard
						title="Monthly Income"
						value={formatCurrency(stats.monthlyIncome)}
						percentageChange={
							incomeDelta !== null
								? `${incomeDelta >= 0 ? "+" : ""}${formatPercent(incomeDelta, 1, locale)}`
								: undefined
						}
						trendDescription={
							incomeDelta === null
								? stats.monthlyIncome > 0
									? "New this month"
									: "No income yet"
								: incomeDelta >= 0
									? "from last month"
									: "from last month"
						}
						subtitle="Income this period"
						changeType={
							incomeDelta === null
								? "neutral"
								: incomeDelta >= 0
									? "positive"
									: "negative"
						}
					/>
				)}
				{loadingStats ? (
					<StatCardSkeleton />
				) : (
					<StatCard
						title="Monthly Expenses"
						value={formatCurrency(stats.monthlyExpenses)}
						percentageChange={
							expensesDelta !== null
								? `${expensesDelta >= 0 ? "+" : ""}${formatPercent(expensesDelta, 1, locale)}`
								: undefined
						}
						trendDescription={
							expensesDelta === null
								? stats.monthlyExpenses > 0
									? "New this month"
									: "No spending yet"
								: "from last month"
						}
						subtitle={
							expensesDelta === null
								? "This period"
								: expensesDelta <= 0
									? "Spending under control"
									: "Review spending"
						}
						changeType={
							expensesDelta === null
								? "neutral"
								: expensesDelta <= 0
									? "positive"
									: "negative"
						}
					/>
				)}
				{loadingStats ? (
					<StatCardSkeleton />
				) : (
					<StatCard
						title="Monthly Net"
						value={formatCurrency(stats.monthlyNet)}
						subtitle="This month's net flow"
						changeType={stats.monthlyNet >= 0 ? "positive" : "negative"}
						valueSemantic={stats.monthlyNet < 0 ? "negative" : undefined}
					/>
				)}
			</div>

			{error ? (
				/* Fetch failed — say so, never show a silent $0.00 page */
				<ErrorState
					title="Couldn't load your dashboard"
					message={error}
					onRetry={retryDashboard}
				/>
			) : (
				<>
					{/* Budget Limits & Spending Flow Row */}
					<div className="grid gap-4 grid-cols-1 lg:grid-cols-2">
						<BudgetLimitsCard
							budgets={budgets}
							isLoading={loadingBudgets}
						/>
						<BudgetOverview
							spendingByCategory={spendingByCategory}
							previousMonthData={previousMonthSpending}
							isLoading={loadingCategories}
						/>
					</div>

					{/* Monthly Trends Chart */}
					<div className="w-full relative z-10">
						<SpendingChart data={monthlyTrends} isLoading={loadingTrends} />
					</div>

					{/* Recent Transactions */}
					<RecentTransactions
						transactions={recentTransactions}
						anomalies={anomalies}
						isLoading={loadingRecent}
					/>

					{/* AI Coaching Section */}
					<AICoach
						insights={insights}
						isLoading={insightsLoading}
						dismissInsight={dismissInsight}
						error={insightsError}
						onRetry={retryInsights}
						aiConfigured={preferences.kilocodeApiKeyConfigured}
					/>
				</>
			)}
		</div>
	);
}
