import { describe, expect, test } from "bun:test";
import {
	detectCsvColumns,
	mapCsvRowsForImport,
	parseCsvAmount,
	parseCsvDate,
	parseCsvText,
} from "./csv-import";
import type { Category } from "@/types";

const SAMPLE_CATEGORIES: Category[] = [
	{
		id: "cat-groceries",
		user_id: "u1",
		name: "Groceries",
		type: "expense",
		color: "#10b981",
		icon: "shopping-cart",
		parent_id: null,
		created_at: "2026-01-01",
	},
	{
		id: "cat-salary",
		user_id: "u1",
		name: "Salary",
		type: "income",
		color: "#3b82f6",
		icon: "wallet",
		parent_id: null,
		created_at: "2026-01-01",
	},
];

describe("parseCsvText", () => {
	test("handles UTF-8 BOM, CRLF, quoted commas, and escaped quotes", () => {
		const raw =
			'\uFEFFDate,Description,Amount\r\n2026-12-01,"Coffee, ""Espresso""",-4.50\r\n2026-12-02,Payroll,2500.00\r\n';
		const parsed = parseCsvText(raw);
		expect(parsed.headers).toEqual(["Date", "Description", "Amount"]);
		expect(parsed.rows).toEqual([
			["2026-12-01", 'Coffee, "Espresso"', "-4.50"],
			["2026-12-02", "Payroll", "2500.00"],
		]);
	});
});

describe("detectCsvColumns", () => {
	test("detects common bank export column names", () => {
		const cols = detectCsvColumns([
			"Posted Date",
			"Merchant Memo",
			"Category",
			"Type",
			"Amount",
		]);
		expect(cols).toEqual({
			dateCol: 0,
			descriptionCol: 1,
			amountCol: 4,
			creditCol: null,
			typeCol: 3,
			categoryCol: 2,
		});
	});
});

describe("parseCsvDate and parseCsvAmount", () => {
	test("parses ISO, US, and unambiguous DMY dates and rejects impossible dates", () => {
		expect(parseCsvDate("2026-12-15")).toBe("2026-12-15");
		expect(parseCsvDate("12/15/2026")).toBe("2026-12-15");
		expect(parseCsvDate("25/12/2026")).toBe("2026-12-25");
		expect(parseCsvDate("2026-02-30")).toBeNull();
	});

	test("parses currency symbols, commas, and accounting parentheses", () => {
		expect(parseCsvAmount("$1,234.50")).toBe(1234.5);
		expect(parseCsvAmount("(89.10)")).toBe(-89.1);
		expect(parseCsvAmount("-45.25")).toBe(-45.25);
		expect(parseCsvAmount("0.00")).toBeNull();
		expect(parseCsvAmount("abc")).toBeNull();
	});
});

describe("mapCsvRowsForImport", () => {
	test("maps valid rows, matches categories by name+type, and counts invalid rows", () => {
		const res = mapCsvRowsForImport({
			rows: [
				["2026-12-01", "Whole Foods", "-54.20", "Groceries"],
				["2026-12-02", "Acme Corp", "3000", "Salary"],
				["bad-date", "Broken", "10", ""],
			],
			mapping: {
				dateCol: 0,
				descriptionCol: 1,
				amountCol: 2,
				typeCol: null,
				categoryCol: 3,
			},
			categories: SAMPLE_CATEGORIES,
		});

		expect(res.invalidCount).toBe(1);
		expect(res.valid).toEqual([
			{
				date: "2026-12-01",
				description: "Whole Foods",
				amount: 54.2,
				type: "expense",
				category_id: "cat-groceries",
			},
			{
				date: "2026-12-02",
				description: "Acme Corp",
				amount: 3000,
				type: "income",
				category_id: "cat-salary",
			},
		]);
	});

	test("supports all-expense mode for credit card statements with positive amounts", () => {
		const res = mapCsvRowsForImport({
			rows: [["2026-12-03", "Uber", "19.80"]],
			mapping: {
				dateCol: 0,
				descriptionCol: 1,
				amountCol: 2,
				typeCol: null,
				categoryCol: null,
			},
			categories: [],
			positiveMode: "all-expense",
		});

		expect(res.valid[0]?.type).toBe("expense");
		expect(res.valid[0]?.amount).toBe(19.8);
	});

	test("supports DD/MM/YYYY date order, dual debit/credit columns, and EU/DR/CR amounts", () => {
		const detected = detectCsvColumns(["Date", "Narration", "Debit", "Credit"]);
		expect(detected.amountCol).toBe(2);
		expect(detected.creditCol).toBe(3);

		const res = mapCsvRowsForImport({
			rows: [
				["05/03/2026", "Rent", "1.234,50", ""],
				["06/03/2026", "Refund", "", "INR 500.00 CR"],
			],
			mapping: detected,
			categories: [],
			dateOrder: "dmy",
		});

		expect(res.invalidCount).toBe(0);
		expect(res.valid).toEqual([
			{
				date: "2026-03-05",
				description: "Rent",
				amount: 1234.5,
				type: "expense",
				category_id: null,
			},
			{
				date: "2026-03-06",
				description: "Refund",
				amount: 500,
				type: "income",
				category_id: null,
			},
		]);
	});
});
