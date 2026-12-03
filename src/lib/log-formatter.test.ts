import { describe, expect, it } from "bun:test";
import {
	formatMetadata,
	formatResource,
	formatTimestamp,
	type FormatOptions,
} from "./log-formatter";

// Build the timestamp from LOCAL components so the expected date is stable
// regardless of the runner's timezone: `formatTimestamp` parses an ISO string
// and formats it in local time.
const TIMESTAMP = new Date(2026, 8, 26, 10, 30).toISOString();

describe("formatTimestamp date format preference", () => {
	it("honours dd/MM/yyyy in the absolute and relative forms", () => {
		const opts: FormatOptions = { dateFormat: "dd/MM/yyyy", locale: "en-US" };
		const result = formatTimestamp(TIMESTAMP, opts);
		expect(result.absolute.startsWith("26/9/2026,")).toBe(true);
		expect(result.relative).toBe("26/9/2026");
	});

	it("honours yyyy-MM-dd", () => {
		const result = formatTimestamp(TIMESTAMP, {
			dateFormat: "yyyy-MM-dd",
			locale: "en-US",
		});
		expect(result.absolute.startsWith("2026-09-26,")).toBe(true);
		expect(result.relative).toBe("2026-09-26");
	});

	it("honours MM/dd/yyyy", () => {
		const result = formatTimestamp(TIMESTAMP, {
			dateFormat: "MM/dd/yyyy",
			locale: "en-US",
		});
		expect(result.absolute.startsWith("9/26/2026,")).toBe(true);
		expect(result.relative).toBe("9/26/2026");
	});

	it("produces a different date for each supported pattern", () => {
		const render = (dateFormat: string) =>
			formatTimestamp(TIMESTAMP, { dateFormat, locale: "en-US" }).relative;
		const outputs = ["dd/MM/yyyy", "yyyy-MM-dd", "MM/dd/yyyy"].map(render);
		expect(new Set(outputs).size).toBe(3);
	});
});

describe("null-safe log formatting", () => {
	it("handles null or blank resources safely", () => {
		expect(formatResource(null)).toEqual({
			type: "Unknown resource",
			id: "",
			short: "Unknown resource",
		});
		expect(formatResource("   ")).toEqual({
			type: "Unknown resource",
			id: "",
			short: "Unknown resource",
		});
	});

	it("handles null or undefined metadata safely", () => {
		expect(formatMetadata(null)).toEqual([]);
		expect(formatMetadata(undefined)).toEqual([]);
	});
});
