export type CurrencyFormatter = (
	amount: number,
	options?: { reveal?: boolean },
) => string;

/**
 * Currency formatter for exported files. The on-screen formatter masks
 * amounts when Hide Balances is on; exporting a report for yourself is the
 * deliberate-reveal case, so the export must always ask for real numbers.
 */
export function formatExportCurrency(
	amount: number,
	format: CurrencyFormatter,
): string {
	return format(amount, { reveal: true });
}
