/** RFC 4180 field escaping: quote when needed, double internal quotes. */
export function escapeCsvField(
	field: string | number | null | undefined,
): string {
	if (field === null || field === undefined) return "";
	// RFC 4180 escaping alone is not enough for exports: spreadsheet apps
	// evaluate a leading =, +, -, @, tab or CR as a formula. Prefix those
	// string values with an apostrophe so the cell stays text. Numeric inputs
	// are left alone — a number like -5 is data, not a formula.
	const str = String(field);
	const first = str.charAt(0);
	const formulaPrefixes = ["=", "+", "-", "@", "	", "\r"];
	const safe =
		typeof field === "string" && formulaPrefixes.includes(first)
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
