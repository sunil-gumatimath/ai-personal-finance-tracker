import {
  assertIsoDateString,
  assertMoneyAmount,
  assertNumberInRange,
  assertOptionalBoundedString,
  assertRequiredString,
  MAX_MONEY_AMOUNT,
} from "./common.js";

/**
 * Create validates the required fields plus any optional ones the client may
 * send. `current_amount` and `deadline` are nullable/ defaulted in the schema,
 * but a *present* junk value (negative current_amount, a non-calendar
 * deadline) used to reach Postgres and surface as a 500 instead of a 400.
 */
export function validateCreateGoalInput(data: Record<string, unknown>) {
  assertRequiredString(data.name, "Goal name is required");
  assertMoneyAmount(data.target_amount, "Valid target amount is required");
  if (data.current_amount !== undefined && data.current_amount !== null) {
    assertNumberInRange(
      data.current_amount,
      0,
      MAX_MONEY_AMOUNT,
      "Current amount must be a finite non-negative number",
    );
  }
  // The goal form sends `deadline: ''` when unset; treat it as absent rather
  // than rejecting a legitimate empty value as a malformed date.
  if (data.deadline !== undefined && data.deadline !== null && data.deadline !== "") {
    assertIsoDateString(data.deadline, "Invalid deadline format. Use YYYY-MM-DD");
  }
  if (data.color !== undefined) {
    assertOptionalBoundedString(data.color, 32, "Invalid color value");
  }
  if (data.icon !== undefined) {
    assertOptionalBoundedString(data.icon, 64, "Invalid icon value");
  }
}

/**
 * Partial update semantics: only validate the keys that are present, but
 * validate those strictly so bad values never reach Postgres.
 */
export function validateUpdateGoalInput(data: Record<string, unknown>) {
  if ("name" in data) assertRequiredString(data.name, "Goal name is required");
  if ("target_amount" in data && data.target_amount !== undefined) {
    assertNumberInRange(
      data.target_amount,
      0.01,
      MAX_MONEY_AMOUNT,
      "Valid target amount is required",
    );
  }
  if ("current_amount" in data && data.current_amount !== undefined) {
    assertNumberInRange(
      data.current_amount,
      0,
      MAX_MONEY_AMOUNT,
      "Current amount must be a finite non-negative number",
    );
  }
  if ("deadline" in data && data.deadline !== "") {
    assertIsoDateString(data.deadline, "Invalid deadline format. Use YYYY-MM-DD");
  }
  if ("color" in data) {
    assertOptionalBoundedString(data.color, 32, "Invalid color value");
  }
  if ("icon" in data) {
    assertOptionalBoundedString(data.icon, 64, "Invalid icon value");
  }
}
