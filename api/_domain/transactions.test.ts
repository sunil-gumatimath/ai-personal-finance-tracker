import { describe, expect, test } from "bun:test";
import {
	assertPositiveAmount,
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
} from "./transactions";
import { ValidationError } from "../_errors/AppError";

describe("transaction domain validation", () => {
	test("accepts valid transaction create input", () => {
		expect(() =>
			validateCreateTransactionInput({
				type: "expense",
				amount: 12.34,
			}),
		).not.toThrow();
	});

	test("rejects invalid transaction type", () => {
		expect(() =>
			validateCreateTransactionInput({
				type: "refund",
				amount: 12.34,
			}),
		).toThrow(ValidationError);
	});

	test("rejects non-positive and non-finite amounts", () => {
		expect(() => assertPositiveAmount(0)).toThrow(ValidationError);
		expect(() => assertPositiveAmount(-1)).toThrow(ValidationError);
		expect(() => assertPositiveAmount(Number.NaN)).toThrow(ValidationError);
	});

	test("validates UUID parameters", () => {
		expect(() =>
			assertUuid("550e8400-e29b-41d4-a716-446655440000", "transaction ID"),
		).not.toThrow();
		expect(() => assertUuid("not-a-uuid", "transaction ID")).toThrow(
			ValidationError,
		);
	});

	test("normalizes transaction list limits", () => {
		expect(normalizeTransactionLimit("25")).toBe(25);
		expect(normalizeTransactionLimit("1000")).toBe(1000);
		expect(normalizeTransactionLimit(undefined)).toBeNull();
		expect(() => normalizeTransactionLimit("0")).toThrow(ValidationError);
		expect(() => normalizeTransactionLimit("1001")).toThrow(ValidationError);
		expect(() => normalizeTransactionLimit("abc")).toThrow(ValidationError);
		expect(() => normalizeTransactionLimit("12.5")).toThrow(ValidationError);
	});

	test("rejects invalid since date filters", () => {
		expect(() =>
			validateListTransactionsOptions({ since: "2026-07-07" }),
		).not.toThrow();
		expect(() =>
			validateListTransactionsOptions({ since: "07/07/2026" }),
		).toThrow(ValidationError);
		// Shape-only validation used to accept these; Postgres then raised
		// "invalid input syntax for type date" as an opaque 500.
		for (const impossible of [
			"2026-02-31",
			"2026-13-01",
			"2026-00-00",
			"2026-04-31",
		]) {
			expect(() =>
				validateListTransactionsOptions({ since: impossible }),
			).toThrow(ValidationError);
		}
	});
	test("validates the until date filter and the window order", () => {
		expect(() =>
			validateListTransactionsOptions({ until: "2026-07-07" }),
		).not.toThrow();
		for (const impossible of ["2026-02-31", "07/07/2026", "2026-13-01"]) {
			expect(() =>
				validateListTransactionsOptions({ until: impossible }),
			).toThrow(ValidationError);
		}
		expect(() =>
			validateListTransactionsOptions({
				since: "2026-09-01",
				until: "2026-08-01",
			}),
		).toThrow(ValidationError);
	});
});

describe("computeNextDueDate", () => {
	test("advances daily/weekly/yearly by fixed intervals", () => {
		expect(computeNextDueDate("2026-01-15", "daily")).toBe("2026-01-16");
		expect(computeNextDueDate("2026-01-15", "weekly")).toBe("2026-01-22");
		expect(computeNextDueDate("2024-02-29", "yearly")).toBe("2025-02-28");
	});

	test("monthly keeps the day of month", () => {
		expect(computeNextDueDate("2026-01-15", "monthly")).toBe("2026-02-15");
		expect(computeNextDueDate("2026-03-31", "monthly")).toBe("2026-04-30");
		expect(computeNextDueDate("2026-01-31", "monthly")).toBe("2026-02-28");
	});

	test("monthly preserves the anchor day across short months", () => {
		const feb = computeNextDueDate("2026-01-31", "monthly", "2026-01-31");
		expect(feb).toBe("2026-02-28");
		const mar = computeNextDueDate(feb, "monthly", "2026-01-31");
		expect(mar).toBe("2026-03-31");
	});

	test("yearly preserves Feb 29 anchor across leap years", () => {
		expect(computeNextDueDate("2024-02-29", "yearly", "2024-02-29")).toBe(
			"2025-02-28",
		);
		expect(computeNextDueDate("2027-02-28", "yearly", "2024-02-29")).toBe(
			"2028-02-29",
		);
	});

	test("rejects malformed dates", () => {
		expect(() => computeNextDueDate("not-a-date", "monthly")).toThrow(
			ValidationError,
		);
		expect(() => computeNextDueDate("2026-02-30", "monthly")).not.toThrow();
	});
});

describe("sanitizeRecurringInput", () => {
	test("computes next_due_date for a new recurring transaction", () => {
		const out = sanitizeRecurringInput({
			type: "expense",
			amount: 12,
			date: "2026-01-15",
			is_recurring: true,
			recurring_frequency: "monthly",
		});
		expect(out.next_due_date).toBe("2026-02-15");
		expect(out.recurring_frequency).toBe("monthly");
	});

	test("strips server-owned fields from client input", () => {
		const out = sanitizeRecurringInput({
			type: "expense",
			amount: 12,
			date: "2026-01-15",
			is_recurring: true,
			recurring_frequency: "monthly",
			next_due_date: "1999-01-01",
			recurring_parent_id: "forged-id",
		});
		expect(out.next_due_date).toBe("2026-02-15");
		expect(out.recurring_parent_id).toBeUndefined();
	});

	test("clears schedule when the recurring flag is turned off", () => {
		const out = sanitizeRecurringInput(
			{ is_recurring: false, recurring_frequency: "weekly" },
			{ is_recurring: true, date: "2026-01-01" },
		);
		expect(out.is_recurring).toBe(false);
		expect(out.recurring_frequency).toBeNull();
		expect(out.recurring_end_date).toBeNull();
		expect(out.next_due_date).toBeNull();
	});

	test("never rewinds an already-advanced series on partial updates", () => {
		const out = sanitizeRecurringInput(
			{ description: "edited" },
			{
				is_recurring: true,
				recurring_frequency: "weekly",
				date: "2026-01-15",
				next_due_date: "2026-05-15",
			},
		);
		expect(out.recurring_frequency).toBe("weekly");
		expect(out.next_due_date).toBe("2026-05-15");
	});

	test("restarts next_due_date past today when frequency changes", () => {
		const out = sanitizeRecurringInput(
			{ recurring_frequency: "weekly" },
			{
				is_recurring: true,
				recurring_frequency: "monthly",
				date: "2026-01-31",
				next_due_date: "2099-05-31",
			},
		);
		const now = new Date();
		const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
		expect(out.recurring_frequency).toBe("weekly");
		expect(typeof out.next_due_date).toBe("string");
		expect(String(out.next_due_date) > today).toBe(true);
		expect(String(out.next_due_date) < "2099-05-31").toBe(true);
	});

	test("requires a valid frequency when recurring", () => {
		expect(() =>
			sanitizeRecurringInput({
				type: "expense",
				amount: 12,
				date: "2026-01-15",
				is_recurring: true,
				recurring_frequency: "fortnightly",
			}),
		).toThrow(ValidationError);
	});

	test("validates the end date format and range", () => {
		expect(() =>
			sanitizeRecurringInput({
				type: "expense",
				amount: 12,
				date: "2026-01-15",
				is_recurring: true,
				recurring_frequency: "monthly",
				recurring_end_date: "01/2027",
			}),
		).toThrow(ValidationError);
		expect(() =>
			sanitizeRecurringInput({
				type: "expense",
				amount: 12,
				date: "2026-01-15",
				is_recurring: true,
				recurring_frequency: "monthly",
				recurring_end_date: "2025-12-01",
			}),
		).toThrow(ValidationError);
		expect(() =>
			sanitizeRecurringInput({
				type: "expense",
				amount: 12,
				date: "2026-01-15",
				is_recurring: true,
				recurring_frequency: "monthly",
				recurring_end_date: "2026-06-30",
			}),
		).not.toThrow();
	});

	test("normalizes offset, search, sort, and type filters", () => {
		expect(normalizeTransactionOffset(undefined)).toBe(0);
		expect(normalizeTransactionOffset("50")).toBe(50);
		expect(() => normalizeTransactionOffset("-1")).toThrow(ValidationError);

		expect(normalizeTransactionSearch("  coffee  ")).toBe("coffee");
		expect(normalizeTransactionSearch("   ")).toBeUndefined();

		expect(normalizeTransactionTypeFilter("all")).toBeUndefined();
		expect(normalizeTransactionTypeFilter("expense")).toBe("expense");
		expect(() => normalizeTransactionTypeFilter("refund")).toThrow(
			ValidationError,
		);

		expect(normalizeTransactionSort(undefined, undefined)).toEqual({
			sortField: "date",
			sortDir: "desc",
		});
		expect(normalizeTransactionSort("amount", "asc")).toEqual({
			sortField: "amount",
			sortDir: "asc",
		});
		expect(() => normalizeTransactionSort("hack", "asc")).toThrow(
			ValidationError,
		);
	});

	test("validates bulk IDs, CSV import payloads, and duplicate fingerprints", () => {
		const id1 = "550e8400-e29b-41d4-a716-446655440000";
		const id2 = "550e8400-e29b-41d4-a716-446655440001";
		expect(validateBulkTransactionIds([id1, id1, id2])).toEqual([id1, id2]);
		expect(() => validateBulkTransactionIds([])).toThrow(ValidationError);
		expect(() => validateBulkTransactionIds(["bad"])).toThrow(ValidationError);

		const parsed = validateImportTransactionsInput({
			account_id: id1,
			rows: [
				{
					date: "2026-12-01",
					description: "  Coffee  Shop ",
					amount: 4.5,
					type: "expense",
				},
			],
		});
		expect(parsed.skipDuplicates).toBe(true);
		expect(parsed.rows[0]?.description).toBe("Coffee  Shop");

		expect(
			transactionImportFingerprint({
				date: "2026-12-01T00:00:00Z",
				type: "expense",
				amount: "4.5",
				description: "  coffee   shop ",
			}),
		).toBe("2026-12-01|expense|4.50|coffee shop");
	});
});
