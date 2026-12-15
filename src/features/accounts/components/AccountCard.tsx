import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { toNumber } from "@/lib/number";
import type { Account } from "@/types";
import { AccountTypeIcon } from "./AccountTypeIcon";
import { AccountCardActions } from "../AccountCardActions";

/**
 * Active account card.
 *
 * Migrated onto the shared `.surface` / `.surface-hover` primitives (see
 * `index.css`), which is what every other panel in the app uses. Previously
 * this card hand-rolled `bg-card/30 backdrop-blur-xl` plus its own
 * `transition-[transform,border-color,box-shadow] duration-200 ease-out`, so it
 * hovered differently from Budgets/Categories/Debts/Goals and sat a half-step
 * off the house radius.
 *
 * The transition lists `transform` explicitly alongside the two properties
 * `.surface-hover` animates: a bare Tailwind `transition-transform` utility
 * would win the cascade and silently drop the surface's border/bg transition.
 */
export function AccountCard({
	account,
	formatCurrency,
	onEdit,
	onDelete,
	onReconcile,
}: {
	account: Account;
	formatCurrency: (amount: number) => string;
	onEdit: (account: Account) => void;
	onDelete: (account: Account) => void;
	onReconcile?: (account: Account) => void;
}) {
	const color = account.color;

	return (
		<Card className="surface surface-hover flex flex-col gap-0 py-0">
			<CardHeader className="px-4 pt-4 pb-2">
				<div className="flex items-center justify-between">
					<div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted border border-border">
						<AccountTypeIcon
							type={account.type}
							className="h-4 w-4"
							style={{ color }}
						/>
					</div>
					<AccountCardActions
						account={account}
						onEdit={onEdit}
						onDelete={onDelete}
						onReconcile={onReconcile}
					/>
				</div>
			</CardHeader>

			<CardContent className="flex-1 space-y-4 px-4 pb-4">
				<div>
					<p className="text-xs text-muted-foreground mb-1">
						Current Balance
					</p>
					<h3
						className={cn(
							"text-[22px] font-semibold tabular-nums tracking-[-0.02em] leading-[1.15]",
							toNumber(account.balance) >= 0
								? "text-foreground"
								: "text-[var(--expense)]",
						)}
					>
						{formatCurrency(toNumber(account.balance))}
					</h3>
				</div>

				<div className="flex items-center justify-between pt-3 border-t border-border/70">
					<div className="min-w-0">
						<CardTitle className="text-[13.5px] font-semibold truncate text-foreground">
							{account.name}
						</CardTitle>
						<Badge
							variant="secondary"
							className="mt-1 text-[10px] font-medium capitalize py-0 px-1.5 h-4 border-0"
						>
							{account.type.replace("_", " ")}
						</Badge>
					</div>
					<div
						className="h-2.5 w-2.5 rounded-full shrink-0"
						style={{ backgroundColor: color }}
						aria-hidden="true"
					/>
				</div>
			</CardContent>
		</Card>
	);
}

/** Archived (`is_active === false`) account card. */
export function ArchivedAccountCard({
	account,
	formatCurrency,
	onEdit,
	onDelete,
}: {
	account: Account;
	formatCurrency: (amount: number) => string;
	onEdit: (account: Account) => void;
	onDelete: (account: Account) => void;
}) {
	return (
		<Card
			className="surface group overflow-hidden gap-0 py-0 border-dashed"
			style={{ opacity: 0.75 }}
		>
			<CardHeader className="px-4 pt-4 pb-2">
				<div className="flex items-center justify-between">
					<div className="flex h-8 w-8 items-center justify-center rounded-md bg-muted border border-border">
						<AccountTypeIcon
							type={account.type}
							className="h-4 w-4 text-muted-foreground"
						/>
					</div>
					<AccountCardActions
						account={account}
						onEdit={onEdit}
						onDelete={onDelete}
						muted
					/>
				</div>
			</CardHeader>
			<CardContent className="space-y-3 px-4 pb-4">
				<div>
					<p className="text-xs text-muted-foreground mb-1">
						Archived Balance
					</p>
					<h3
						className={cn(
							"text-lg font-semibold tracking-tight tabular-nums",
							toNumber(account.balance) >= 0
								? "text-foreground"
								: "text-[var(--expense)]",
						)}
					>
						{formatCurrency(toNumber(account.balance))}
					</h3>
				</div>
				<div className="pt-3 border-t border-border/70 min-w-0">
					<CardTitle className="truncate text-[13.5px] font-semibold text-foreground">
						{account.name}
					</CardTitle>
					<Badge
						variant="secondary"
						className="mt-1 text-[10px] font-medium capitalize py-0 px-1.5 h-4 border-0"
					>
						{account.type.replace("_", " ")}
					</Badge>
				</div>
			</CardContent>
		</Card>
	);
}