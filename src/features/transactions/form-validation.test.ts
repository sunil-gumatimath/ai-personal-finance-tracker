import { describe, expect, it } from "bun:test";
import { transactionSubmitError } from "./form-validation.js";

const base = {
	type: "expense",
	amount: "10",
	account_id: "acct-1",
	to_account_id: "",
};

describe("transactionSubmitError", () => {
	it("returns null for a valid form", () => {
		expect(transactionSubmitError(base)).toBeNull();
	});

	it("names the missing account instead of failing silently", () => {
		expect(
			transactionSubmitError({
				...base,
				account_id: "",
				// No active accounts: resetForm() leaves the select blank.
			}),
		).toBe("Select an account");
	});

	it("rejects non-positive amounts", () => {
		expect(transactionSubmitError({ ...base, amount: "0" })).toBe(
			"Enter an amount greater than 0",
		);
		expect(transactionSubmitError({ ...base, amount: "abc" })).toBe(
			"Enter an amount greater than 0",
		);
	});

	it("requires a destination for transfers", () => {
		expect(
			transactionSubmitError({ ...base, type: "transfer", to_account_id: "" }),
		).toBe("Select a destination account");
	});
});
