import { describe, expect, it } from "bun:test";
import { digestBudgetWindowExpression } from "./digest-budget-window.js";

describe("digest budget window", () => {
	it("uses the same Sunday-start week as getBudgetWindow", () => {
		const sql = digestBudgetWindowExpression();
		// PostgreSQL DATE_TRUNC('week') starts on Monday. The Budgets page
		// uses now.getDate() - now.getDay(), i.e. Sunday.
		expect(sql).toContain("DATE_TRUNC('week', CURRENT_DATE) - INTERVAL '1 day'");
		expect(sql).toContain("WHEN 'weekly'");
	});

	it("leaves the monthly and yearly branches alone", () => {
		const sql = digestBudgetWindowExpression();
		expect(sql).toContain("WHEN 'monthly' THEN GREATEST(");
		expect(sql).toContain("ELSE GREATEST(COALESCE(b.start_date, '1970-01-01'::date), DATE_TRUNC('year', CURRENT_DATE))");
	});
});
