import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format, subMonths } from "date-fns";
import {
	ArrowLeft,
	ArrowRight,
	Download,
	FileText,
	Info,
	TrendingDown,
	TrendingUp,
	Wallet,
} from "lucide-react";
import {
	Bar,
	BarChart,
	CartesianGrid,
	Cell,
	ComposedChart,
	LabelList,
	Line,
	ReferenceLine,
	XAxis,
	YAxis,
} from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/system/ErrorState";
import { useAuth } from "@/contexts/AuthContext";
import { usePreferences } from "@/hooks/usePreferences";
import { api } from "@/lib/api-client";
import { downloadTransactionsCsv } from "@/lib/transaction-csv";
import { parseTransactionDate } from "@/lib/date-utils";
import { savingsRatePercent } from "@/lib/date-range";
import { formatCompactCurrency, toNumber } from "@/lib/number";
import { formatUserDate } from "@/lib/format-date";
import { formatExportCurrency } from "@/lib/export-format";
import { currencyLocales } from "@/types/preferences";
import type {
	Account,
	Transaction,
	TransactionsSummaryResponse,
} from "@/types";
import { cn } from "@/lib/utils";
import { PageHeading } from "@/components/layout";

interface CategorySpend {
	category: string;
	amount: number;
	color: string;
	percentage: number;
}

interface MonthlyPoint {
	month: string;
	income: number;
	expenses: number;
	net: number;
}

// Locale-aware short month names so axis labels follow the user's language.
const MONTH_LABELS = Array.from({ length: 12 }, (_, i) =>
	Intl.DateTimeFormat(undefined, { month: "short" }).format(
		new Date(2024, i, 1),
	),
);

const CATEGORY_COLORS = [
	"var(--chart-1)",
	"var(--chart-2)",
	"var(--chart-3)",
	"var(--chart-4)",
	"var(--chart-5)",
];

/** Max transactions fetched for reports — beyond this, results are capped server-side. */
const REPORTS_TX_LIMIT = 1000;

// Hoisted so it isn't recreated per render (keeps Recharts' tooltip layer stable).
// Carries amount + share so the chart fully replaces the old progress-bar list.
interface CategoryTooltipProps {
	active?: boolean;
	payload?: Array<{ payload?: unknown }>;
	formatCurrency: (amount: number) => string;
}

function CategoryTooltip({
	active,
	payload,
	formatCurrency,
}: CategoryTooltipProps) {
	if (!active || !payload?.length) return null;
	const data = payload[0]?.payload as CategorySpend | undefined;
	if (!data) return null;
	return (
		<div className="bg-popover border border-border rounded-lg shadow-[var(--shadow-md)] p-2.5 min-w-[170px] z-50">
			<div className="flex items-center gap-2 mb-1.5 border-b border-border pb-1.5">
				<span
					className="h-2.5 w-2.5 rounded-full shrink-0"
					style={{ backgroundColor: data.color }}
				/>
				<span className="text-xs font-semibold">{data.category}</span>
			</div>
			<div className="flex items-center justify-between gap-4 text-xs">
				<span className="text-muted-foreground">Spent</span>
				<span className="font-bold tabular-nums">
					{formatCurrency(data.amount)}
				</span>
			</div>
			<div className="mt-1 flex items-center justify-between gap-4 text-xs">
				<span className="text-muted-foreground">Share</span>
				<span className="font-semibold tabular-nums">
					{data.percentage.toFixed(1)}%
				</span>
			</div>
		</div>
	);
}

export function Reports() {
	const { user } = useAuth();
	const { formatCurrency, preferences } = usePreferences();
	// Same locale derivation PreferencesContext uses for formatCurrency.
	const locale = currencyLocales[preferences.currency] || "en-US";
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState(false);
	const [transactions, setTransactions] = useState<Transaction[]>([]);
	const [accounts, setAccounts] = useState<Account[]>([]);
	const [truncated, setTruncated] = useState(false);
	const [viewMode, setViewMode] = useState<"month" | "year">("month");
	const [periodDate, setPeriodDate] = useState(() => new Date());
	const [exporting, setExporting] = useState(false);
	const [periodSummary, setPeriodSummary] =
		useState<TransactionsSummaryResponse | null>(null);
	const [trendSummary, setTrendSummary] =
		useState<TransactionsSummaryResponse | null>(null);

	// Shared trailing-12-month window. Keys are LOCAL year-month pairs (`YYYY-MM`)
	// so both the period filter and the SQL monthly summary align regardless of timezone.
	const last12Months = useMemo(() => {
		const now = new Date();
		const months: Array<{ key: string; label: string }> = [];
		for (let i = 11; i >= 0; i--) {
			const monthDate = subMonths(now, i);
			months.push({
				key: format(monthDate, "yyyy-MM"),
				label: `${MONTH_LABELS[monthDate.getMonth()]} ${String(monthDate.getFullYear()).slice(2)}`,
			});
		}
		return months;
	}, []);

	const dateWindow = useMemo(() => {
		const now = new Date();
		const trailingStart = format(
			new Date(now.getFullYear(), now.getMonth() - 11, 1),
			"yyyy-MM-dd",
		);
		const trailingEnd = format(
			new Date(now.getFullYear(), now.getMonth() + 1, 0),
			"yyyy-MM-dd",
		);
		if (viewMode === "month") {
			const since = format(
				new Date(periodDate.getFullYear(), periodDate.getMonth(), 1),
				"yyyy-MM-dd",
			);
			const until = format(
				new Date(periodDate.getFullYear(), periodDate.getMonth() + 1, 0),
				"yyyy-MM-dd",
			);
			return { since, until, trailingStart, trailingEnd };
		}
		return {
			since: trailingStart,
			until: trailingEnd,
			trailingStart,
			trailingEnd,
		};
	}, [viewMode, periodDate]);

	const fetchSeqRef = useRef(0);

	const fetchData = useCallback(async () => {
		const seq = ++fetchSeqRef.current;
		if (!user) {
			setLoading(false);
			return;
		}
		setError(false);
		try {
			const isSameWindow =
				dateWindow.since === dateWindow.trailingStart &&
				dateWindow.until === dateWindow.trailingEnd;
			const [
				transactionsRes,
				accountsRes,
				summaryRes,
				trailingRes,
			] = await Promise.all([
				api.transactions.list({
					since: dateWindow.since,
					until: dateWindow.until,
					limit: REPORTS_TX_LIMIT,
				}),
				api.accounts.list(),
				api.transactions.summary({
					since: dateWindow.since,
					until: dateWindow.until,
				}),
				isSameWindow
					? Promise.resolve(null)
					: api.transactions.summary({
							since: dateWindow.trailingStart,
							until: dateWindow.trailingEnd,
						}),
			]);
			if (seq !== fetchSeqRef.current) return;
			const fetched = Array.isArray(transactionsRes.transactions)
				? transactionsRes.transactions
				: [];
			setTransactions(fetched as Transaction[]);
			setTruncated(
				typeof transactionsRes.truncated === "boolean"
					? transactionsRes.truncated
					: fetched.length >= REPORTS_TX_LIMIT,
			);
			setAccounts(
				(Array.isArray(accountsRes.accounts)
					? accountsRes.accounts
					: []) as Account[],
			);
			setPeriodSummary(summaryRes);
			setTrendSummary(trailingRes ?? summaryRes);
		} catch (err) {
			if (seq !== fetchSeqRef.current) return;
			console.error("Error fetching report data:", err);
			// Failed fetches must not render zeroed summary cards.
			setError(true);
		} finally {
			if (seq === fetchSeqRef.current) {
				setLoading(false);
			}
		}
	}, [user, dateWindow]);

	useEffect(() => {
		fetchData();
	}, [fetchData]);

	const totals = useMemo(() => {
		if (periodSummary) {
			return {
				income: periodSummary.totals.income,
				expenses: periodSummary.totals.expenses,
				net: periodSummary.totals.net,
			};
		}
		return { income: 0, expenses: 0, net: 0 };
	}, [periodSummary]);

	// One shared definition (signed percentage) — see `savingsRatePercent`.
	const savingsRate = Math.round(savingsRatePercent(totals.income, totals.expenses) * 10) / 10;

	const categorySpending = useMemo<CategorySpend[]>(() => {
		const categories = periodSummary?.categories ?? [];
		const total = categories.reduce((s, c) => s + c.amount, 0);
		return [...categories]
			.sort((a, b) => b.amount - a.amount)
			.map((c, index) => ({
				category: c.name,
				amount: c.amount,
				color: c.color || CATEGORY_COLORS[index % CATEGORY_COLORS.length],
				percentage: total > 0 ? (c.amount / total) * 100 : 0,
			}));
	}, [periodSummary]);

	const monthlyTrend = useMemo<MonthlyPoint[]>(() => {
		const byMonth = new Map(
			(trendSummary?.monthly ?? []).map((m) => [m.month, m]),
		);
		return last12Months.map(({ key, label }) => {
			const bucket = byMonth.get(key);
			const income = bucket?.income ?? 0;
			const expenses = bucket?.expenses ?? 0;
			return {
				month: label,
				income: Math.round(income * 100) / 100,
				expenses: Math.round(expenses * 100) / 100,
				net: Math.round((income - expenses) * 100) / 100,
			};
		});
	}, [trendSummary, last12Months]);

	const periodTransactionsSorted = useMemo(
		() =>
			[...transactions].sort(
				(a, b) =>
					parseTransactionDate(b.date).getTime() -
					parseTransactionDate(a.date).getTime(),
			),
		[transactions],
	);

	const periodLabel =
		viewMode === "month"
			? new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(periodDate)
			: `Last 12 months (${new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(new Date())})`;

	const shiftPeriod = (delta: number) => {
		setPeriodDate(
			(prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1),
		);
	};

	// Can't navigate into the future — next arrow disables at the current month.
	const nowDate = new Date();
	const currentMonthStart = new Date(
		nowDate.getFullYear(),
		nowDate.getMonth(),
		1,
	);
	const canGoNext = periodDate.getTime() < currentMonthStart.getTime();

	// All-zero history renders a textual empty state, not flat-zero axes.
	const trendHasData = monthlyTrend.some(
		(p) => p.income > 0 || p.expenses > 0,
	);

	// Top-6 truncation bookkeeping (chart + list + PDF stay consistent).
	const CATEGORY_TOP_N = 6;
	const categoryOverflow = Math.max(0, categorySpending.length - CATEGORY_TOP_N);

	// ------------------------------------------------------------------ PDF
	const exportPdf = async () => {
		setExporting(true);
		try {
			// Load jsPDF lazily so every PWA install doesn't precache ~800 KB of PDF code.
			const [{ jsPDF }, { default: autoTable }] = await Promise.all([
				import("jspdf"),
				import("jspdf-autotable"),
			]);
			// Built-in Helvetica is Latin-1 only and cannot render ₹ (U+20B9).
			const pdfMoney = (amount: number) =>
				formatExportCurrency(amount, formatCurrency).replace(/₹\s*/g, "INR ");

			const doc = new jsPDF() as import("jspdf").jsPDF & {
				lastAutoTable?: { finalY?: number };
			};
			doc.setFontSize(16);
			doc.text("Personal Finance Report", 14, 18);
			doc.setFontSize(10);
			doc.setTextColor(100);
			// jsPDF's built-in font only covers Latin-1, so render the PDF header
			// dates with a Latin-script locale even when the UI uses another script.
			const pdfNow = new Date();
			const pdfPeriodLabel =
				viewMode === "month"
					? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(periodDate)
					: `Last 12 months (${new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" }).format(pdfNow)})`;
			const pdfGeneratedAt = new Intl.DateTimeFormat("en-US", {
				month: "short",
				day: "numeric",
				year: "numeric",
				hour: "2-digit",
				minute: "2-digit",
			}).format(pdfNow);
			doc.text(
				`${pdfPeriodLabel} — generated ${pdfGeneratedAt}`,
				14,
				25,
			);
			doc.setTextColor(0);

			autoTable(doc, {
				startY: 32,
				head: [["Summary", ""]],
				body: [
					["Income", pdfMoney(totals.income)],
					["Expenses", pdfMoney(totals.expenses)],
					["Net savings", pdfMoney(totals.net)],
					["Savings rate", `${savingsRate}%`],
				],
				theme: "striped",
				headStyles: { fillColor: [59, 130, 246] },
			});

			const categoryRows = categorySpending
				.slice(0, CATEGORY_TOP_N)
				.map((c) => [c.category, pdfMoney(c.amount), `${c.percentage.toFixed(1)}%`]);
			if (categoryOverflow > 0) {
				categoryRows.push([`...and ${categoryOverflow} more — see CSV export`, "", ""]);
			}
			autoTable(doc, {
				startY: (doc.lastAutoTable?.finalY ?? 70) + 8,
				head: [["Category", "Spent", "Share"]],
				body:
					categoryRows.length > 0
						? categoryRows
						: [["No expenses in this period", "-", "-"]],
				theme: "striped",
				headStyles: { fillColor: [16, 185, 129] },
			});

			const PDF_TX_LIMIT = 50;
			const txRows = periodTransactionsSorted
				.slice(0, PDF_TX_LIMIT)
				.map((t) => [
					formatUserDate(parseTransactionDate(t.date), preferences),
					t.type,
					t.category?.name || "-",
					t.description || "",
					pdfMoney(toNumber(t.amount)),
				]);
			if (periodTransactionsSorted.length > PDF_TX_LIMIT) {
				txRows.push([
					"",
					"",
					"",
					`Showing first ${PDF_TX_LIMIT} of ${periodTransactionsSorted.length} transactions — export CSV for all rows`,
					"",
				]);
			}
			autoTable(doc, {
				startY: (doc.lastAutoTable?.finalY ?? 70) + 8,
				head: [["Date", "Type", "Category", "Description", "Amount"]],
				body:
					txRows.length > 0
						? txRows
						: [["No transactions in this period", "", "", "", ""]],
				theme: "striped",
				headStyles: { fillColor: [139, 92, 246] },
			});

			const pdfFilename =
				viewMode === "year"
					? `finance-report-last-12-months-${format(pdfNow, "yyyy-MM")}.pdf`
					: `finance-report-${format(periodDate, "yyyy-MM")}.pdf`;
			doc.save(pdfFilename);
			toast.success("PDF report downloaded");
		} catch (error) {
			console.error("PDF export error:", error);
			toast.error("Failed to export PDF");
		} finally {
			setExporting(false);
		}
	};

	if (loading) {
		return (
			<div className="space-y-6 animate-in fade-in duration-200">
				<div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<div className="space-y-2">
						<Skeleton className="h-8 w-36" />
						<Skeleton className="h-4 w-72 max-w-full" />
					</div>
					<div className="flex items-center gap-2">
						<Skeleton className="h-9 flex-1 rounded-md sm:w-28 sm:flex-none" />
						<Skeleton className="h-9 flex-1 rounded-md sm:w-28 sm:flex-none" />
					</div>
				</div>
				<Skeleton className="h-[76px] w-full rounded-xl" />
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
					{[...Array(4)].map((_, i) => (
						<Skeleton key={i} className="h-28 rounded-xl" />
					))}
				</div>
				{/* Chart-shaped placeholders keep layout stable while loading */}
				<Skeleton className="h-[280px] w-full rounded-xl" />
				<div className="grid gap-4 lg:grid-cols-2">
					<Skeleton className="h-[220px] w-full rounded-xl" />
					<div className="space-y-4">
						<Skeleton className="h-40 w-full rounded-xl" />
						<Skeleton className="h-56 w-full rounded-xl" />
					</div>
				</div>
			</div>
		);
	}

	if (error) {
		return (
			<div className="space-y-6">
				<PageHeading path="/reports" />
				<ErrorState
					title="Couldn't load your report"
					message="We couldn't reach your transactions and accounts. Check your connection and try again."
					onRetry={() => {
						api.cache.invalidate("/api/transactions");
						api.cache.invalidate("/api/accounts");
						void fetchData();
					}}
				/>
			</div>
		);
	}

	return (
		<div className="space-y-6">
			{/* Header */}
			<PageHeading
				path="/reports"
				actions={
					<>
						<Button
							variant="outline"
							onClick={() => downloadTransactionsCsv(periodTransactionsSorted)}
							className="flex-1 sm:flex-none"
						>
							<Download className="mr-2 h-4 w-4" />
							<span className="hidden sm:inline">Export CSV</span>
							<span className="sm:hidden">CSV</span>
						</Button>
						<Button
							onClick={exportPdf}
							disabled={exporting}
							className="flex-1 sm:flex-none"
						>
							<FileText className="mr-2 h-4 w-4" />
							{exporting ? "Exporting…" : "Export PDF"}
						</Button>
					</>
				}
			/>

			{/* Truncation notice — only affects CSV/PDF row export beyond 1,000 rows; totals and charts use full SQL aggregates */}
			{truncated && (
				<div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
					<Info className="h-3.5 w-3.5 shrink-0" />
					Totals and charts reflect all transactions in this period; CSV export includes the most recent {REPORTS_TX_LIMIT} rows.
				</div>
			)}

			{/* Period selector */}
			<div className="surface p-3.5">
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex items-center gap-2">
						<Button
							variant={viewMode === "month" ? "default" : "ghost"}
							size="sm"
							aria-pressed={viewMode === "month"}
							onClick={() => setViewMode("month")}
						>
							Month
						</Button>
						<Button
							variant={viewMode === "year" ? "default" : "ghost"}
							size="sm"
							aria-pressed={viewMode === "year"}
							onClick={() => setViewMode("year")}
						>
							Last 12 months
						</Button>
					</div>
					{viewMode === "month" && (
						<div className="flex items-center gap-2">
							<Button
								variant="outline"
								size="icon"
								aria-label="Previous month"
								onClick={() => shiftPeriod(-1)}
							>
								<ArrowLeft className="h-4 w-4" aria-hidden="true" />
							</Button>
							<span className="w-36 text-center text-sm font-semibold">
								{periodLabel}
							</span>
							<Button
								variant="outline"
								size="icon"
								aria-label="Next month"
								disabled={!canGoNext}
								onClick={() => shiftPeriod(1)}
							>
								<ArrowRight className="h-4 w-4" aria-hidden="true" />
							</Button>
						</div>
					)}
					{viewMode === "year" && (
						<span className="text-sm font-semibold">{periodLabel}</span>
					)}
				</div>
			</div>

			{/* Summary cards */}
			<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
				<Card className="border-border/50 bg-card/50">
					<CardContent className="p-5">
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<TrendingUp className="h-4 w-4 text-[var(--income)]" />
							Income
						</div>
						<p className="mt-2 text-2xl font-bold tracking-tight text-[var(--income)] tabular-nums">
							{formatCurrency(totals.income)}
						</p>
					</CardContent>
				</Card>
				<Card className="border-border/50 bg-card/50">
					<CardContent className="p-5">
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<TrendingDown className="h-4 w-4 text-[var(--expense)]" />
							Expenses
						</div>
						<p className="mt-2 text-2xl font-bold tracking-tight text-[var(--expense)] tabular-nums">
							{formatCurrency(totals.expenses)}
						</p>
					</CardContent>
				</Card>
				<Card className="border-border/50 bg-card/50">
					<CardContent className="p-5">
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<Wallet className="h-4 w-4" />
							Net Savings
						</div>
						{/* Explicit sign so a near-zero net never reads ambiguous */}
						<p
							className={cn(
								"mt-2 text-2xl font-bold tracking-tight tabular-nums",
								totals.net >= 0
									? "text-[var(--income)]"
									: "text-[var(--expense)]",
							)}
						>
							{totals.net >= 0 ? "+" : "−"}
							{formatCurrency(Math.abs(totals.net))}
						</p>
					</CardContent>
				</Card>
				<Card className="border-border/50 bg-card/50">
					<CardContent className="p-5">
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<Wallet className="h-4 w-4" />
							Savings Rate
						</div>
						<p
							className={cn(
								"mt-2 text-2xl font-bold tracking-tight tabular-nums",
								savingsRate >= 20
									? "text-[var(--income)]"
									: savingsRate >= 0
										? "text-[var(--warning)]"
										: "text-[var(--expense)]",
							)}
						>
							{savingsRate}%
						</p>
					</CardContent>
				</Card>
			</div>

			{/* Monthly trend — grouped Income/Expense bars + Net Savings line */}
			<Card className="border-border/50 bg-card/50">
				<CardHeader>
					<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
						<div>
							<CardTitle>Cash Flow &amp; Net Savings — last 12 months</CardTitle>
							<CardDescription>
								Monthly income, expenses, and net cash flow trajectory
							</CardDescription>
						</div>
						<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
							<span className="flex items-center gap-1.5">
								<span className="h-2.5 w-2.5 rounded-xs bg-[var(--income)]" aria-hidden="true" />
								Income
							</span>
							<span className="flex items-center gap-1.5">
								<span className="h-2.5 w-2.5 rounded-xs bg-[var(--expense)]" aria-hidden="true" />
								Expenses
							</span>
							<span className="flex items-center gap-1.5">
								<span className="h-0.5 w-3.5 rounded-full bg-primary" aria-hidden="true" />
								Net Savings
							</span>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					{trendHasData ? (
						<ChartContainer
							config={{
								income: { label: "Income", color: "var(--income)" },
								expenses: { label: "Expenses", color: "var(--expense)" },
								net: { label: "Net Savings", color: "var(--primary)" },
							}}
							className="h-[280px] w-full"
						>
							<ComposedChart data={monthlyTrend} barGap={2}>
								<CartesianGrid vertical={false} strokeDasharray="3 3" />
								<ReferenceLine y={0} stroke="var(--border)" strokeDasharray="3 3" />
								<XAxis
									dataKey="month"
									tickLine={false}
									axisLine={false}
									fontSize={11}
								/>
								<YAxis
									tickLine={false}
									axisLine={false}
									fontSize={11}
									width={70}
									tickFormatter={(val) =>
										formatCompactCurrency(
										Number(val),
										preferences.currency,
										locale,
										1,
										preferences.hideBalances,
									)
									}
								/>
							<ChartTooltip
								cursor={{ fill: "var(--muted)", opacity: 0.2 }}
								content={
									<ChartTooltipContent
										indicator="dot"
										formatter={(value, name) => {
											const num = Number(value);
											return (
												<div className="flex items-center justify-between gap-6 text-xs">
													<span className="text-muted-foreground">{name}</span>
													<span
														className={cn(
															"font-bold tabular-nums",
															name === "Income"
																? "text-[var(--income)]"
																: name === "Expenses"
																	? "text-[var(--expense)]"
																	: num >= 0
																		? "text-[var(--income)]"
																		: "text-[var(--expense)]",
														)}
													>
														{name === "Net Savings" && num < 0 ? "−" : name === "Net Savings" && num > 0 ? "+" : ""}
														{formatCurrency(Math.abs(num))}
													</span>
												</div>
											);
										}}
									/>
								}
							/>
							<Bar
								name="Income"
								dataKey="income"
								fill="var(--income)"
								fillOpacity={0.85}
								radius={[4, 4, 0, 0]}
								maxBarSize={18}
							/>
							<Bar
								name="Expenses"
								dataKey="expenses"
								fill="var(--expense)"
								fillOpacity={0.85}
								radius={[4, 4, 0, 0]}
								maxBarSize={18}
							/>
							<Line
								type="monotone"
								name="Net Savings"
								dataKey="net"
								stroke="var(--primary)"
								strokeWidth={2}
								dot={{ r: 3, fill: "var(--primary)", strokeWidth: 0 }}
								activeDot={{ r: 5, fill: "var(--primary)", stroke: "var(--background)", strokeWidth: 2 }}
							/>
							</ComposedChart>
						</ChartContainer>
					) : (
						<p className="flex h-[280px] items-center justify-center text-sm text-muted-foreground">
							No income or expense activity in the last 12 months.
						</p>
					)}
				</CardContent>
			</Card>

			<div className="grid gap-4 lg:grid-cols-2">
				{/* Category breakdown */}
				<Card className="border-border/50 bg-card/50">
					<CardHeader>
						<CardTitle>Spending by Category</CardTitle>
						<CardDescription>{periodLabel}</CardDescription>
					</CardHeader>
					<CardContent>
						{categorySpending.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								No expenses recorded in this period.
							</p>
						) : (
							<>
								<ChartContainer config={{}} className="h-[220px] w-full">
									<BarChart
										data={categorySpending.slice(0, CATEGORY_TOP_N)}
										layout="vertical"
										// Right margin reserves room for the compact value labels.
										margin={{ left: 8, right: 56 }}
									>
										<CartesianGrid horizontal={false} strokeDasharray="3 3" />
										<XAxis
											type="number"
											tickLine={false}
											axisLine={false}
											fontSize={11}
											hide
										/>
										<YAxis
											type="category"
											dataKey="category"
											tickLine={false}
											axisLine={false}
											fontSize={11}
											width={100}
											tickFormatter={(v: string) =>
												v.length > 13 ? `${v.slice(0, 12)}…` : v
											}
										/>
										<ChartTooltip
											content={<CategoryTooltip formatCurrency={formatCurrency} />}
										/>
										<Bar dataKey="amount" radius={[0, 6, 6, 0]}>
											{/* Compact end-of-bar values keep amounts glanceable */}
											{/* without a duplicate legend list below the chart. */}
											<LabelList
												dataKey="amount"
												position="right"
												fontSize={10}
												fill="var(--muted-foreground)"
												formatter={(value: number) =>
													formatCompactCurrency(
														value,
														preferences.currency,
														locale,
														1,
														preferences.hideBalances,
													)
												}
											/>
											{categorySpending
												.slice(0, CATEGORY_TOP_N)
												.map((entry, index) => (
													<Cell
														key={entry.category}
														// Same color as the mini bars below; the fixed
														// palette is only a fallback for uncategorized rows.
														fill={
															entry.color ||
															CATEGORY_COLORS[index % CATEGORY_COLORS.length]
														}
													/>
												))}
										</Bar>
									</BarChart>
								</ChartContainer>
								{categoryOverflow > 0 && (
									<p className="mt-3 text-xs text-muted-foreground">
										* Showing top {CATEGORY_TOP_N} of {categorySpending.length}{" "}
										categories.
									</p>
								)}
							</>
						)}
					</CardContent>
				</Card>

				{/* Accounts + top transactions */}
				<div className="space-y-4">
					<Card className="border-border/50 bg-card/50">
						<CardHeader>
							<CardTitle>Account Balances</CardTitle>
							<CardDescription>Current snapshot</CardDescription>
						</CardHeader>
						<CardContent className="space-y-2.5">
							{accounts.length === 0 ? (
								<p className="text-sm text-muted-foreground">
									No accounts yet.
								</p>
							) : (
								accounts.map((account) => (
									<div
										key={account.id}
										className="flex items-center justify-between gap-3 text-sm"
									>
										<span className="min-w-0 truncate font-medium">
										{account.name}
										{/* Archived accounts are excluded from the Dashboard
										    "Total Balance" and the Accounts page. Listing them
										    here unlabelled left two different totals with no
										    way to reconcile them. */}
										{account.is_active === false && (
											<span className="ml-2 text-xs text-muted-foreground">
												(archived)
											</span>
										)}
									</span>
										<span className="shrink-0 font-mono tabular-nums">
											{formatCurrency(toNumber(account.balance))}
										</span>
									</div>
								))
							)}
						</CardContent>
					</Card>

					<Card className="border-border/50 bg-card/50">
						<CardHeader>
							<CardTitle>Transactions</CardTitle>
							<CardDescription>{periodLabel}</CardDescription>
						</CardHeader>
						<CardContent className="space-y-2.5">
							{periodTransactionsSorted.length === 0 ? (
								<p className="text-sm text-muted-foreground">
									No transactions in this period.
								</p>
							) : (
								periodTransactionsSorted.slice(0, 8).map((t) => (
									<div
										key={t.id}
										className="flex items-center justify-between text-sm"
									>
										<div className="min-w-0">
											<p className="truncate font-medium">
												{t.description || t.category?.name || "Transaction"}
											</p>
											<p className="text-xs text-muted-foreground">
												{formatUserDate(parseTransactionDate(t.date), preferences)} ·{" "}
											{t.category?.name || t.type}
											</p>
										</div>
										<span
											className={cn(
												"ml-3 shrink-0 font-mono text-xs font-semibold tabular-nums",
												t.type === "income"
													? "text-[var(--income)]"
													: t.type === "expense"
														? "text-[var(--expense)]"
														: "text-muted-foreground",
											)}
										>
											{t.type === "income"
												? "+"
												: t.type === "expense"
													? "−"
													: "⇄"}
											{formatCurrency(toNumber(t.amount))}
										</span>
									</div>
								))
							)}
						</CardContent>
					</Card>
				</div>
			</div>
		</div>
	);
}
