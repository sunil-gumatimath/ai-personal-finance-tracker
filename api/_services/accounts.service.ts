import type { ApiRequest } from "../_utils/types.js";
import { NotFoundError, ValidationError } from "../_errors/AppError.js";
import { assertUuid } from "../_domain/common.js";
import {
  validateCreateAccountInput,
  validateReconcileAccountInput,
  validateUpdateAccountInput,
} from "../_domain/accounts.js";
import { logEvent } from "./audit-log.service.js";
import {
  countLinkedTransactions,
  createAccount,
  deleteAccount,
  findAccountById,
  listAccounts,
  updateAccount,
} from "../_repositories/accounts.repository.js";
import { createTransaction } from "../_repositories/transactions.repository.js";

export async function listUserAccounts(userId: string) {
  return await listAccounts(userId);
}

export async function getLinkedTransactionCount(userId: string, accountId: string) {
  assertUuid(accountId, "account ID");
  return await countLinkedTransactions(userId, accountId);
}

export async function createUserAccount(
  req: ApiRequest,
  userId: string,
  data: Record<string, unknown>,
) {
  validateCreateAccountInput(data);
  // `balance` is accepted here as an OPENING balance — creating an account that
  // already exists in the real world legitimately needs one. It is rejected on
  // UPDATE (see `updateUserAccount`) because after the row exists the
  // `update_account_balance` trigger owns the value, and a manual correction
  // would be silently overwritten by the next transaction.
  const account = await createAccount(userId, data);
  if (!account) throw new Error("Account creation failed");

  await logEvent(req, {
    action: "ACCOUNT_CREATED",
    resource: `accounts/${account.id}`,
    newValue: JSON.stringify(account),
    severity: "info",
    status: "success",
    metadata: { name: account.name, type: account.type },
  });

  return account;
}

export async function updateUserAccount(
  req: ApiRequest,
  userId: string,
  id: string,
  data: Record<string, unknown>,
) {
  assertUuid(id, "account ID");
  validateUpdateAccountInput(data);
  const oldAccount = await findAccountById(userId, id);
  if (!oldAccount) throw new NotFoundError("Account not found");

  // Reject a balance correction outright rather than letting the query builder
  // drop it silently. `balance` is trigger-owned, so accepting the write would
  // look like it succeeded and then be overwritten by the next transaction —
  // the worst outcome, because the user believes the correction stuck.
  if (data.balance !== undefined) {
    throw new ValidationError(
      "Balance is calculated from transactions and cannot be edited directly",
    );
  }

  const account = await updateAccount(userId, id, data);
  if (!account) throw new ValidationError("No valid fields to update");

  await logEvent(req, {
    action: "ACCOUNT_EDITED",
    resource: `accounts/${id}`,
    oldValue: JSON.stringify(oldAccount),
    newValue: JSON.stringify(account),
    severity: "info",
    status: "success",
    metadata: {
      oldBalance: oldAccount.balance,
      newBalance: account.balance,
      name: account.name,
    },
  });

  return account;
}

export async function deleteUserAccount(
  req: ApiRequest,
  userId: string,
  id: string,
  cascade: boolean,
) {
  assertUuid(id, "account ID");
  const oldAccount = await findAccountById(userId, id);
  if (!oldAccount) throw new NotFoundError("Account not found");

  // A non-cascade delete of an account that still has transactions used to hit
  // `transactions.account_id ON DELETE RESTRICT` and surface as a raw
  // foreign-key-violation 500. Pre-check and turn it into a 400 that tells the
  // caller to use cascade. (The web UI derives `cascade` from the linked count,
  // so this only guards direct API use — but a 500 is never the right answer.)
  if (!cascade) {
    const linked = await countLinkedTransactions(userId, id);
    if (linked > 0) {
      throw new ValidationError(
        `Account has ${linked} linked transaction${linked === 1 ? "" : "s"}. Delete with cascade=1 to remove them too.`,
      );
    }
  }

  try {
    await deleteAccount(userId, id, cascade);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    const message = error instanceof Error ? error.message : String(error);
    if (code === "23503" || /violates foreign key constraint/i.test(message)) {
      throw new ValidationError(
        "Account has linked transactions. Delete with cascade=1 to remove them too.",
      );
    }
    throw error;
  }

  await logEvent(req, {
    action: "ACCOUNT_DELETED",
    resource: `accounts/${id}`,
    oldValue: JSON.stringify(oldAccount),
    severity: "warning",
    status: "success",
    metadata: {
      name: oldAccount.name,
      type: oldAccount.type,
      balance: oldAccount.balance,
      cascade,
    },
  });
}

function formatTodayLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function reconcileUserAccount(
  req: ApiRequest,
  userId: string,
  id: string,
  data: Record<string, unknown>,
) {
  assertUuid(id, "account ID");
  validateReconcileAccountInput(data);

  const account = await findAccountById(userId, id);
  if (!account) throw new NotFoundError("Account not found");
  if (account.is_active === false) {
    throw new ValidationError(
      "Archived accounts cannot be reconciled. Reactivate the account first.",
    );
  }

  const currentBalance = Number(account.balance) || 0;
  const targetBalance = Number(data.targetBalance);
  const difference = Math.round((targetBalance - currentBalance) * 100) / 100;

  if (Math.abs(difference) < 0.005) {
    return {
      account,
      adjustmentTransaction: null,
      difference: 0,
    };
  }

  const type = difference > 0 ? "income" : "expense";
  const amount = Math.abs(difference);
  const date =
    typeof data.date === "string" && data.date.trim()
      ? data.date.trim()
      : formatTodayLocal();
  const description =
    typeof data.description === "string" && data.description.trim()
      ? data.description.trim()
      : "Balance reconciliation";

  const adjustmentTransaction = await createTransaction(userId, {
    account_id: id,
    category_id: null,
    to_account_id: null,
    type,
    amount,
    description,
    date,
    is_recurring: false,
  });

  if (!adjustmentTransaction) {
    throw new Error("Failed to create reconciliation transaction");
  }

  const updatedAccount = (await findAccountById(userId, id)) ?? {
    ...account,
    balance: targetBalance,
  };

  await logEvent(req, {
    action: "ACCOUNT_RECONCILED",
    resource: `accounts/${id}`,
    oldValue: JSON.stringify({ balance: currentBalance }),
    newValue: JSON.stringify({
      balance: updatedAccount.balance,
      adjustmentTransactionId: adjustmentTransaction.id,
    }),
    severity: "info",
    status: "success",
    metadata: {
      name: account.name,
      previousBalance: currentBalance,
      targetBalance,
      difference,
    },
  });

  return {
    account: updatedAccount,
    adjustmentTransaction,
    difference,
  };
}
