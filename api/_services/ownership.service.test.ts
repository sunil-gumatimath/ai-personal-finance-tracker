import { describe, expect, test } from "bun:test";
import { ValidationError } from "../_errors/AppError.js";
import { assertAccountUsable, shouldRequireActiveAccount } from "./ownership.service.js";

describe("assertAccountUsable", () => {
	test("rejects an archived account", () => {
		expect(() => assertAccountUsable({ id: "a", is_active: false })).toThrow(
			ValidationError,
		);
	});

	test("passes through an active account", () => {
		expect(assertAccountUsable({ id: "a", is_active: true })).toEqual({
			id: "a",
			is_active: true,
		});
	});
});

describe("shouldRequireActiveAccount", () => {
	test("always requires active accounts on create", () => {
		expect(shouldRequireActiveAccount("account_id", { account_id: "a" })).toBe(true);
		expect(shouldRequireActiveAccount("to_account_id", { to_account_id: "b" })).toBe(true);
	});

	test("allows editing historical transactions when the archived account is unchanged", () => {
		const existing = { id: "tx-1", type: "expense", account_id: "archived-1", to_account_id: null };
		expect(shouldRequireActiveAccount("account_id", { description: "edited" }, existing)).toBe(false);
		expect(shouldRequireActiveAccount("account_id", { account_id: "archived-1" }, existing)).toBe(false);
	});

	test("requires active accounts when changing account references or switching to transfer", () => {
		const existingExpense = { id: "tx-1", type: "expense", account_id: "a", to_account_id: null };
		expect(shouldRequireActiveAccount("account_id", { account_id: "b" }, existingExpense)).toBe(true);
		expect(
			shouldRequireActiveAccount(
				"to_account_id",
				{ type: "transfer", to_account_id: "b" },
				existingExpense,
			),
		).toBe(true);

		const existingTransfer = { id: "tx-2", type: "transfer", account_id: "a", to_account_id: "b" };
		expect(shouldRequireActiveAccount("to_account_id", { amount: 50 }, existingTransfer)).toBe(false);
		expect(shouldRequireActiveAccount("to_account_id", { to_account_id: "c" }, existingTransfer)).toBe(true);
	});
});
