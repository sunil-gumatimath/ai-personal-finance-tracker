import { cn } from "@/lib/utils";
import type { AccountTotals } from "../account-totals";

/**
 * Net worth / assets / liabilities strip.
 *
 * Totals are computed from the *unfiltered* account list (`summarizeAccounts`),
 * while `activeCount` comes from the filtered one.
 */
export function AccountSummaryCards({
	totals,
	activeCount,
	formatCurrency,
}: {
	totals: AccountTotals;
	/** Active accounts in the currently filtered view. */
	activeCount: number;
	formatCurrency: (amount: number) => string;
}) {
	const isSurplus = totals.totalBalance >= 0;

	return (
		<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 overflow-hidden rounded-[10px] border border-border bg-card sm:[&>*:nth-child(2)]:border-l lg:[&>*+*]:border-l [&>*:nth-child(n+2)]:border-t sm:[&>*:nth-child(2)]:border-t-0 lg:[&>*:nth-child(n+2)]:border-t-0 [&>*]:border-border">
			<div className="sm:col-span-2 flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
				<div className="flex items-center justify-between gap-2">
					<span className="text-[12.5px] text-muted-foreground">Total Net Worth</span>
					<span className="text-xs text-muted-foreground tabular-nums">
						{activeCount} active
					</span>
				</div>
				<span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-foreground tabular-nums">
					{formatCurrency(totals.totalBalance)}
				</span>
				<span
					className={cn(
						"text-xs",
						isSurplus ? "text-[var(--income)]" : "text-[var(--expense)]",
					)}
				>
					{isSurplus ? "Net surplus across active accounts" : "Net deficit across active accounts"}
				</span>
			</div>

			<div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
				<span className="text-[12.5px] text-muted-foreground">Total Assets</span>
				<span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-[var(--income)] tabular-nums">
					{formatCurrency(totals.totalAssets)}
				</span>
				<span className="text-xs text-muted-foreground">Positive balances</span>
			</div>

			<div className="flex flex-col gap-1.5 px-4 py-3.5 transition-colors hover:bg-muted/35 min-w-0">
				<span className="text-[12.5px] text-muted-foreground">Liabilities</span>
				<span className="block truncate text-[22px] font-semibold tracking-[-0.02em] leading-[1.15] text-[var(--expense)] tabular-nums">
					{formatCurrency(totals.totalLiabilities)}
				</span>
				<span className="text-xs text-muted-foreground">Owed balances</span>
			</div>
		</div>
	);
}