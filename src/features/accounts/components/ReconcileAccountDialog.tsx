import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Loader2, Scale } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api-client";
import { ApiError } from "@/lib/errors";
import { toNumber } from "@/lib/number";
import type { Account } from "@/types";

export function ReconcileAccountDialog({
	account,
	onOpenChange,
	formatCurrency,
	onReconciled,
}: {
	account: Account | null;
	onOpenChange: (open: boolean) => void;
	formatCurrency: (amount: number) => string;
	onReconciled: () => void | Promise<unknown>;
}) {
	const [targetBalance, setTargetBalance] = useState("");
	const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
	const [description, setDescription] = useState("Balance reconciliation");
	const [error, setError] = useState<string | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if (account) {
			setTargetBalance(String(toNumber(account.balance)));
			setDate(format(new Date(), "yyyy-MM-dd"));
			setDescription("Balance reconciliation");
			setError(null);
		}
	}, [account]);

	const currentBalance = account ? toNumber(account.balance) : 0;
	const parsedTarget = Number.parseFloat(targetBalance);
	const isValidTarget = targetBalance.trim() !== "" && Number.isFinite(parsedTarget);
	const difference = isValidTarget
		? Math.round((parsedTarget - currentBalance) * 100) / 100
		: 0;

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!account || isSaving) return;
		if (!isValidTarget) {
			setError("Enter a valid numeric balance");
			return;
		}
		setError(null);
		setIsSaving(true);
		try {
			const res = await api.accounts.reconcile(account.id, {
				targetBalance: parsedTarget,
				date,
				description: description.trim() || "Balance reconciliation",
			});
			if (Math.abs(res.difference) < 0.005) {
				toast.info("Account is already at that balance");
			} else {
				toast.success(
					`Reconciled ${account.name} (${res.difference > 0 ? "+" : "−"}${formatCurrency(Math.abs(res.difference))})`,
				);
			}
			onOpenChange(false);
			await onReconciled();
		} catch (err) {
			setError(
				err instanceof ApiError && err.message
					? err.message
					: "Failed to reconcile balance",
			);
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<Dialog
			open={account !== null}
			onOpenChange={(open) => {
				if (!isSaving) onOpenChange(open);
			}}
		>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<Scale className="h-5 w-5 text-primary" />
						Reconcile Balance
					</DialogTitle>
					<DialogDescription>
						Match <strong>{account?.name}</strong> to your real bank statement by
						recording an automatic adjustment transaction.
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 flex items-center justify-between text-sm">
						<span className="text-muted-foreground">Current tracked balance</span>
						<span className="font-semibold tabular-nums">
							{formatCurrency(currentBalance)}
						</span>
					</div>

					<div className="space-y-2">
						<Label htmlFor="reconcile-target">Statement Balance</Label>
						<Input
							id="reconcile-target"
							type="number"
							step="0.01"
							inputMode="decimal"
							value={targetBalance}
							onChange={(e) => setTargetBalance(e.target.value)}
							required
							autoFocus
						/>
					</div>

					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-2">
							<Label htmlFor="reconcile-date">Date</Label>
							<Input
								id="reconcile-date"
								type="date"
								value={date}
								onChange={(e) => setDate(e.target.value)}
								required
							/>
						</div>
						<div className="space-y-2">
							<Label htmlFor="reconcile-note">Note</Label>
							<Input
								id="reconcile-note"
								value={description}
								onChange={(e) => setDescription(e.target.value)}
								maxLength={500}
							/>
						</div>
					</div>

					{isValidTarget && (
						<div className="rounded-lg border border-border/70 px-3.5 py-2 text-xs text-muted-foreground">
							{Math.abs(difference) < 0.005 ? (
								"No adjustment needed — tracked balance already matches."
							) : (
								<>
									Creates a{" "}
									<strong
										className={
											difference > 0
												? "text-[var(--income)]"
												: "text-[var(--expense)]"
										}
									>
										{difference > 0 ? "+" : "−"}
										{formatCurrency(Math.abs(difference))}
									</strong>{" "}
									{difference > 0 ? "income" : "expense"} adjustment transaction.
								</>
							)}
						</div>
					)}

					{error && (
						<p className="text-sm text-destructive" role="alert">
							{error}
						</p>
					)}

					<DialogFooter className="gap-2 sm:gap-2">
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
							disabled={isSaving}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={isSaving}>
							{isSaving ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
									Reconciling…
								</>
							) : (
								"Reconcile Balance"
							)}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
