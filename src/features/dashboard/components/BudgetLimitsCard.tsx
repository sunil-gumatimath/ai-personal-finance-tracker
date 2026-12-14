import { Link } from "react-router-dom";
import { ArrowRight, PiggyBank, Plus } from "lucide-react";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { usePreferences } from "@/hooks/usePreferences";
import {
	budgetProgressPercent,
	budgetStatus,
	toMonthlyEquivalent,
} from "@/lib/budget-periods";
import { toNumber } from "@/lib/number";
import { cn } from "@/lib/utils";
import type { Budget } from "@/types";

interface BudgetLimitsCardProps {
	budgets: Budget[];
	isLoading?: boolean;
}

const MAX_ROWS = 5;

function getBarColor(status: ReturnType<typeof budgetStatus>): string {
	switch (status) {
		case "over":
			return "var(--expense)";
		case "warning":
			return "var(--color-amber-500)";
		default:
			return "var(--income)";
	}
}

/**
 * Dashboard budget-tracking card: shows real category budget limits vs. spend,
 * ordered by highest utilization so over-budget or approaching categories
 * surface first.
 */
export function BudgetLimitsCard({
	budgets,
	isLoading = false,
}: BudgetLimitsCardProps) {
	const { formatCurrency } = usePreferences();

	if (isLoading) {
		return (
			<Card
				className="h-full flex flex-col gap-0 py-0 overflow-hidden"
				aria-busy="true"
			>
				<CardHeader className="px-4 py-3 border-b border-border/70">
					<div className="flex items-center justify-between">
						<Skeleton className="h-4 w-28" />
						<Skeleton className="h-3.5 w-20" />
					</div>
				</CardHeader>
				<CardContent className="flex-1 space-y-3.5 p-4">
					{[0, 1, 2, 3].map((i) => (
						<div key={i} className="space-y-2">
							<div className="flex justify-between">
								<Skeleton className="h-3.5 w-28" />
								<Skeleton className="h-3.5 w-20" />
							</div>
							<Skeleton className="h-1.5 w-full rounded-full" />
						</div>
					))}
				</CardContent>
			</Card>
		);
	}

	if (budgets.length === 0) {
		return (
			<Card className="h-full flex flex-col gap-0 py-0 overflow-hidden">
				<CardHeader className="px-4 py-3 border-b border-border/70">
					<CardTitle className="text-[13.5px] font-semibold">
						Budget Limits
					</CardTitle>
				</CardHeader>
				<CardContent className="flex-1 flex flex-col items-center justify-center py-10 px-4 text-center">
					<div className="p-3 rounded-lg bg-muted mb-3">
						<PiggyBank className="h-5 w-5 text-muted-foreground" />
					</div>
					<p className="text-sm font-semibold mb-1">No budgets set yet</p>
					<p className="text-xs text-muted-foreground mb-4 max-w-[220px]">
						Set monthly or weekly limits to track your spending discipline here.
					</p>
					<Button asChild size="sm" variant="outline">
						<Link to="/budgets">
							<Plus className="h-3.5 w-3.5" />
							Create Budget
						</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}

	const ranked = [...budgets]
		.map((b) => {
			const spent = toNumber(b.spent);
			const limit = toNumber(b.amount);
			const pct = budgetProgressPercent(spent, limit);
			return { budget: b, spent, limit, pct, status: budgetStatus(pct) };
		})
		.sort((a, b) => b.pct - a.pct);

	const visible = ranked.slice(0, MAX_ROWS);
	const onTrackCount = ranked.filter((r) => r.status !== "over").length;

	const totalMonthlyBudget = budgets.reduce(
		(sum, b) => sum + toMonthlyEquivalent(toNumber(b.amount), b.period),
		0,
	);
	const totalMonthlySpent = budgets.reduce(
		(sum, b) => sum + toMonthlyEquivalent(toNumber(b.spent), b.period),
		0,
	);

	return (
		<Card className="h-full flex flex-col gap-0 py-0 overflow-hidden">
			<CardHeader className="px-4 py-3 border-b border-border/70">
				<div className="flex items-center justify-between gap-2">
					<CardTitle className="text-[13.5px] font-semibold truncate">
						Budget Limits
					</CardTitle>
					<span className="text-xs text-muted-foreground tabular-nums shrink-0">
						{onTrackCount}/{budgets.length} on track
					</span>
				</div>
			</CardHeader>

			<CardContent className="flex-1 p-4 space-y-3.5">
				{visible.map(({ budget, spent, limit, pct, status }) => {
					const barPct = Math.min(Math.max(pct, 0), 100);
					const barColor = getBarColor(status);
					return (
						<div key={budget.id} className="space-y-1.5">
							<div className="flex items-center justify-between gap-2 text-xs">
								<div className="flex items-center gap-2 min-w-0">
									{budget.category?.color && (
										<span
											className="h-2 w-2 rounded-full shrink-0"
											style={{ backgroundColor: budget.category.color }}
											aria-hidden="true"
										/>
									)}
									<span className="font-semibold truncate text-foreground">
										{budget.category?.name || "Uncategorized"}
									</span>
									{status === "over" && (
										<Badge
											variant="destructive"
											className="h-4 px-1.5 text-[9px] font-bold uppercase shrink-0"
										>
											Over
										</Badge>
									)}
									{status === "warning" && (
										<Badge
											variant="outline"
											className="h-4 px-1.5 text-[9px] font-bold uppercase shrink-0 border-[var(--warning)]/40 bg-[var(--warning)]/10 text-[var(--warning)]"
										>
											Near limit
										</Badge>
									)}
								</div>
								<span className="text-muted-foreground tabular-nums shrink-0">
									<span
										className={cn(
											"font-semibold",
											status === "over"
												? "text-[var(--expense)]"
												: "text-foreground",
										)}
									>
										{formatCurrency(spent)}
									</span>{" "}
									/ {formatCurrency(limit)}
								</span>
							</div>
							<div className="flex items-center gap-2">
								<Progress
									value={barPct}
									className="h-1.5 flex-1"
									style={
										{ "--progress-color": barColor } as React.CSSProperties
									}
								/>
								<span
									className="w-10 text-right text-[10px] font-bold tabular-nums shrink-0"
									style={{ color: barColor }}
								>
									{Math.round(pct)}%
								</span>
							</div>
						</div>
					);
				})}
				{budgets.length > MAX_ROWS && (
					<p className="text-[11px] text-muted-foreground pt-1">
						Showing top {MAX_ROWS} by utilization ({budgets.length - MAX_ROWS}{" "}
						more in Budgets).
					</p>
				)}
			</CardContent>

			<div className="border-t border-border/70 px-4 py-2.5">
				<div className="flex items-center justify-between gap-2">
					<p className="text-xs text-muted-foreground tabular-nums truncate">
						<span className="font-medium text-foreground">
							{formatCurrency(totalMonthlySpent)}
						</span>{" "}
						/ {formatCurrency(totalMonthlyBudget)} monthly
					</p>
					<Link
						to="/budgets"
						className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
					>
						Manage
						<ArrowRight className="h-3 w-3" />
					</Link>
				</div>
			</div>
		</Card>
	);
}
