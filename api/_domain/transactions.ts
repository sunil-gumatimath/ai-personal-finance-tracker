import { ValidationError } from "../_errors/AppError.js";
import {
	assertMoneyAmount,
	assertUuid,
	isCalendarDateString,
} from "./common.js";
export { assertUuid };

export type TransactionType = "income" | "expense" | "transfer";

export type RecurringFrequency = "daily" | "weekly" | "monthly" | "yearly";

export type TransactionInput = Record<string, unknown>;

export type TransactionSortField = "date" | "amount" | "description" | "category";

export type TransactionSortDir = "asc" | "desc";

export type TransactionListOptions = {
	since?: string;
	until?: string;
	limit?: number | null;
	offset?: number;
	type?: TransactionType;
	q?: string;
	categoryId?: string;
	accountId?: string;
	sortField?: TransactionSortField;
	sortDir?: TransactionSortDir;
};

const VALID_SORT_FIELDS = new Set<TransactionSortField>([
	"date",
	"amount",
	"description",
	"category",
]);

const VALID_SORT_DIRS = new Set<TransactionSortDir>(["asc", "desc"]);

const VALID_TRANSACTION_TYPES = new Set<TransactionType>([
	"income",
	"expense",
	"transfer",
]);

const VALID_RECURRING_FREQUENCIES = new Set<RecurringFrequency>([
	"daily",
	"weekly",
	"monthly",
	"yearly",
]);

function parseTransactionType(value: unknown): TransactionType {
	if (
		typeof value !== "string" ||
		!VALID_TRANSACTION_TYPES.has(value as TransactionType)
	) {
		throw new ValidationError(
			"Valid transaction type is required (income, expense, transfer)",
		);
	}
	return value as TransactionType;
}

export function assertPositiveAmount(value: unknown) {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
		throw new ValidationError("Valid amount is required");
	}
}

const MAX_TEXT_LENGTHS = { description: 500, notes: 2000 } as const;

function assertBoundedText(value: unknown, max: number, message: string) {
	if (typeof value !== "string" || value.length > max) {
		throw new ValidationError(message);
	}
}

/**
 * The DB enforces this as a CHECK constraint
 * (`transfer_requires_to_account`, migration 001):
 *
 *   (type = 'transfer' AND to_account_id IS NOT NULL) OR
 *   (type != 'transfer' AND to_account_id IS NULL)
 *
 * Validating it here too turns what used to be a raw Postgres error surfacing
 * as a 500 into a 400 the client can act on. The constraint is bidirectional,
 * so an expense carrying a stray `to_account_id` was equally fatal.
 */
function assertTransferInvariant(
	type: TransactionType,
	toAccountId: unknown,
): void {
	const hasDestination =
		typeof toAccountId === "string" && toAccountId.trim().length > 0;
	if (type === "transfer" && !hasDestination) {
		throw new ValidationError(
			"A destination account is required for transfers",
		);
	}
	if (type !== "transfer" && hasDestination) {
		throw new ValidationError(
			"A destination account is only valid for transfers",
		);
	}
}

export function validateCreateTransactionInput(data: TransactionInput) {
	const type = parseTransactionType(data.type);
	assertMoneyAmount(data.amount, "Valid amount is required");

	// Create used to check only the type and the amount. Everything below was
	// enforced only on update (or only by Postgres), so a `POST` carrying a junk
	// date, a non-string description, or a string where a boolean belongs
	// reached the database and came back as an opaque 500.
	if (data.date !== undefined && data.date !== null) {
		if (!isCalendarDateString(data.date)) {
			throw new ValidationError("Invalid date format. Use YYYY-MM-DD");
		}
	}
	if (data.description !== undefined && data.description !== null) {
		assertBoundedText(
			data.description,
			MAX_TEXT_LENGTHS.description,
			`Description must be at most ${MAX_TEXT_LENGTHS.description} characters`,
		);
	}
	if (data.notes !== undefined && data.notes !== null) {
		assertBoundedText(
			data.notes,
			MAX_TEXT_LENGTHS.notes,
			`Notes must be at most ${MAX_TEXT_LENGTHS.notes} characters`,
		);
	}
	for (const key of ["account_id", "to_account_id", "category_id"] as const) {
		const value = data[key];
		if (value === undefined || value === null || value === "") continue;
		if (typeof value !== "string") {
			throw new ValidationError(`Invalid ${key.replace("_", " ")}`);
		}
	}
	if (data.is_recurring !== undefined && data.is_recurring !== null) {
		if (typeof data.is_recurring !== "boolean") {
			throw new ValidationError("is_recurring must be a boolean");
		}
	}
	assertTransferInvariant(type, data.to_account_id);
}

/**
 * Partial update semantics: only validate the keys that are present, but
 * validate those strictly so bad values never reach Postgres. Recurring
 * fields are normalized separately by sanitizeRecurringInput.
 */
export function validateUpdateTransactionInput(
	data: TransactionInput,
	existing?: TransactionInput,
) {
	const type =
		"type" in data && data.type !== undefined
			? parseTransactionType(data.type)
			: typeof existing?.type === "string"
				? (existing.type as TransactionType)
				: null;

	if ("amount" in data) {
		assertMoneyAmount(data.amount, "Valid amount is required");
	}
	if ("description" in data && data.description !== null) {
		assertBoundedText(
			data.description,
			MAX_TEXT_LENGTHS.description,
			`Description must be at most ${MAX_TEXT_LENGTHS.description} characters`,
		);
	}
	if ("notes" in data && data.notes !== null) {
		assertBoundedText(
			data.notes,
			MAX_TEXT_LENGTHS.notes,
			`Notes must be at most ${MAX_TEXT_LENGTHS.notes} characters`,
		);
	}
	if ("date" in data && data.date !== undefined && data.date !== null) {
		if (!isCalendarDateString(data.date)) {
			throw new ValidationError("Invalid date format. Use YYYY-MM-DD");
		}
	}
	for (const key of ["account_id", "to_account_id", "category_id"] as const) {
		const value = data[key];
		if (value === undefined || value === null || value === "") continue;
		if (typeof value !== "string") {
			throw new ValidationError(`Invalid ${key.replace("_", " ")}`);
		}
	}
	if (
		"is_recurring" in data &&
		data.is_recurring !== undefined &&
		typeof data.is_recurring !== "boolean"
	) {
		throw new ValidationError("is_recurring must be a boolean");
	}
	// The transfer invariant is evaluated against the POST-update row, so a
	// partial update that flips `type` without supplying (or clearing)
	// `to_account_id` is caught here instead of aborting on the DB CHECK as a
	// 500. Pass the stored row so a partial update that touches neither field
	// is still validated correctly.
	if (type) {
		const effectiveDestination =
			"to_account_id" in data ? data.to_account_id : existing?.to_account_id;
		assertTransferInvariant(type, effectiveDestination);
	}
}

export function validateListTransactionsOptions(
	options: TransactionListOptions,
) {
	if (options.since && !isCalendarDateString(options.since)) {
		throw new ValidationError("Invalid date format. Use YYYY-MM-DD");
	}
	if (options.until && !isCalendarDateString(options.until)) {
		throw new ValidationError("Invalid date format. Use YYYY-MM-DD");
	}
	if (options.since && options.until && options.since > options.until) {
		throw new ValidationError("until must be on or after since");
	}
	if (
		options.type !== undefined &&
		!VALID_TRANSACTION_TYPES.has(options.type)
	) {
		throw new ValidationError(
			"Valid transaction type is required (income, expense, transfer)",
		);
	}
	if (options.categoryId !== undefined) {
		assertUuid(options.categoryId, "category ID");
	}
	if (options.accountId !== undefined) {
		assertUuid(options.accountId, "account ID");
	}
}

export function normalizeTransactionTypeFilter(
	type: unknown,
): TransactionType | undefined {
	if (type === undefined || type === null || type === "" || type === "all") {
		return undefined;
	}
	if (
		typeof type !== "string" ||
		!VALID_TRANSACTION_TYPES.has(type as TransactionType)
	) {
		throw new ValidationError(
			"Valid transaction type is required (income, expense, transfer)",
		);
	}
	return type as TransactionType;
}

export function normalizeTransactionOffset(offset: unknown): number {
	if (offset === undefined || offset === null) return 0;
	if (typeof offset !== "string") {
		throw new ValidationError("Invalid offset parameter");
	}
	const trimmed = offset.trim();
	if (trimmed === "") return 0;
	if (!/^\d+$/.test(trimmed)) {
		throw new ValidationError("Offset must be a non-negative integer");
	}
	const parsed = Number.parseInt(trimmed, 10);
	if (parsed < 0 || parsed > 100_000) {
		throw new ValidationError("Offset must be between 0 and 100000");
	}
	return parsed;
}

export function normalizeTransactionSearch(q: unknown): string | undefined {
	if (q === undefined || q === null) return undefined;
	if (typeof q !== "string") {
		throw new ValidationError("Invalid search query");
	}
	const trimmed = q.trim();
	if (!trimmed) return undefined;
	if (trimmed.length > 200) {
		throw new ValidationError("Search query must be at most 200 characters");
	}
	return trimmed;
}

export function normalizeTransactionSort(
	sortField: unknown,
	sortDir: unknown,
): { sortField: TransactionSortField; sortDir: TransactionSortDir } {
	let field: TransactionSortField = "date";
	if (sortField !== undefined && sortField !== null && sortField !== "") {
		if (
			typeof sortField !== "string" ||
			!VALID_SORT_FIELDS.has(sortField as TransactionSortField)
		) {
			throw new ValidationError("Invalid sortField parameter");
		}
		field = sortField as TransactionSortField;
	}

	let dir: TransactionSortDir = "desc";
	if (sortDir !== undefined && sortDir !== null && sortDir !== "") {
		if (
			typeof sortDir !== "string" ||
			!VALID_SORT_DIRS.has(sortDir as TransactionSortDir)
		) {
			throw new ValidationError("Invalid sortDir parameter");
		}
		dir = sortDir as TransactionSortDir;
	}

	return { sortField: field, sortDir: dir };
}

export const MAX_BULK_IDS = 200;
export const MAX_IMPORT_ROWS = 500;

export function validateBulkTransactionIds(ids: unknown): string[] {
	if (!Array.isArray(ids) || ids.length === 0) {
		throw new ValidationError("Select at least one transaction");
	}
	if (ids.length > MAX_BULK_IDS) {
		throw new ValidationError(
			`At most ${MAX_BULK_IDS} transactions can be updated at once`,
		);
	}
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const id of ids) {
		if (typeof id !== "string") {
			throw new ValidationError("Invalid transaction ID format");
		}
		assertUuid(id, "transaction ID");
		if (!seen.has(id)) {
			seen.add(id);
			unique.push(id);
		}
	}
	return unique;
}

export type ValidatedImportRow = {
	date: string;
	description: string;
	amount: number;
	type: "income" | "expense";
	category_id: string | null;
};

export function validateImportTransactionsInput(data: Record<string, unknown>): {
	account_id: string;
	skipDuplicates: boolean;
	rows: ValidatedImportRow[];
} {
	if (typeof data.account_id !== "string" || !data.account_id.trim()) {
		throw new ValidationError("Account is required");
	}
	const account_id = data.account_id.trim();
	assertUuid(account_id, "account ID");

	const skipDuplicates =
		typeof data.skipDuplicates === "boolean" ? data.skipDuplicates : true;

	if (!Array.isArray(data.rows) || data.rows.length === 0) {
		throw new ValidationError("At least one row is required to import");
	}
	if (data.rows.length > MAX_IMPORT_ROWS) {
		throw new ValidationError(
			`At most ${MAX_IMPORT_ROWS} rows can be imported at once`,
		);
	}

	const rows: ValidatedImportRow[] = data.rows.map((raw, idx) => {
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
			throw new ValidationError(`Row ${idx + 1} is invalid`);
		}
		const r = raw as Record<string, unknown>;
		if (r.type !== "income" && r.type !== "expense") {
			throw new ValidationError(
				`Row ${idx + 1}: type must be income or expense`,
			);
		}
		assertMoneyAmount(r.amount, `Row ${idx + 1}: valid amount is required`);
		if (!isCalendarDateString(r.date)) {
			throw new ValidationError(
				`Row ${idx + 1}: invalid date format (expected YYYY-MM-DD)`,
			);
		}
		let description = "";
		if (r.description !== undefined && r.description !== null) {
			assertBoundedText(
				r.description,
				MAX_TEXT_LENGTHS.description,
				`Row ${idx + 1}: description must be at most ${MAX_TEXT_LENGTHS.description} characters`,
			);
			description = String(r.description).trim();
		}
		let category_id: string | null = null;
		if (
			r.category_id !== undefined &&
			r.category_id !== null &&
			r.category_id !== ""
		) {
			if (typeof r.category_id !== "string") {
				throw new ValidationError(`Row ${idx + 1}: invalid category ID`);
			}
			assertUuid(r.category_id, "category ID");
			category_id = r.category_id;
		}
		return {
			date: r.date,
			description,
			amount: r.amount as number,
			type: r.type,
			category_id,
		};
	});

	return { account_id, skipDuplicates, rows };
}

export function transactionImportFingerprint(row: {
	date: string;
	type: string;
	amount: number | string;
	description?: string | null;
}): string {
	const dateKey = String(row.date).slice(0, 10);
	const amt = Number(row.amount).toFixed(2);
	const desc = (row.description ?? "")
		.trim()
		.toLowerCase()
		.replace(/\s+/g, " ");
	return `${dateKey}|${row.type}|${amt}|${desc}`;
}

/**
 * Parse the `limit` query param. Absent/blank means "no limit". Anything
 * present must be a positive integer within the page-size ceiling — invalid
 * values are a client error, not something to silently coerce.
 */
export function normalizeTransactionLimit(limit: unknown): number | null {
	if (limit === undefined || limit === null) return null;
	if (typeof limit !== "string") {
		throw new ValidationError("Invalid limit parameter");
	}
	const trimmed = limit.trim();
	if (trimmed === "") return null;
	if (!/^\d+$/.test(trimmed)) {
		throw new ValidationError("Limit must be a positive integer");
	}
	const parsed = Number.parseInt(trimmed, 10);
	if (parsed <= 0 || parsed > 1000) {
		throw new ValidationError("Limit must be an integer between 1 and 1000");
	}
	return parsed;
}

// ---------------------------------------------------------------------------
// Recurring transaction support
// ---------------------------------------------------------------------------

/** Formats a Date as YYYY-MM-DD in LOCAL time (never UTC-shifted). */
function formatDateLocal(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${y}-${m}-${day}`;
}

/**
 * Advance a date by one frequency interval. Monthly intervals clamp to the
 * last day of the target month (Jan 31 + 1 month = Feb 28/29), matching how
 * real billers schedule month-end recurrences.
 */
export function computeNextDueDate(
	date: string,
	frequency: RecurringFrequency,
	anchorDate?: string,
): string {
	const [y, m, d] = date.split("-").map(Number);
	if (!y || !m || !d) {
		throw new ValidationError("Invalid date format. Use YYYY-MM-DD");
	}
	const base = new Date(y, m - 1, d);
	switch (frequency) {
		case "daily":
			base.setDate(base.getDate() + 1);
			break;
		case "weekly":
			base.setDate(base.getDate() + 7);
			break;
		case "monthly": {
			const [anchorYear, anchorMonth, anchorDay] = (anchorDate ?? date)
				.split("-")
				.map(Number);
			const targetDay =
				anchorYear && anchorMonth && anchorDay ? anchorDay : base.getDate();
			base.setDate(1);
			base.setMonth(base.getMonth() + 1);
			const lastDay = new Date(
				base.getFullYear(),
				base.getMonth() + 1,
				0,
			).getDate();
			base.setDate(Math.min(targetDay, lastDay));
			break;
		}
		case "yearly": {
			// Honor the anchor's month/day like the monthly branch does, so a
			// Feb 29 template clamps to Feb 28 in non-leap years but returns
			// to Feb 29 — without this the clamp carries forward forever.
			const [anchorYear, anchorMonth, anchorDay] = (anchorDate ?? date)
				.split("-")
				.map(Number);
			const hasAnchor = Boolean(anchorYear && anchorMonth && anchorDay);
			const targetDay = hasAnchor ? anchorDay : base.getDate();
			const targetMonth = hasAnchor ? anchorMonth - 1 : base.getMonth();
			const nextYear = base.getFullYear() + 1;
			const lastDay = new Date(nextYear, targetMonth + 1, 0).getDate();
			base.setFullYear(nextYear, targetMonth, Math.min(targetDay, lastDay));
			break;
		}
	}
	return formatDateLocal(base);
}

/** True when `value` is a real YYYY-MM-DD calendar date. */
function isDateString(value: unknown): value is string {
	return isCalendarDateString(value);
}

function assertRecurringFrequency(value: unknown): RecurringFrequency {
	if (
		typeof value !== "string" ||
		!VALID_RECURRING_FREQUENCIES.has(value as RecurringFrequency)
	) {
		throw new ValidationError(
			"Valid recurring frequency is required (daily, weekly, monthly, yearly)",
		);
	}
	return value as RecurringFrequency;
}

/**
 * Normalize recurring fields before persisting. Server-owned fields
 * (`next_due_date`, `recurring_parent_id`) are stripped from client input;
 * `next_due_date` is recomputed from `date` + `recurring_frequency`.
 *
 * On updates, a series that has already advanced is never rewound: if the
 * recomputed due date would land before the stored one, the stored one wins
 * (prevents re-generating occurrences that were already materialized).
 */
/** Normalize a YYYY-MM-DD string or Date instance from the DB driver. */
function toIsoDateString(value: unknown): string | undefined {
	if (typeof value === "string") return value.slice(0, 10);
	if (value instanceof Date && !Number.isNaN(value.getTime())) {
		return formatDateLocal(value);
	}
	return undefined;
}

export function sanitizeRecurringInput(
	data: TransactionInput,
	existing?: Record<string, unknown> | null,
): TransactionInput {
	const out = { ...data };
	// Server-owned — never accepted from the client.
	delete out.next_due_date;
	delete out.recurring_parent_id;

	const isRecurring =
		typeof out.is_recurring === "boolean"
			? out.is_recurring
			: existing?.is_recurring === true;

	if (!isRecurring) {
		// Only clear fields when the flag itself changed; a partial update
		// (e.g. editing just the description) must not wipe the schedule.
		if (typeof out.is_recurring === "boolean") {
			out.is_recurring = false;
			out.recurring_frequency = null;
			out.recurring_end_date = null;
		}
		out.next_due_date = null;
		return out;
	}

	if (!out.is_recurring) out.is_recurring = true;

	// A null/undefined client value means "keep the stored frequency", not
	// "reset to monthly" — otherwise an unrelated edit would silently change
	// the schedule (and the frequencyChanged check below would rewind it).
	const frequency = assertRecurringFrequency(
		out.recurring_frequency ??
			(typeof existing?.recurring_frequency === "string"
				? existing.recurring_frequency
				: existing
					? "monthly"
					: undefined),
	);
	out.recurring_frequency = frequency;

	const existingDate = existing ? toIsoDateString(existing.date) : undefined;
	const baseDate = toIsoDateString(out.date) ?? existingDate;

	if (out.recurring_end_date !== undefined && out.recurring_end_date !== null) {
		const endDate = out.recurring_end_date;
		if (!isDateString(endDate)) {
			throw new ValidationError("Invalid end date format. Use YYYY-MM-DD");
		}
		if (baseDate && endDate < baseDate) {
			throw new ValidationError(
				"End date must be on or after the transaction date",
			);
		}
	}

	const computed = baseDate ? computeNextDueDate(baseDate, frequency) : null;
	if (computed && baseDate) {
		// Only an explicit, different frequency counts as a change — a null or
		// absent value keeps the stored schedule untouched.
		const frequencyChanged =
			existing?.is_recurring === true &&
			typeof data.recurring_frequency === "string" &&
			data.recurring_frequency !== existing.recurring_frequency;
		const storedDue = existing?.is_recurring
			? toIsoDateString(existing.next_due_date) ?? null
			: null;
		if (frequencyChanged) {
			// Restart anchored to the ORIGINAL date (preserving weekday for
			// weekly and month/day for monthly/yearly), then advance until the
			// first slot that falls after today — this neither backfills
			// past-dated occurrences nor skips the upcoming anchored one.
			const today = formatDateLocal(new Date());
			let next = computeNextDueDate(baseDate, frequency, baseDate);
			for (let i = 0; next <= today && i < 10000; i++) {
				next = computeNextDueDate(next, frequency, baseDate);
			}
			out.next_due_date = next;
		} else {
			// Never rewind an advanced series (occurrences may already exist).
			out.next_due_date =
				storedDue && computed < storedDue ? storedDue : computed;
		}
	} else {
		out.next_due_date = null;
	}

	return out;
}
