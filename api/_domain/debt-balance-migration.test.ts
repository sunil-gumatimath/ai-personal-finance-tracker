import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

const MIGRATION = "database/migrations/009_fix_debt_balance_trigger.sql";
const SCHEMA = "database/schema.sql";

describe("debt balance trigger migration", () => {
	it("stores the REMAINING balance, not the amount already paid", () => {
		const sql = readFileSync(MIGRATION, "utf8");
		expect(sql).toContain("current_balance = GREATEST(0, v_original - v_total)");
	});

	it("keeps the schema dump in sync with the migration", () => {
		// `schema.sql` is a Neon console dump and was not regenerated when
		// migration 009 corrected the trigger. Provisioning from it would
		// reinstall the inverted expression.
		const schema = readFileSync(SCHEMA, "utf8");
		expect(schema).toContain("current_balance = GREATEST(0, v_original - v_total)");
		expect(schema).not.toContain("current_balance = LEAST(v_original, GREATEST(0, v_total))");
	});
});
