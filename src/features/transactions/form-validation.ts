export interface TransactionSubmitInput {
	type: string;
	amount: string;
	account_id: string;
	to_account_id: string;
}

/**
 * Defensive submit guard shared by the page and its tests. Field-level
 * validation lives in TransactionDialog; this ensures a bad form never
 * reaches the API — and, unlike the old bare `return`, says why.
 */
export function transactionSubmitError(
	formData: TransactionSubmitInput,
): string | null {
	if (!formData.account_id) return "Select an account";
	const amount = Number.parseFloat(formData.amount);
	if (!Number.isFinite(amount) || amount <= 0) {
		return "Enter an amount greater than 0";
	}
	if (formData.type === "transfer" && !formData.to_account_id) {
		return "Select a destination account";
	}
	return null;
}
