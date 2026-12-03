import { describe, expect, test } from "bun:test";
import { getPeriodStartDate } from "./ai-digest.routes.js";

describe("getPeriodStartDate", () => {
	test("custom period without startDate uses a stable week key instead of a rolling start", () => {
		const wed = new Date(2026, 11, 2); // Wed 2026-12-02
		const thu = new Date(2026, 11, 3); // Thu 2026-12-03
		expect(getPeriodStartDate("custom", undefined, undefined, wed)).toBe(
			"2026-11-30",
		);
		expect(getPeriodStartDate("custom", undefined, undefined, thu)).toBe(
			"2026-11-30",
		);
	});

	test("custom period honors an explicit startDate verbatim", () => {
		expect(
			getPeriodStartDate("custom", "2026-10-15", undefined, new Date(2026, 11, 3)),
		).toBe("2026-10-15");
	});

	test("custom period without startDate anchors to explicit endDate week", () => {
		expect(
			getPeriodStartDate("custom", undefined, "2026-11-18", new Date(2026, 11, 3)),
		).toBe("2026-11-16");
	});

	test("week, month, and year periods use their canonical start dates", () => {
		const thu = new Date(2026, 11, 3); // 2026-12-03
		expect(getPeriodStartDate("week", undefined, undefined, thu)).toBe("2026-11-30");
		expect(getPeriodStartDate("month", undefined, undefined, thu)).toBe("2026-12-01");
		expect(getPeriodStartDate("year", undefined, undefined, thu)).toBe("2026-01-01");
	});
});
