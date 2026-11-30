export interface PaymentFormData {
	amount: string;
	principal_amount: string;
	interest_amount: string;
	payment_date: string;
	notes: string;
}

/**
 * A fresh form for a given debt. Opening another debt's payment dialog must
 * never inherit principal/interest/date/notes typed for a previous one.
 */
export function emptyPaymentForm(minimumPayment: unknown): PaymentFormData {
	const now = new Date();
	const paymentDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	return {
		amount: minimumPayment === undefined || minimumPayment === null ? "" : String(minimumPayment),
		principal_amount: "",
		interest_amount: "",
		payment_date: paymentDate,
		notes: "",
	};
}
