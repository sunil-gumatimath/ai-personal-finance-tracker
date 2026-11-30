import { ValidationError } from "../_errors/AppError.js";
import {
  assertEnum,
  assertIsoDateString,
  assertNumberInRange,
  assertOptionalBoundedString,
  assertPositiveNumber,
  assertRequiredString,
  MAX_MONEY_AMOUNT,
} from "./common.js";

const DEBT_TYPES = [
  "mortgage",
  "car_loan",
  "student_loan",
  "personal_loan",
  "credit_card",
  "medical",
  "other",
] as const;

function assertAmount(value: unknown, message: string) {
  assertNumberInRange(value, 0.01, MAX_MONEY_AMOUNT, message);
}

/** Non-negative optional amount (principal portions, minimum payments…). */
function assertNonNegativeAmount(value: unknown, message: string) {
  if (value === undefined || value === null) return;
  assertNumberInRange(value, 0, MAX_MONEY_AMOUNT, message);
}

/**
 * Create must satisfy every `NOT NULL` column that has no default
 * (migration 002): `name`, `type`, `original_amount`, `current_balance`,
 * `interest_rate`, `minimum_payment`. Validating only `name` +
 * `original_amount` let an omission (or a junk `type` / out-of-range
 * `interest_rate`) reach Postgres and surface as an opaque
 * not_null_violation / CHECK 500 instead of a 400 the client can act on.
 *
 * `current_balance` is the amount REMAINING and is eventually owned by the
 * `update_debt_balance_on_payment` trigger, but on CREATE it is the
 * user-supplied opening balance, so it is required here and range-checked
 * (the trigger only supersedes it once a payment exists).
 */
export function validateCreateDebtInput(data: Record<string, unknown>) {
  assertRequiredString(data.name, "Debt name is required");
  assertEnum(data.type, DEBT_TYPES, "Valid debt type is required");
  assertPositiveNumber(data.original_amount, "Valid original amount is required");
  assertNumberInRange(
    data.current_balance,
    0,
    MAX_MONEY_AMOUNT,
    "Current balance must be a non-negative number",
  );
  assertNumberInRange(
    data.interest_rate,
    0,
    100,
    "Interest rate must be between 0 and 100",
  );
  // NOT NULL, no default — required, unlike the optional-update variant.
  assertNumberInRange(
    data.minimum_payment,
    0,
    MAX_MONEY_AMOUNT,
    "Minimum payment must be a non-negative number",
  );
}

export function validateUpdateDebtInput(data: Record<string, unknown>) {
  if ("name" in data) assertRequiredString(data.name, "Debt name is required");
  if ("type" in data && data.type !== undefined) {
    assertEnum(data.type, DEBT_TYPES, "Valid debt type is required");
  }
  if ("original_amount" in data && data.original_amount !== undefined) {
    assertAmount(
      data.original_amount,
      "Valid original amount is required",
    );
  }
  if ("current_balance" in data && data.current_balance !== undefined) {
    assertNumberInRange(
      data.current_balance,
      0,
      MAX_MONEY_AMOUNT,
      "Current balance must be a non-negative number",
    );
  }
  if ("interest_rate" in data && data.interest_rate !== undefined) {
    assertNumberInRange(
      data.interest_rate,
      0,
      100,
      "Interest rate must be between 0 and 100",
    );
  }
  if ("minimum_payment" in data && data.minimum_payment !== undefined) {
    assertNonNegativeAmount(
      data.minimum_payment,
      "Minimum payment must be a non-negative number",
    );
  }
  if ("due_day" in data && data.due_day !== undefined && data.due_day !== null) {
    assertNumberInRange(
      data.due_day,
      1,
      31,
      "Due day must be between 1 and 31",
    );
  }
  if ("start_date" in data) {
    assertIsoDateString(data.start_date, "Invalid start date format. Use YYYY-MM-DD");
  }
  if ("end_date" in data) {
    assertIsoDateString(data.end_date, "Invalid end date format. Use YYYY-MM-DD");
  }
  if ("lender" in data) {
    assertOptionalBoundedString(
      data.lender,
      100,
      "Lender must be at most 100 characters",
    );
  }
  if ("notes" in data) {
    assertOptionalBoundedString(
      data.notes,
      2000,
      "Notes must be at most 2000 characters",
    );
  }
  if ("color" in data) {
    assertOptionalBoundedString(data.color, 32, "Invalid color value");
  }
  if ("icon" in data) {
    assertOptionalBoundedString(data.icon, 64, "Invalid icon value");
  }
  if ("is_active" in data && typeof data.is_active !== "boolean") {
    throw new ValidationError("is_active must be a boolean");
  }
}

/**
 * Payment amounts must line up with the DB CHECKs: amount > 0, principal and
 * interest each >= 0, and principal + interest <= total amount.
 *
 * `principal_amount` is resolved here rather than left to the column's
 * `NOT NULL DEFAULT 0`. That default was a silent money bug: the overpayment
 * pre-check in `debts.service` treats an omitted principal as the full
 * `amount`, so the request validated cleanly — but the row stored 0, and since
 * migration 006 derives `debts.current_balance` from `SUM(principal_amount)`,
 * **the debt balance simply never moved**. Resolving the value in the domain
 * means validation and persistence can no longer disagree about what an
 * omission means.
 */
export function resolveDebtPaymentPrincipal(data: Record<string, unknown>): number {
  const raw = data.principal_amount;
  if (raw === undefined || raw === null || raw === "") {
    const amount = Number(data.amount);
    const interest = Number(data.interest_amount ?? 0);
    return Number.isFinite(amount) ? Math.max(0, amount - (Number.isFinite(interest) ? interest : 0)) : 0;
  }
  return Number(raw);
}

export function validateCreateDebtPaymentInput(data: Record<string, unknown>) {
  assertRequiredString(data.debt_id, "Debt ID is required");
  assertAmount(data.amount, "Valid payment amount is required");

  const principal = data.principal_amount;
  const interest = data.interest_amount;
  if (principal !== undefined && principal !== null) {
    assertNonNegativeAmount(
      principal,
      "Principal amount must be a non-negative number",
    );
  }
  if (interest !== undefined && interest !== null) {
    assertNonNegativeAmount(
      interest,
      "Interest amount must be a non-negative number",
    );
  }
  // The sum check has to consider the *resolved* parts, not just the ones the
  // client happened to send. Previously, sending only `amount` skipped the
  // check entirely and relied on the DB CHECK to raise a 500.
  const resolvedPrincipal = resolveDebtPaymentPrincipal(data);
  const resolvedInterest =
    interest === undefined || interest === null ? 0 : Number(interest);
  if (
    Number.isFinite(resolvedPrincipal) &&
    Number.isFinite(resolvedInterest) &&
    resolvedPrincipal + resolvedInterest > (data.amount as number)
  ) {
    throw new ValidationError(
      "Principal plus interest cannot exceed the payment amount",
    );
  }

  if ("payment_date" in data && data.payment_date !== undefined && data.payment_date !== null) {
    assertIsoDateString(
      data.payment_date,
      "Invalid payment date format. Use YYYY-MM-DD",
    );
  }
  if ("notes" in data) {
    assertOptionalBoundedString(
      data.notes,
      500,
      "Notes must be at most 500 characters",
    );
  }
}
