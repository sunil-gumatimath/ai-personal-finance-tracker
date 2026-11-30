import { describe, expect, test } from "bun:test";
import { buildDefaultCategoriesInsertQuery } from "./default-categories-query.js";

describe("buildDefaultCategoriesInsertQuery", () => {
	test("seeding is idempotent when two first-time calls race", () => {
		// Test the statement builder directly: a mock.module registration here
		// would be process-global and collide with other route test files.
		const sql = buildDefaultCategoriesInsertQuery(["user-1"], [
			{ name: "Housing", type: "expense", color: "#ef4444", icon: "home" },
		]);
		// The unique index is (user_id, name). Without ON CONFLICT, two
		// concurrent calls can both pass NOT EXISTS and one gets a 23505.
		expect(sql).toContain("ON CONFLICT (user_id, name) DO NOTHING");
		expect(sql).toContain("WHERE NOT EXISTS");
	});
});
