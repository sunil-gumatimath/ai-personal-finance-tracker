import { Link } from "react-router-dom";
import { ArrowRight, PiggyBank, Plus } from "lucide-react";
import {
	Card,
	CardContent,
	CardDescription,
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
				className="h-full flex flex-col overflow-hidden border border-border bg-card"
				aria-busy="true"
			>
				<CardHeader className="pb-3 border-b border-border/10 bg-muted/5">
					<div className="flex items-center gap-2.5">
						<Skeleton className="h-9 w-9 rounded-xl" />
						<div className="space-y-1.5">
							<Skeleton className="h-3.5 w-28" />
							<Skeleton className="h-2.5 w-40" />
						</div>
					</div>
				</CardHeader>
				<CardContent className="flex-1 space-y-4 pt-4 pb-4">
					{[0, 1, 2, 3].map((i) => (
						<div key={i} className="space-y-2">
							<div className="flex justify-between">
								<Skeleton className="h-3.5 w-28" />
								<Skeleton className="h-3.5 w-20" />
							</div>
							<Skeleton className="h-2 w-full rounded-full" />
						</div>
					))}
				</CardContent>
			</Card>
		);
	}

	if (budgets.length === 0) {
		return (
			<Card className="h-full flex flex-col overflow-hidden border border-border bg-card">
				<CardHeader className="pb-3 border-b border-border/10 bg-muted/5">
					<div className="flex items-center gap-2.5">
						<div className="p-2 rounded-xl bg-primary/10 border border-primary/20 text-primary">
							<PiggyBank className="h-4.5 w-4.5" />
						</div>
						<div>
							<CardTitle className="text-sm font-bold tracking-tight">
								Budget Limits
							</CardTitle>
							<CardDescription className="text-xs">
								Category limits &amp; pacing
							</CardDescription>
						</div>
					</div>
				</CardHeader>
				<CardContent className="flex-1 flex flex-col items-center justify-center py-12 text-center">
					<div className="relative mb-6">
						<div className="absolute inset-0 bg-primary/10 rounded-full blur-xl" />
						<div className="relative bg-muted/50 rounded-full p-6">
							<PiggyBank className="h-12 w-12 text-muted-foreground/60" />
						</div>
					</div>
					<p className="text-sm font-medium mb-1">No budgets set yet</p>
					<p className="text-xs text-muted-foreground mb-4 max-w-[220px]">
						Set monthly or weekly limits to track your spending discipline here.
					</p>
					<Button
						asChild
						size="sm"
						variant="outline"
						className="gap-2 active:scale-[0.98]"
					>
						<Link to="/budgets">
							<Plus className="h-4 w-4" />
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
		<Card className="h-full flex flex-col overflow-hidden border border-border bg-card shadow-sm">
			<CardHeader className="pb-3 border-b border-border/10 bg-muted/5">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-2.5 min-w-0">
						<div className="p-2 rounded-xl bg-primary/10 border border-primary/20 text-primary shrink-0">
							<PiggyBank className="h-4.5 w-4.5" />
						</div>
						<div className="min-w-0">
							<CardTitle className="text-sm font-bold tracking-tight truncate">
								Budget Limits
							</CardTitle>
							<CardDescription className="text-[11px] text-muted-foreground truncate">
								{onTrackCount} of {budgets.length}{" "}
								{budgets.length === 1 ? "budget" : "budgets"} on track
							</CardDescription>
						</div>
					</div>
					<div className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-muted border border-border/40 text-muted-foreground uppercase tracking-wider shrink-0">
						{budgets.length} {budgets.length === 1 ? "Budget" : "Budgets"}
					</div>
				</div>
			</CardHeader>

			<CardContent className="flex-1 pt-4 pb-4 space-y-3.5">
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

			<div className="border-t border-border/10 px-5 py-3 bg-muted/5">
				<div className="flex items-center justify-between gap-2">
					<div className="min-w-0">
						<p className="text-xs font-bold text-foreground tabular-nums truncate">
							{formatCurrency(totalMonthlySpent)} /{" "}
							{formatCurrency(totalMonthlyBudget)}
						</p>
						<p className="text-[9px] text-muted-foreground uppercase font-extrabold tracking-wider">
							Monthly Normalized Total
						</p>
					</div>
					<Button
						asChild
						variant="ghost"
						size="sm"
						className="group gap-1 text-xs hover:text-primary font-semibold rounded-lg transition-colors duration-150 active:scale-[0.98] shrink-0"
					>
						<Link to="/budgets" className="flex items-center gap-1">
							Manage
							<ArrowRight className="h-3 w-3 transition-transform duration-150 group-hover:translate-x-0.5" />
						</Link>
					</Button>
				</div>
			</div>
		</Card>
	);
}
