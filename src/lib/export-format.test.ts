import { describe, expect, it } from "bun:test";
import { formatExportCurrency } from "./export-format.js";

describe("formatExportCurrency", () => {
	it("asks the formatter to reveal amounts in an export", () => {
		let seen: { reveal?: boolean } | undefined;
		const formatter = (_amount: number, options?: { reveal?: boolean }) => {
			seen = options;
			return "1,234.00";
		};
		expect(formatExportCurrency(1234, formatter)).toBe("1,234.00");
		expect(seen).toEqual({ reveal: true });
	});
});
