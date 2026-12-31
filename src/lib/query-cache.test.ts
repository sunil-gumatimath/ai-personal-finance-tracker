import { afterEach, describe, expect, test } from "bun:test";
import {
	isCacheableGetPath,
	prefixesInvalidatedByMutation,
	queryCache,
} from "./query-cache";

describe("queryCache", () => {
	afterEach(() => {
		queryCache.clear();
	});

	test("returns cached value before TTL expires and drops it after", () => {
		queryCache.set("/api/accounts", { accounts: [1] }, 5_000, 1_000);
		expect(queryCache.get<unknown>("/api/accounts", 5_999)).toEqual({ accounts: [1] });
		expect(queryCache.get<unknown>("/api/accounts", 6_000)).toBeUndefined();
	});

	test("invalidates matching key prefixes without clearing unrelated keys", () => {
		queryCache.set("/api/transactions?limit=25", { transactions: [] }, 10_000, 1_000);
		queryCache.set("/api/transactions?action=summary", { totals: {} }, 10_000, 1_000);
		queryCache.set("/api/goals", { goals: [] }, 10_000, 1_000);

		queryCache.invalidate("/api/transactions");
		expect(queryCache.get("/api/transactions?limit=25", 2_000)).toBeUndefined();
		expect(queryCache.get("/api/transactions?action=summary", 2_000)).toBeUndefined();
		expect(queryCache.get<unknown>("/api/goals", 2_000)).toEqual({ goals: [] });
	});

	test("identifies cacheable GET paths vs uncached auth/log endpoints", () => {
		expect(isCacheableGetPath("/api/accounts")).toBe(true);
		expect(isCacheableGetPath("/api/transactions?limit=25")).toBe(true);
		expect(isCacheableGetPath("/api/auth?action=me")).toBe(false);
		expect(isCacheableGetPath("/api/system-logs")).toBe(false);
	});

	test("maps mutation paths to invalidated prefixes", () => {
		expect(prefixesInvalidatedByMutation("/api/auth?action=logout")).toBeNull();
		expect(prefixesInvalidatedByMutation("/api/transactions")).toEqual([
			"/api/transactions",
			"/api/accounts",
			"/api/budgets",
			"/api/ai/",
		]);
		expect(prefixesInvalidatedByMutation("/api/accounts?id=1")).toEqual([
			"/api/accounts",
			"/api/transactions",
			"/api/budgets",
			"/api/ai/",
		]);
		expect(prefixesInvalidatedByMutation("/api/budgets")).toEqual([
			"/api/budgets",
			"/api/ai/",
		]);
	});

	test("drops stale writes when cache version changed mid-flight", () => {
		const startVersion = queryCache.version;
		queryCache.invalidate("/api/transactions");
		queryCache.set("/api/transactions", { stale: true }, 10_000, 1_000, startVersion);
		expect(queryCache.get("/api/transactions", 2_000)).toBeUndefined();
	});
});
