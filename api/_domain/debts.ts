import { ValidationError } from "../_errors/AppError.js";
import {
  assertEnum,
  assertIsoDateString,
  assertNumberInRange,
  assertOptionalBoundedString,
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

const REQUIRED_CREATE_FIELDS: ReadonlyArray<[string, string]> = [
  ["name", "Debt name is required"],
  ["type", "Valid debt type is required"],
  ["original_amount", "Valid original amount is required"],
  ["current_balance", "Current balance must be a non-negative number"],
  ["interest_rate", "Interest rate must be between 0 and 100"],
  ["minimum_payment", "Minimum payment must be a non-negative number"],
];

function validateDebtFields(data: Record<string, unknown>) {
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

function toIsoDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 10) : null;
  }
  return null;
}

/** Cross-field invariants the DB CHECKs enforce as raw 500s when skipped. */
function assertDebtCoherence(
  data: Record<string, unknown>,
  existing?: Record<string, unknown>,
) {
  const original =
    "original_amount" in data && data.original_amount !== undefined
      ? data.original_amount
      : existing?.original_amount;
  const current =
    "current_balance" in data && data.current_balance !== undefined
      ? data.current_balance
      : existing?.current_balance;
  if (
    original !== undefined &&
    original !== null &&
    current !== undefined &&
    current !== null &&
    Number(current) > Number(original)
  ) {
    throw new ValidationError(
      "Current balance cannot exceed original amount",
    );
  }

  const start = toIsoDate("start_date" in data ? data.start_date : existing?.start_date);
  const end = toIsoDate("end_date" in data ? data.end_date : existing?.end_date);
  if (start && end && start > end) {
    throw new ValidationError("End date must be on or after start date");
  }
}

/**
 * Create must satisfy every `NOT NULL` column that has no default
 * (migration 002): `name`, `type`, `original_amount`, `current_balance`,
 * `interest_rate`, `minimum_payment`, plus every optional field and
 * cross-field invariant so bad input fails with 400 rather than DB 500.
 */
export function validateCreateDebtInput(data: Record<string, unknown>) {
  for (const [field, message] of REQUIRED_CREATE_FIELDS) {
    if (data[field] === undefined || data[field] === null) {
      throw new ValidationError(message);
    }
  }
  validateDebtFields(data);
  assertDebtCoherence(data);
  if (Number(data.current_balance) < Number(data.original_amount)) {
    throw new ValidationError(
      "Create the debt at its original amount, then record prior payments as a payment entry",
    );
  }
}

export function validateUpdateDebtInput(
  data: Record<string, unknown>,
  existing?: Record<string, unknown>,
) {
  validateDebtFields(data);
  assertDebtCoherence(data, existing);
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
    Math.round(resolvedPrincipal * 100) + Math.round(resolvedInterest * 100) >
      Math.round((data.amount as number) * 100)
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
