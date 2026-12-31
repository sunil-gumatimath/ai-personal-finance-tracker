/** RFC 4180 field escaping: quote when needed, double internal quotes. */
export function escapeCsvField(
	field: string | number | null | undefined,
): string {
	if (field === null || field === undefined) return "";
	// RFC 4180 escaping alone is not enough for exports: spreadsheet apps
	// evaluate a leading =, +, -, @, tab, CR, or LF as a formula. Prefix those
	// string values with an apostrophe so the cell stays text. Genuine numeric
	// values (including numeric strings like "-50.00" from Postgres DECIMAL)
	// stay unprefixed so spreadsheets keep them numeric.
	const str = String(field);
	const isNumericString = /^-?\d+(?:\.\d+)?$/.test(str);
	const formulaStart = /^[ \t]*[=+\-@\t\r\n]/;
	const safe =
		typeof field === "string" && !isNumericString && formulaStart.test(str)
			? `'${str}`
			: str;
	if (
		safe.includes(",") ||
		safe.includes("\n") ||
		safe.includes("\r") ||
		safe.includes('"')
	) {
		return `"${safe.replace(/"/g, '""')}"`;
	}
	return safe;
}
