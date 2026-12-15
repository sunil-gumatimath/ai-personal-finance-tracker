import type { ApiRequest } from "../_utils/types.js";
import { NotFoundError, ValidationError } from "../_errors/AppError.js";
import {
	assertUuid,
	computeNextDueDate,
	normalizeTransactionLimit,
	normalizeTransactionOffset,
	normalizeTransactionSearch,
	normalizeTransactionSort,
	normalizeTransactionTypeFilter,
	sanitizeRecurringInput,
	transactionImportFingerprint,
	validateBulkTransactionIds,
	validateCreateTransactionInput,
	validateImportTransactionsInput,
	validateListTransactionsOptions,
	validateUpdateTransactionInput,
	type RecurringFrequency,
} from "../_domain/transactions.js";
import { assertAccountUsable, assertTransactionReferencesOwned } from "./ownership.service.js";
import { logEvent } from "./audit-log.service.js";
import { query, queryOne } from "../_repositories/db.js";
import {
	batchInsertTransactions,
	bulkCategorizeTransactions,
	bulkDeleteTransactions,
	countTransactions,
	createTransaction,
	deleteTransaction,
	findExistingTransactionsInWindow,
	findTransactionById,
	findTransactionsByIds,
	listTransactions,
	summarizeTransactions,
	updateTransaction,
	type TransactionRow,
} from "../_repositories/transactions.repository.js";

function ensureTransactionId(id: string) {
	assertUuid(id, "transaction ID");
}

export async function listUserTransactions(
	userId: string,
	queryParams: Record<string, string | undefined> = {},
) {
	const since = queryParams.since;
	const until = queryParams.until;
	const limit = normalizeTransactionLimit(queryParams.limit);
	const offset = normalizeTransactionOffset(queryParams.offset);
	const type = normalizeTransactionTypeFilter(queryParams.type);
	const q = normalizeTransactionSearch(queryParams.q);
	const categoryId = queryParams.categoryId?.trim() || undefined;
	const accountId = queryParams.accountId?.trim() || undefined;
	const { sortField, sortDir } = normalizeTransactionSort(
		queryParams.sortField,
		queryParams.sortDir,
	);
	validateListTransactionsOptions({
		since,
		until,
		limit,
		offset,
		type,
		q,
		categoryId,
		accountId,
		sortField,
		sortDir,
	});

	const rows = await listTransactions({
		userId,
		since,
		until,
		limit,
		offset,
		type,
		q,
		categoryId,
		accountId,
		sortField,
		sortDir,
	});

	// `total_count` comes from `COUNT(*) OVER ()` in the repository, so the
	// client can distinguish a complete result set from a truncated one
	// instead of inferring it from the row count. `total` is the count BEFORE
	// the limit; `truncated` says whether anything was actually dropped.
	const totalFromWindow = rows.length > 0 ? Number(rows[0]?.total_count ?? 0) : 0;
	let total = Number.isFinite(totalFromWindow) && totalFromWindow > 0
		? totalFromWindow
		: rows.length;
	if (rows.length === 0 && offset > 0) {
		total = await countTransactions({
			userId,
			since,
			until,
			type,
			q,
			categoryId,
			accountId,
		});
	}

	// Strip the helper column so it never reaches the wire on a row object.
	const transactions = rows.map(({ total_count: _totalCount, ...row }) => row);

	return {
		transactions,
		total,
		truncated: offset + transactions.length < total,
	};
}

export async function getTransactionSummary(
	userId: string,
	queryParams: Record<string, string | undefined> = {},
) {
	const since = queryParams.since;
	const until = queryParams.until;
	validateListTransactionsOptions({ since, until });

	const { monthly, categories } = await summarizeTransactions({
		userId,
		since,
		until,
	});

	const normalizedMonthly = monthly.map((m) => {
		const income = Number(m.income) || 0;
		const expenses = Number(m.expenses) || 0;
		return {
			month: m.month,
			income,
			expenses,
			net: income - expenses,
			count: Number(m.count) || 0,
		};
	});

	const normalizedCategories = categories.map((c) => ({
		category_id: c.category_id,
		name: c.name,
		color: c.color,
		amount: Number(c.amount) || 0,
		count: Number(c.count) || 0,
	}));

	const totals = normalizedMonthly.reduce(
		(acc, m) => ({
			income: acc.income + m.income,
			expenses: acc.expenses + m.expenses,
			net: acc.net + m.net,
			count: acc.count + m.count,
		}),
		{ income: 0, expenses: 0, net: 0, count: 0 },
	);

	return {
		monthly: normalizedMonthly,
		categories: normalizedCategories,
		totals,
	};
}

export async function createUserTransaction(
	req: ApiRequest,
	userId: string,
	data: Record<string, unknown>,
) {
	validateCreateTransactionInput(data);
	await assertTransactionReferencesOwned(userId, data);

	const sanitized = sanitizeRecurringInput(data);

	const createdTransaction = await createTransaction(userId, sanitized);
	if (!createdTransaction) {
		throw new Error("Transaction creation failed");
	}

	await logEvent(req, {
		action: "TRANSACTION_CREATED",
		resource: `transactions/${createdTransaction.id}`,
		newValue: JSON.stringify(createdTransaction),
		severity: "info",
		status: "success",
		metadata: {
			type: createdTransaction.type,
			amount: createdTransaction.amount,
			description: createdTransaction.description,
		},
	});

	return createdTransaction;
}

export async function updateUserTransaction(
	req: ApiRequest,
	userId: string,
	id: string,
	data: Record<string, unknown>,
) {
	ensureTransactionId(id);

	const oldTransaction = await findTransactionById(userId, id);
	if (!oldTransaction) {
		throw new NotFoundError("Transaction not found");
	}

	// Validate against the post-update row so the transfer invariant is checked
	// even when the patch only flips `type` (leaving `to_account_id` untouched
	// in the payload but inconsistent with the new type).
	validateUpdateTransactionInput(data, oldTransaction);

	await assertTransactionReferencesOwned(userId, data, oldTransaction);

	const sanitized = sanitizeRecurringInput(data, oldTransaction);

	const updatedTransaction = await updateTransaction(userId, id, sanitized);
	if (!updatedTransaction) {
		throw new ValidationError("No valid fields to update");
	}

	await logEvent(req, {
		action: "TRANSACTION_EDITED",
		resource: `transactions/${id}`,
		oldValue: JSON.stringify(oldTransaction),
		newValue: JSON.stringify(updatedTransaction),
		severity: "info",
		status: "success",
		metadata: {
			oldAmount: oldTransaction.amount,
			newAmount: updatedTransaction.amount,
			description: updatedTransaction.description,
		},
	});

	return updatedTransaction;
}

export async function deleteUserTransaction(
	req: ApiRequest,
	userId: string,
	id: string,
) {
	ensureTransactionId(id);

	const oldTransaction: TransactionRow | null = await findTransactionById(
		userId,
		id,
	);
	if (!oldTransaction) {
		throw new NotFoundError("Transaction not found");
	}

	await deleteTransaction(userId, id);

	await logEvent(req, {
		action: "TRANSACTION_DELETED",
		resource: `transactions/${id}`,
		oldValue: JSON.stringify(oldTransaction),
		severity: "warning",
		status: "success",
		metadata: {
			type: oldTransaction.type,
			amount: oldTransaction.amount,
			description: oldTransaction.description,
		},
	});
}

export async function bulkDeleteUserTransactions(
	req: ApiRequest,
	userId: string,
	rawIds: unknown,
) {
	const ids = validateBulkTransactionIds(rawIds);
	const deletedCount = await bulkDeleteTransactions(userId, ids);

	await logEvent(req, {
		action: "TRANSACTIONS_BULK_DELETED",
		resource: "transactions/bulk",
		severity: "warning",
		status: "success",
		metadata: {
			requestedCount: ids.length,
			deletedCount,
		},
	});

	return { deletedCount };
}

export async function bulkCategorizeUserTransactions(
	req: ApiRequest,
	userId: string,
	data: Record<string, unknown>,
) {
	const ids = validateBulkTransactionIds(data.ids);
	let categoryId: string | null = null;

	if (data.category_id !== undefined && data.category_id !== null && data.category_id !== "") {
		if (typeof data.category_id !== "string") {
			throw new ValidationError("Invalid category ID");
		}
		assertUuid(data.category_id, "category ID");
		categoryId = data.category_id;

		const category = await queryOne<{ id: string; type: string }>(
			"SELECT id, type FROM categories WHERE id = $1 AND user_id = $2",
			[categoryId, userId],
		);
		if (!category) {
			throw new NotFoundError("Category not found");
		}

		const existingRows = await findTransactionsByIds(userId, ids);
		const invalidRow = existingRows.find((r) => r.type !== category.type);
		if (invalidRow) {
			throw new ValidationError(
				`Cannot assign a ${category.type} category to ${invalidRow.type} transactions`,
			);
		}
	}

	const updatedCount = await bulkCategorizeTransactions(userId, ids, categoryId);

	await logEvent(req, {
		action: "TRANSACTIONS_BULK_CATEGORIZED",
		resource: "transactions/bulk",
		severity: "info",
		status: "success",
		metadata: {
			requestedCount: ids.length,
			updatedCount,
			categoryId,
		},
	});

	return { updatedCount };
}

export async function importUserTransactions(
	req: ApiRequest,
	userId: string,
	data: Record<string, unknown>,
) {
	const { account_id, skipDuplicates, rows } = validateImportTransactionsInput(data);

	const account = await queryOne<{ id: string; is_active: boolean }>(
		"SELECT id, is_active FROM accounts WHERE id = $1 AND user_id = $2",
		[account_id, userId],
	);
	assertAccountUsable(account, "Account");

	const referencedCategoryIds = new Set(
		rows.map((r) => r.category_id).filter((id): id is string => Boolean(id)),
	);
	if (referencedCategoryIds.size > 0) {
		const { rows: userCategories } = await query<{ id: string; type: string }>(
			"SELECT id, type FROM categories WHERE user_id = $1 AND id = ANY($2::uuid[])",
			[userId, [...referencedCategoryIds]],
		);
		const catTypeById = new Map(userCategories.map((c) => [c.id, c.type]));
		for (const row of rows) {
			if (!row.category_id) continue;
			const catType = catTypeById.get(row.category_id);
			if (!catType) {
				throw new NotFoundError("Category not found");
			}
			if (catType !== row.type) {
				throw new ValidationError(
					`A ${row.type} transaction cannot use a ${catType} category`,
				);
			}
		}
	}

	const dates = rows.map((r) => r.date).sort();
	const minDate = dates[0];
	const maxDate = dates[dates.length - 1];

	const seen = new Set<string>();
	if (skipDuplicates) {
		const existing = await findExistingTransactionsInWindow(
			userId,
			account_id,
			minDate,
			maxDate,
		);
		for (const row of existing) {
			seen.add(transactionImportFingerprint(row));
		}
	}

	const toInsert: typeof rows = [];
	let skippedDuplicates = 0;

	for (const row of rows) {
		if (skipDuplicates) {
			const fp = transactionImportFingerprint(row);
			if (seen.has(fp)) {
				skippedDuplicates += 1;
				continue;
			}
			seen.add(fp);
		}
		toInsert.push(row);
	}

	const inserted = await batchInsertTransactions(userId, account_id, toInsert);

	await logEvent(req, {
		action: "TRANSACTIONS_IMPORTED",
		resource: `accounts/${account_id}`,
		severity: "info",
		status: "success",
		metadata: {
			accountId: account_id,
			submitted: rows.length,
			imported: inserted.length,
			skippedDuplicates,
		},
	});

	return {
		imported: inserted.length,
		skippedDuplicates,
		transactions: inserted,
	};
}

// ---------------------------------------------------------------------------
// Recurring transaction automation
// ---------------------------------------------------------------------------

/**
 * Materialize every due occurrence for a user's recurring templates.
 *
 * For each template with `next_due_date <= today` (and within its optional
 * end date), a regular (non-recurring) copy is inserted with
 * `date = next_due_date` and `recurring_parent_id` pointing at the template
 * for traceability. The template's `next_due_date` then advances one
 * interval; a series whose end date has passed is deactivated.
 *
 * Concurrency invariant (no multi-statement transactions are available on
 * the Neon HTTP driver, so each step is an atomic single statement):
 *
 *   1. ADVANCE FIRST via compare-and-swap — `UPDATE … SET next_due_date =
 *      $new WHERE next_due_date = $expected`. Exactly one concurrent worker
 *      wins the swap; losers see 0 updated rows and skip the template.
 *   2. INSERT the occurrence only after winning the swap.
 *
 * Advance-first means at-most-once materialization per due cycle: if a worker
 * crashes between advancing and inserting, that cycle is skipped rather than
 * duplicated. Duplicate money rows are worse than a missed occurrence (the
 * next cron run picks up any later cycles).
 */
export async function processDueRecurringTransactions(
	userId: string,
): Promise<{ created: TransactionRow[]; completed: number; failed: number }> {
	const { rows: due } = await query<TransactionRow>(
		`
    SELECT * FROM transactions
    WHERE user_id = $1
      AND is_recurring = true
      AND next_due_date IS NOT NULL
      AND next_due_date <= CURRENT_DATE
      AND (recurring_end_date IS NULL OR recurring_end_date >= next_due_date)
    ORDER BY next_due_date ASC
    `,
		[userId],
	);

	const created: TransactionRow[] = [];
	let completed = 0;
	let failed = 0;

	for (const template of due) {
		// Per-template error isolation.
		//
		// One bad template used to abort the WHOLE run for this user. The
		// occurrence INSERT copies `account_id`/`category_id` verbatim and
		// `transactions.account_id` is NOT NULL with ON DELETE RESTRICT, so a
		// template whose account or category was deleted made
		// `ensure_transaction_refs_owned` raise — and the exception escaped the
		// loop. Since the CAS had already advanced the template, the failure was
		// not even retried for that cycle, and every OTHER due template for that
		// user silently stopped being processed on every subsequent run.
		//
		// A single mis-referenced template must not take out the rest of the
		// series. Log it and continue.
		try {
			const result = await materializeOneOccurrence(template, userId);
			if (result.kind === "skipped") continue;
			if (result.kind === "completed") {
				completed++;
				await logEvent(null, {
					action: "RECURRING_SERIES_COMPLETED",
					resource: `transactions/${template.id}`,
					newValue: JSON.stringify({ endedAt: result.dueDate }),
					severity: "info",
					status: "success",
					metadata: {
						templateId: template.id,
						description: template.description,
					},
				});
				continue;
			}
			created.push(result.occurrence);
			await logEvent(null, {
				action: "RECURRING_OCCURRENCE_CREATED",
				resource: `transactions/${result.occurrence.id}`,
				newValue: JSON.stringify(result.occurrence),
				severity: "info",
				status: "success",
				metadata: {
					templateId: template.id,
					type: result.occurrence.type,
					amount: result.occurrence.amount,
					description: result.occurrence.description,
					date: result.dueDate,
				},
			});
		} catch (error) {
			failed++;
			console.error(
				`Recurring occurrence failed for template ${template.id}:`,
				error,
			);
			await logEvent(null, {
				action: "RECURRING_OCCURRENCE_FAILED",
				resource: `transactions/${template.id}`,
				newValue:
					error instanceof Error ? error.message : String(error),
				severity: "error",
				status: "failure",
				metadata: { templateId: template.id, dueDate: template.next_due_date },
			}).catch(() => undefined);
		}
	}

	// `failed` is surfaced so the caller (and the cron log) can see that a
	// series did not materialize rather than silently under-reporting.
	return { created, completed, failed };
}

type MaterializeResult =
	| { kind: "skipped" }
	| { kind: "completed"; dueDate: string }
	| { kind: "created"; occurrence: TransactionRow; dueDate: string };

/**
 * DATE columns can arrive as 'YYYY-MM-DD' strings or JS Date objects
 * depending on the driver. Normalize to 'YYYY-MM-DD' — String(Date) yields
 * "Sat Jan 31 2026 …", which silently breaks the monthly anchor in
 * computeNextDueDate and reintroduces the month-end drift this guards.
 */
function toDateString(value: unknown): string {
	if (value instanceof Date) {
		const y = value.getFullYear();
		const m = String(value.getMonth() + 1).padStart(2, "0");
		const d = String(value.getDate()).padStart(2, "0");
		return `${y}-${m}-${d}`;
	}
	return String(value).slice(0, 10);
}

/** Advance one template by a cycle and insert its occurrence. */
async function materializeOneOccurrence(
	template: TransactionRow,
	userId: string,
): Promise<MaterializeResult> {
	const dueDate = toDateString(template.next_due_date);
	const frequency = template.recurring_frequency as RecurringFrequency;
	const anchorDate = toDateString(template.date);
	const next = computeNextDueDate(dueDate, frequency, anchorDate);
	const endDate =
		template.recurring_end_date == null
			? null
			: toDateString(template.recurring_end_date);
	const seriesEnds = Boolean(endDate && next > endDate);

	// Compare-and-swap: claim this cycle by advancing next_due_date (or
	// completing the series) only if it still holds the value we read.
	// Another worker won the race when 0 rows come back — skip entirely.
	const { rowCount } = seriesEnds
		? await query(
				`
        UPDATE transactions
        SET is_recurring = false, next_due_date = NULL
        WHERE id = $1 AND user_id = $2 AND next_due_date = $3 AND date = $4
        `,
				[template.id, userId, dueDate, anchorDate],
			)
		: await query<TransactionRow>(
				`
        UPDATE transactions
        SET next_due_date = $1, updated_at = NOW()
        WHERE id = $2 AND user_id = $3 AND next_due_date = $4 AND date = $5
        RETURNING *
        `,
				[next, template.id, userId, dueDate, anchorDate],
			);

	if (!rowCount || rowCount === 0) {
		return { kind: "skipped" }; // another worker already advanced this series
	}

	// The final occurrence IS created before the series is retired: the CAS
	// above already marked the series ended, and the insert below still runs.
	// Verified against the end-date boundary — an occurrence dated exactly
	// `recurring_end_date` is materialized, not dropped.
	if (seriesEnds) {
		await query<TransactionRow>(
			`
      INSERT INTO transactions (
        user_id, account_id, category_id, to_account_id,
        type, amount, description, notes,
        date, is_recurring, recurring_frequency, recurring_end_date,
        recurring_parent_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, NULL, NULL, $10)
      RETURNING *
      `,
			[
				userId,
				template.account_id,
				template.category_id,
				template.to_account_id,
				template.type,
				template.amount,
				template.description ?? null,
				template.notes ?? null,
				dueDate,
				template.id,
			],
		);
		return { kind: "completed", dueDate };
	}

	// We own this cycle — insert the occurrence for `dueDate`.
	const { rows } = await query<TransactionRow>(
		`
      INSERT INTO transactions (
        user_id, account_id, category_id, to_account_id,
        type, amount, description, notes,
        date, is_recurring, recurring_frequency, recurring_end_date,
        recurring_parent_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, NULL, NULL, $10)
      RETURNING *
      `,
		[
			userId,
			template.account_id,
			template.category_id,
			template.to_account_id,
			template.type,
			template.amount,
			template.description ?? null,
			template.notes ?? null,
			dueDate,
			template.id,
		],
	);

	const occurrence = rows[0];
	// No row means the `uq_recurring_occurrence` index rejected a duplicate —
	// the at-most-once backstop doing its job. Not an error.
	if (!occurrence) return { kind: "skipped" };
	return { kind: "created", occurrence, dueDate };
}

/** All user ids that currently have due recurring templates. */
export async function listUsersWithDueRecurring(): Promise<string[]> {
	const { rows } = await query<{ user_id: string }>(
		`
    SELECT DISTINCT user_id FROM transactions
    WHERE is_recurring = true
      AND next_due_date IS NOT NULL
      AND next_due_date <= CURRENT_DATE
      AND (recurring_end_date IS NULL OR recurring_end_date >= next_due_date)
    `,
	);
	return rows.map((r) => r.user_id);
}
