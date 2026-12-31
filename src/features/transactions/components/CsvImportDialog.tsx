import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api-client";
import {
	detectCsvColumns,
	mapCsvRowsForImport,
	parseCsvText,
	type CsvColumnMapping,
	type CsvDateOrder,
	type ParsedCsvData,
} from "@/lib/csv-import";
import { usePreferences } from "@/hooks/usePreferences";
import { ApiError } from "@/lib/errors";
import type { Account, Category } from "@/types";

const NONE_OPTION = "__none__";
const IMPORT_BATCH_SIZE = 500;

export function CsvImportDialog({
	open,
	onOpenChange,
	accounts,
	categories,
	formatCurrency,
	onImported,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	accounts: Account[];
	categories: Category[];
	formatCurrency: (amount: number) => string;
	onImported: () => void | Promise<unknown>;
}) {
	const { preferences } = usePreferences();
	const defaultDateOrder: CsvDateOrder = preferences.dateFormat
		.toLowerCase()
		.startsWith("d")
		? "dmy"
		: "mdy";
	const [fileName, setFileName] = useState<string>("");
	const [parsed, setParsed] = useState<ParsedCsvData>({ headers: [], rows: [] });
	const [mapping, setMapping] = useState<CsvColumnMapping>({
		dateCol: 0,
		descriptionCol: 1,
		amountCol: 2,
		creditCol: null,
		typeCol: null,
		categoryCol: null,
	});
	const [accountId, setAccountId] = useState<string>("");
	const [dateOrder, setDateOrder] = useState<CsvDateOrder>(defaultDateOrder);
	const [positiveMode, setPositiveMode] = useState<"signed" | "all-expense">(
		"signed",
	);
	const [skipDuplicates, setSkipDuplicates] = useState(true);
	const [isImporting, setIsImporting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (open) {
			setAccountId((prev) => prev || accounts[0]?.id || "");
			setDateOrder(defaultDateOrder);
			setError(null);
		} else {
			setFileName("");
			setParsed({ headers: [], rows: [] });
			setError(null);
		}
	}, [open, accounts, defaultDateOrder]);

	const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const input = e.target;
		const file = input.files?.[0];
		if (!file) return;
		setError(null);
		try {
			const text = await file.text();
			const data = parseCsvText(text);
			if (data.headers.length === 0 || data.rows.length === 0) {
				setError("The selected CSV file has no data rows.");
				setParsed({ headers: [], rows: [] });
				return;
			}
			setFileName(file.name);
			setParsed(data);
			setMapping(detectCsvColumns(data.headers));
		} catch {
			setError("Could not read the selected file.");
		} finally {
			input.value = "";
		}
	};

	const mapped = useMemo(() => {
		if (parsed.rows.length === 0) {
			return { valid: [], invalidCount: 0, errors: [] };
		}
		return mapCsvRowsForImport({
			rows: parsed.rows,
			mapping,
			categories,
			positiveMode,
			dateOrder,
		});
	}, [parsed.rows, mapping, categories, positiveMode, dateOrder]);

	const handleImport = async () => {
		if (isImporting) return;
		if (!accountId) {
			setError("Select a target account.");
			return;
		}
		if (mapped.valid.length === 0) {
			setError("No valid rows to import. Check your column mapping.");
			return;
		}
		setError(null);
		setIsImporting(true);
		let totalImported = 0;
		let totalSkipped = 0;
		try {
			for (let i = 0; i < mapped.valid.length; i += IMPORT_BATCH_SIZE) {
				const chunk = mapped.valid.slice(i, i + IMPORT_BATCH_SIZE);
				const res = await api.transactions.import({
					account_id: accountId,
					rows: chunk,
					skipDuplicates,
				});
				totalImported += res.imported;
				totalSkipped += res.skippedDuplicates;
			}

			toast.success(
				`Imported ${totalImported} transaction${totalImported === 1 ? "" : "s"}` +
					(totalSkipped > 0
						? ` (${totalSkipped} duplicate${totalSkipped === 1 ? "" : "s"} skipped)`
						: ""),
			);
			onOpenChange(false);
			await onImported();
		} catch (err) {
			const detail =
				err instanceof ApiError && err.message
					? err.message
					: "Failed to import transactions";
			setError(
				totalImported > 0
					? `${detail}. ${totalImported} transaction${totalImported === 1 ? "" : "s"} were already imported before the error.`
					: detail,
			);
			if (totalImported > 0) {
				await onImported();
			}
		} finally {
			setIsImporting(false);
		}
	};

	const hasData = parsed.headers.length > 0 && parsed.rows.length > 0;

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (!isImporting) onOpenChange(nextOpen);
			}}
		>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[580px]">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<FileSpreadsheet className="h-5 w-5 text-primary" />
						Import Bank CSV
					</DialogTitle>
					<DialogDescription>
						Upload a bank or card CSV statement, map columns, and skip duplicate
						entries automatically.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4">
					<div className="grid gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="csv-file">CSV File</Label>
							<label
								htmlFor="csv-file"
								className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border bg-muted/30 px-3 text-xs text-muted-foreground hover:bg-muted/60 transition-colors"
							>
								<Upload className="h-3.5 w-3.5 shrink-0" />
								<span className="truncate">
									{fileName || "Choose .csv file…"}
								</span>
								<input
									id="csv-file"
									type="file"
									accept=".csv,text/csv"
									onChange={(e) => void handleFileChange(e)}
									className="sr-only"
								/>
							</label>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="csv-account">Target Account</Label>
							<Select value={accountId} onValueChange={setAccountId}>
								<SelectTrigger id="csv-account" className="h-10 w-full">
									<SelectValue placeholder="Select account" />
								</SelectTrigger>
								<SelectContent>
									{accounts.map((acc) => (
										<SelectItem key={acc.id} value={acc.id}>
											{acc.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					{hasData && (
						<>
							<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
								<ColumnSelect
									id="col-date"
									label="Date Column"
									headers={parsed.headers}
									value={String(mapping.dateCol)}
									onChange={(v) =>
										setMapping((m) => ({ ...m, dateCol: Number(v) }))
									}
								/>
								<ColumnSelect
									id="col-desc"
									label="Description"
									headers={parsed.headers}
									value={String(mapping.descriptionCol)}
									onChange={(v) =>
										setMapping((m) => ({ ...m, descriptionCol: Number(v) }))
									}
								/>
								<ColumnSelect
									id="col-amount"
									label="Amount Column"
									headers={parsed.headers}
									value={String(mapping.amountCol)}
									onChange={(v) =>
										setMapping((m) => ({ ...m, amountCol: Number(v) }))
									}
								/>
								<ColumnSelect
									id="col-type"
									label="Type (optional)"
									headers={parsed.headers}
									allowNone
									value={
										mapping.typeCol === null
											? NONE_OPTION
											: String(mapping.typeCol)
									}
									onChange={(v) =>
										setMapping((m) => ({
											...m,
											typeCol: v === NONE_OPTION ? null : Number(v),
										}))
									}
								/>
								<ColumnSelect
									id="col-category"
									label="Category (optional)"
									headers={parsed.headers}
									allowNone
									value={
										mapping.categoryCol === null
											? NONE_OPTION
											: String(mapping.categoryCol)
									}
									onChange={(v) =>
										setMapping((m) => ({
											...m,
											categoryCol: v === NONE_OPTION ? null : Number(v),
										}))
									}
								/>
								<div className="space-y-1.5">
									<Label htmlFor="csv-date-order">Date Format</Label>
									<Select
										value={dateOrder}
										onValueChange={(v) => setDateOrder(v as CsvDateOrder)}
									>
										<SelectTrigger id="csv-date-order" className="h-9 w-full">
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="dmy">DD/MM/YYYY</SelectItem>
											<SelectItem value="mdy">MM/DD/YYYY</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<ColumnSelect
									id="col-credit"
									label="Credit Column (optional)"
									headers={parsed.headers}
									allowNone
									value={
										mapping.creditCol === null || mapping.creditCol === undefined
											? NONE_OPTION
											: String(mapping.creditCol)
									}
									onChange={(v) =>
										setMapping((m) => ({
											...m,
											creditCol: v === NONE_OPTION ? null : Number(v),
										}))
									}
								/>
								{mapping.typeCol === null &&
									(mapping.creditCol === null ||
										mapping.creditCol === undefined) && (
									<div className="space-y-1.5">
										<Label htmlFor="positive-mode">Positive Amounts</Label>
										<Select
											value={positiveMode}
											onValueChange={(v) =>
												setPositiveMode(v as "signed" | "all-expense")
											}
										>
											<SelectTrigger id="positive-mode" className="h-9 w-full">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="signed">Income (+ / −)</SelectItem>
												<SelectItem value="all-expense">
													All as Expenses
												</SelectItem>
											</SelectContent>
										</Select>
									</div>
								)}
							</div>

							<div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/30 px-3.5 py-2.5">
								<div>
									<p className="text-xs font-medium">Skip duplicate rows</p>
									<p className="text-[11px] text-muted-foreground">
										Ignores rows matching an existing transaction on date,
										amount, and description.
									</p>
								</div>
								<Switch
									checked={skipDuplicates}
									onCheckedChange={setSkipDuplicates}
									aria-label="Skip duplicate rows"
								/>
							</div>

							<div className="rounded-lg border border-border overflow-hidden">
								<div className="flex items-center justify-between bg-muted/40 px-3 py-2 text-xs">
									<span className="font-medium">
										Preview ({mapped.valid.length} ready
										{mapped.invalidCount > 0
											? `, ${mapped.invalidCount} invalid skipped`
											: ""}
										)
									</span>
									<span className="text-muted-foreground">
										Showing first {Math.min(5, mapped.valid.length)}
									</span>
								</div>
								<div className="divide-y divide-border/60 text-xs">
									{mapped.valid.slice(0, 5).map((row, idx) => (
										<div
											key={`${row.date}-${idx}`}
											className="flex items-center justify-between gap-3 px-3 py-2"
										>
											<div className="min-w-0 flex-1">
												<p className="truncate font-medium">
													{row.description || "No description"}
												</p>
												<p className="text-[11px] text-muted-foreground">
													{row.date} · {row.type}
												</p>
											</div>
											<span
												className={
													row.type === "income"
														? "font-semibold tabular-nums text-[var(--income)]"
														: "font-semibold tabular-nums text-[var(--expense)]"
												}
											>
												{row.type === "income" ? "+" : "−"}
												{formatCurrency(row.amount)}
											</span>
										</div>
									))}
									{mapped.valid.length === 0 && (
										<p className="px-3 py-4 text-center text-muted-foreground">
											No valid rows matched the selected columns.
										</p>
									)}
								</div>
							</div>

							{mapped.errors.length > 0 && (
								<p className="text-[11px] text-muted-foreground">
									Sample skipped rows: {mapped.errors.join("; ")}
								</p>
							)}
						</>
					)}

					{error && (
						<p className="text-sm text-destructive" role="alert">
							{error}
						</p>
					)}
				</div>

				<DialogFooter className="gap-2 sm:gap-2">
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={isImporting}
					>
						Cancel
					</Button>
					<Button
						type="button"
						onClick={() => void handleImport()}
						disabled={isImporting || !hasData || mapped.valid.length === 0}
					>
						{isImporting ? (
							<>
								<Loader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
								Importing…
							</>
						) : (
							`Import ${mapped.valid.length} Row${mapped.valid.length === 1 ? "" : "s"}`
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function ColumnSelect({
	id,
	label,
	headers,
	value,
	onChange,
	allowNone = false,
}: {
	id: string;
	label: string;
	headers: string[];
	value: string;
	onChange: (value: string) => void;
	allowNone?: boolean;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Select value={value} onValueChange={onChange}>
				<SelectTrigger id={id} className="h-9 w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{allowNone && <SelectItem value={NONE_OPTION}>None</SelectItem>}
					{headers.map((header, idx) => (
						<SelectItem key={`${header}-${idx}`} value={String(idx)}>
							{header || `Column ${idx + 1}`}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}
