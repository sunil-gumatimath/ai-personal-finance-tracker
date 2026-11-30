import { describe, expect, it } from "bun:test";
import { digestBudgetWindowExpression } from "./digest-budget-window.js";

describe("digest budget window", () => {
	it("uses the same Sunday-start week as getBudgetWindow (even on Sundays)", () => {
		const sql = digestBudgetWindowExpression();
		// PostgreSQL DATE_TRUNC('week') is ISO Monday-start, so even subtracting 1 day
		// lands on the PREVIOUS Sunday when CURRENT_DATE is a Sunday.
		expect(sql).toContain("CURRENT_DATE - EXTRACT(DOW FROM CURRENT_DATE)::int");
		expect(sql).not.toContain("DATE_TRUNC('week', CURRENT_DATE)");
		expect(sql).toContain("WHEN 'weekly'");
	});

	it("leaves the monthly and yearly branches alone", () => {
		const sql = digestBudgetWindowExpression();
		expect(sql).toContain("WHEN 'monthly' THEN GREATEST(");
		expect(sql).toContain("ELSE GREATEST(COALESCE(b.start_date, '1970-01-01'::date), DATE_TRUNC('year', CURRENT_DATE))");
	});
});
