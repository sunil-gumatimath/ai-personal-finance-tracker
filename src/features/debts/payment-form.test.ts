import { describe, expect, it } from "bun:test";
import { emptyPaymentForm } from "./payment-form.js";

describe("emptyPaymentForm", () => {
	it("starts every debt's payment form from the same blank slate", () => {
		const form = emptyPaymentForm(75.5);
		expect(form.amount).toBe("75.5");
		expect(form.principal_amount).toBe("");
		expect(form.interest_amount).toBe("");
		expect(form.notes).toBe("");
		expect(form.payment_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});
