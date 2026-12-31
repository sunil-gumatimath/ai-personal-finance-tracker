import { NotFoundError, ValidationError } from "../_errors/AppError.js";
import { assertUuid } from "../_domain/common.js";
import {
  resolveDebtPaymentPrincipal,
  validateCreateDebtInput,
  validateCreateDebtPaymentInput,
  validateUpdateDebtInput,
} from "../_domain/debts.js";
import {
  assertDebtPaymentReferencesOwned,
  assertOwnedDebt,
} from "./ownership.service.js";
import {
  createDebt,
  createDebtPayment,
  deleteDebt,
  findDebtById,
  listDebtPayments,
  listDebts,
  sumDebtPrincipalPaid,
  updateDebt,
} from "../_repositories/debts.repository.js";

export async function listUserDebts(userId: string) {
  return await listDebts(userId);
}

export async function listUserDebtPayments(userId: string, debtId: string) {
  assertUuid(debtId, "debt ID");
  await assertOwnedDebt(userId, debtId);
  return await listDebtPayments(userId, debtId);
}

export async function createUserDebt(userId: string, data: Record<string, unknown>) {
  validateCreateDebtInput(data);

  const debt = await createDebt(userId, data);
  if (!debt) throw new Error("Debt creation failed");
  return debt;
}

export async function updateUserDebt(userId: string, id: string, data: Record<string, unknown>) {
  assertUuid(id, "debt ID");
  const existing = await findDebtById(userId, id);
  if (!existing) throw new NotFoundError("Debt not found");

  const nextData = { ...data };
  if ("current_balance" in nextData && nextData.current_balance !== undefined) {
    if (Number(nextData.current_balance) !== Number(existing.current_balance)) {
      throw new ValidationError(
        "Current balance is calculated from payments and cannot be edited directly",
      );
    }
    delete nextData.current_balance;
  }

  validateUpdateDebtInput(nextData, existing);

  if ("original_amount" in nextData && nextData.original_amount !== undefined) {
    const paidPrincipal = await sumDebtPrincipalPaid(userId, id);
    const nextOriginal = Number(nextData.original_amount);
    if (Math.round(nextOriginal * 100) < Math.round(paidPrincipal * 100)) {
      throw new ValidationError(
        "Original amount cannot be less than the principal already paid",
      );
    }
    nextData.current_balance = Math.max(
      0,
      Math.round((nextOriginal - paidPrincipal) * 100) / 100,
    );
  }

  const debt = await updateDebt(userId, id, nextData);
  if (!debt) throw new ValidationError("No valid fields to update");
  return debt;
}

export async function deleteUserDebt(userId: string, id: string) {
  assertUuid(id, "debt ID");
  await deleteDebt(userId, id);
}

export async function createUserDebtPayment(
  userId: string,
  data: Record<string, unknown>,
): Promise<{ payment: Record<string, unknown>; debt: Record<string, unknown> }> {
  validateCreateDebtPaymentInput(data);
  await assertDebtPaymentReferencesOwned(userId, data);

  // Resolve the principal ONCE and write it explicitly. The column is
  // `NOT NULL DEFAULT 0`, so an omitted `principal_amount` used to store 0
  // while the overpayment check below assumed the full `amount` — and since
  // the balance trigger derives `debts.current_balance` from
  // `SUM(principal_amount)`, the recorded payment never moved the balance.
  const principal = resolveDebtPaymentPrincipal(data);
  const paymentData: Record<string, unknown> = {
    ...data,
    principal_amount: principal,
  };

  // Friendly pre-check so a routine overpayment is a 400, not the DB
  // trigger's raw exception (500). `current_balance` is the amount REMAINING
  // (recomputed as `original - SUM(principal)` by the trigger), so comparing
  // the new principal against it is the correct overpayment test. The trigger
  // remains the authoritative backstop for races between this read and the insert.
  const existing = await findDebtById(userId, String(data.debt_id));
  if (!existing) throw new NotFoundError("Debt not found");
  if (!Number.isFinite(principal) || principal > Number(existing.current_balance)) {
    throw new ValidationError("Payment principal exceeds remaining balance");
  }

  // Inserts the payment; the balance trigger atomically maintains
  // debts.current_balance. Returns the payment plus the post-payment debt row.
  //
  // If two concurrent payments both pass the read-then-insert pre-check above,
  // the trigger's overpayment guard (migration 006/009) raises instead. Map
  // that raw Postgres exception to the same 400 a routine overpayment gets, so
  // a lost race reads as a validation error rather than a server error.
  try {
    const result = await createDebtPayment(userId, paymentData);
    if (!result) throw new NotFoundError("Debt not found");
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/total principal .* above original amount/i.test(message)) {
      throw new ValidationError("Payment principal exceeds remaining balance");
    }
    throw error;
  }
}
