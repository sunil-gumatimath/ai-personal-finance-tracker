import { describe, expect, test } from "bun:test";
import {
	getBudgetWindow,
	isDateInBudgetWindow,
	validateUpdateBudgetInput,
} from "./budgets";
import { validateCreateDebtPaymentInput } from "./debts";
import { validateCreateGoalInput, validateUpdateGoalInput } from "./goals";
import { sanitizeRecurringInput } from "./transactions";
import { ValidationError } from "../_errors/AppError";

describe("end-to-end audit regressions", () => {
	test("budgets handle JS Date instances returned by Neon HTTP driver", () => {
		const now = new Date(2026, 7, 15); // 2026-08-15
		const win = getBudgetWindow(
			{
				period: "monthly",
				start_date: new Date(2026, 7, 1) as unknown as string,
				end_date: new Date(2026, 7, 31) as unknown as string,
			},
			now,
		);
		expect(win).toEqual({ start: "2026-08-01", end: "2026-08-15" });
		expect(isDateInBudgetWindow(new Date(2026, 7, 10), win)).toBe(true);
		expect(isDateInBudgetWindow(new Date(2026, 6, 31), win)).toBe(false);

		expect(() =>
			validateUpdateBudgetInput(
				{ end_date: "2026-07-01" },
				{ start_date: new Date(2026, 7, 1) },
			),
		).toThrow(ValidationError);
	});

	test("debt payment accepts exact IEEE-754 sums like 100.1 + 0.2 = 100.3", () => {
		expect(() =>
			validateCreateDebtPaymentInput({
				debt_id: "debt-1",
				amount: 100.3,
				principal_amount: 100.1,
				interest_amount: 0.2,
			}),
		).not.toThrow();
	});

	test("goals enforce cent floor and MAX_MONEY_AMOUNT ceiling", () => {
		expect(() =>
			validateCreateGoalInput({ name: "Test", target_amount: 1e15 }),
		).toThrow(ValidationError);
		expect(() =>
			validateCreateGoalInput({ name: "Test", target_amount: 0.004 }),
		).toThrow(ValidationError);
		expect(() => validateUpdateGoalInput({ deadline: "" })).not.toThrow();
	});

	test("recurring input defaults missing create date to today and enforces stored end date", () => {
		const created = sanitizeRecurringInput({
			type: "expense",
			amount: 25,
			is_recurring: true,
			recurring_frequency: "monthly",
		});
		expect(typeof created.next_due_date).toBe("string");

		expect(() =>
			sanitizeRecurringInput(
				{ date: "2026-10-01" },
				{
					is_recurring: true,
					recurring_frequency: "monthly",
					date: "2026-08-01",
					recurring_end_date: "2026-09-01",
				},
			),
		).toThrow(ValidationError);
	});
});
