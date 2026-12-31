import type { Category } from "@/types";

export interface ParsedCsvData {
	headers: string[];
	rows: string[][];
}

export interface CsvColumnMapping {
	dateCol: number;
	descriptionCol: number;
	amountCol: number;
	creditCol?: number | null;
	typeCol: number | null;
	categoryCol: number | null;
}

export type CsvDateOrder = "mdy" | "dmy";

export interface MappedImportRow {
	date: string;
	description: string;
	amount: number;
	type: "income" | "expense";
	category_id: string | null;
}

export interface CsvMappingResult {
	valid: MappedImportRow[];
	invalidCount: number;
	errors: string[];
}

/**
 * RFC-4180 CSV parser handling UTF-8 BOM, quoted fields, escaped quotes
 * (`""`), and CRLF/LF line endings.
 */
export function parseCsvText(raw: string): ParsedCsvData {
	const text = raw.replace(/^\uFEFF/, "");
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentField = "";
	let inQuotes = false;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (inQuotes) {
			if (ch === '"') {
				if (text[i + 1] === '"') {
					currentField += '"';
					i++;
				} else {
					inQuotes = false;
				}
			} else {
				currentField += ch;
			}
			continue;
		}

		if (ch === '"') {
			inQuotes = true;
		} else if (ch === ",") {
			currentRow.push(currentField.trim());
			currentField = "";
		} else if (ch === "\r" || ch === "\n") {
			if (ch === "\r" && text[i + 1] === "\n") i++;
			currentRow.push(currentField.trim());
			if (currentRow.some((cell) => cell !== "")) {
				rows.push(currentRow);
			}
			currentRow = [];
			currentField = "";
		} else {
			currentField += ch;
		}
	}

	currentRow.push(currentField.trim());
	if (currentRow.some((cell) => cell !== "")) {
		rows.push(currentRow);
	}

	if (rows.length === 0) {
		return { headers: [], rows: [] };
	}

	const [headers, ...dataRows] = rows;
	return { headers, rows: dataRows };
}

/** Auto-detect sensible default column indices from CSV header names. */
export function detectCsvColumns(headers: string[]): CsvColumnMapping {
	const norm = headers.map((h) => h.trim().toLowerCase());
	const find = (patterns: RegExp[], fallback = -1): number =>
		norm.findIndex((h) => patterns.some((re) => re.test(h))) !== -1
			? norm.findIndex((h) => patterns.some((re) => re.test(h)))
			: fallback;

	const dateCol = find([/\bdate\b/, /posted/, /time/], 0);
	const descriptionCol = find(
		[/desc/, /memo/, /payee/, /merchant/, /narration/, /name/, /title/],
		Math.min(1, Math.max(0, headers.length - 1)),
	);
	const amountCol = find(
		[/\bamount\b/, /\bamt\b/, /value/, /total/, /debit/, /withdraw/],
		Math.min(2, Math.max(0, headers.length - 1)),
	);
	const debitIdx = find([/\bdebit\b/, /withdraw/, /paid\s*out/], -1);
	const creditIdx = find([/\bcredit\b/, /deposit/, /paid\s*in/], -1);
	const useDualAmount = debitIdx >= 0 && creditIdx >= 0 && debitIdx !== creditIdx;
	const typeIdx = find([/\btype\b/, /kind/, /direction/], -1);
	const categoryIdx = find([/categ/, /tag/], -1);

	return {
		dateCol,
		descriptionCol,
		amountCol: useDualAmount ? debitIdx : amountCol,
		creditCol: useDualAmount ? creditIdx : null,
		typeCol: typeIdx >= 0 ? typeIdx : null,
		categoryCol: categoryIdx >= 0 ? categoryIdx : null,
	};
}

function isValidYmd(year: number, month: number, day: number): boolean {
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	const d = new Date(Date.UTC(year, month - 1, day));
	return (
		d.getUTCFullYear() === year &&
		d.getUTCMonth() === month - 1 &&
		d.getUTCDate() === day
	);
}

/**
 * Parse YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, or MM/DD/YYYY.
 * Uses `dateOrder` when both leading numbers are <= 12 (defaults to "mdy"
 * for backwards compatibility with existing callers).
 */
export function parseCsvDate(
	raw: string,
	dateOrder: CsvDateOrder = "mdy",
): string | null {
	const s = raw.trim();
	if (!s) return null;

	const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ].*)?$/.exec(s);
	if (isoMatch) {
		const y = Number(isoMatch[1]);
		const m = Number(isoMatch[2]);
		const d = Number(isoMatch[3]);
		if (!isValidYmd(y, m, d)) return null;
		return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
	}

	const slashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
	if (slashMatch) {
		const a = Number(slashMatch[1]);
		const b = Number(slashMatch[2]);
		const y = Number(slashMatch[3]);
		const [m, d] =
			a > 12 ? [b, a] : b > 12 ? [a, b] : dateOrder === "dmy" ? [b, a] : [a, b];
		if (!isValidYmd(y, m, d)) return null;
		return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
	}

	return null;
}

/**
 * Parse currency strings like "$1,234.50", "INR 1,00,000.00", "1.234,50",
 * "-45.00", "45.00-", "45.00 DR", "45.00 CR", or "(89.10)".
 */
export function parseCsvAmount(raw: string): number | null {
	let s = raw.trim();
	if (!s) return null;

	let negative = false;
	if (s.startsWith("(") && s.endsWith(")")) {
		negative = true;
		s = s.slice(1, -1).trim();
	}
	if (/\bdr\.?$/i.test(s)) {
		negative = true;
		s = s.replace(/\s*\bdr\.?$/i, "").trim();
	} else if (/\bcr\.?$/i.test(s)) {
		s = s.replace(/\s*\bcr\.?$/i, "").trim();
	}
	if (s.endsWith("-")) {
		negative = true;
		s = s.slice(0, -1).trim();
	}
	s = s
		.replace(/^(?:INR|USD|EUR|GBP|JPY)\s*/i, "")
		.replace(/[$€£¥₹\s]/g, "");
	// European decimals: e.g. "1.234,50" -> "1234.50"
	if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) {
		s = s.replace(/\./g, "").replace(",", ".");
	} else if (/^[+-]?\d+,\d{1,2}$/.test(s)) {
		s = s.replace(",", ".");
	} else {
		s = s.replace(/,/g, "");
	}
	if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
	const num = Number.parseFloat(s);
	if (!Number.isFinite(num) || num === 0) return null;
	return negative ? -Math.abs(num) : num;
}

export function mapCsvRowsForImport({
	rows,
	mapping,
	categories,
	defaultExpenseCategoryId = null,
	defaultIncomeCategoryId = null,
	positiveMode = "signed",
	dateOrder = "mdy",
}: {
	rows: string[][];
	mapping: CsvColumnMapping;
	categories: Category[];
	defaultExpenseCategoryId?: string | null;
	defaultIncomeCategoryId?: string | null;
	positiveMode?: "signed" | "all-expense";
	dateOrder?: CsvDateOrder;
}): CsvMappingResult {
	const valid: MappedImportRow[] = [];
	const errors: string[] = [];
	let invalidCount = 0;

	const categoryByNameAndType = new Map<string, string>();
	for (const c of categories) {
		categoryByNameAndType.set(`${c.type}:${c.name.trim().toLowerCase()}`, c.id);
	}

	rows.forEach((row, index) => {
		const rowNum = index + 2; // 1-indexed + header
		const date = parseCsvDate(row[mapping.dateCol] ?? "", dateOrder);
		if (!date) {
			invalidCount++;
			if (errors.length < 5) errors.push(`Row ${rowNum}: invalid date`);
			return;
		}

		let rawAmount: number | null = null;
		let forcedType: "income" | "expense" | null = null;
		if (mapping.creditCol !== undefined && mapping.creditCol !== null) {
			const debitVal = parseCsvAmount(row[mapping.amountCol] ?? "");
			const creditVal = parseCsvAmount(row[mapping.creditCol] ?? "");
			if (debitVal !== null && creditVal === null) {
				rawAmount = -Math.abs(debitVal);
				forcedType = "expense";
			} else if (creditVal !== null && debitVal === null) {
				rawAmount = Math.abs(creditVal);
				forcedType = "income";
			} else if (debitVal !== null && creditVal !== null) {
				rawAmount = creditVal - debitVal;
				if (rawAmount === 0) {
					invalidCount++;
					if (errors.length < 5) errors.push(`Row ${rowNum}: ambiguous debit/credit amount`);
					return;
				}
				forcedType = rawAmount < 0 ? "expense" : "income";
			}
		} else {
			rawAmount = parseCsvAmount(row[mapping.amountCol] ?? "");
		}
		if (rawAmount === null) {
			invalidCount++;
			if (errors.length < 5) errors.push(`Row ${rowNum}: invalid amount`);
			return;
		}

		let type: "income" | "expense" =
			forcedType ??
			(rawAmount < 0
				? "expense"
				: positiveMode === "all-expense"
					? "expense"
					: "income");
		if (mapping.typeCol !== null) {
			const rawType = (row[mapping.typeCol] ?? "").trim().toLowerCase();
			if (rawType === "expense" || rawType === "debit" || rawType === "out") {
				type = "expense";
			} else if (
				rawType === "income" ||
				rawType === "credit" ||
				rawType === "in"
			) {
				type = "income";
			} else if (rawType === "transfer") {
				invalidCount++;
				if (errors.length < 5) {
					errors.push(`Row ${rowNum}: transfer rows are skipped in CSV import`);
				}
				return;
			}
		}

		const description = (row[mapping.descriptionCol] ?? "")
			.trim()
			.slice(0, 500);

		let category_id: string | null = null;
		if (mapping.categoryCol !== null) {
			const catName = (row[mapping.categoryCol] ?? "").trim().toLowerCase();
			if (catName) {
				category_id = categoryByNameAndType.get(`${type}:${catName}`) ?? null;
			}
		}
		if (!category_id) {
			category_id =
				type === "expense" ? defaultExpenseCategoryId : defaultIncomeCategoryId;
		}

		valid.push({
			date,
			description,
			amount: Math.round(Math.abs(rawAmount) * 100) / 100,
			type,
			category_id,
		});
	});

	return { valid, invalidCount, errors };
}
