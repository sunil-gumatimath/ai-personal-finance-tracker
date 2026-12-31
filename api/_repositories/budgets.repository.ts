import { query } from "../_repositories/db.js";
import { buildInsertQuery, buildUpdateQuery } from "../_repositories/_query-builder.js";

export type BudgetRow = Record<string, unknown> & {
  id: string;
  period: "weekly" | "monthly" | "yearly";
  category_id: string;
};

export async function findBudgetById(userId: string, id: string) {
  const { rows } = await query<BudgetRow>(
    `SELECT b.*,
       to_char(b.start_date, 'YYYY-MM-DD') AS start_date,
       to_char(b.end_date, 'YYYY-MM-DD') AS end_date
     FROM budgets b
     WHERE b.id = $1 AND b.user_id = $2`,
    [id, userId],
  );
  return rows[0] || null;
}

export async function listBudgets(userId: string) {
  const { rows } = await query<BudgetRow>(
    // This query had NO ORDER BY at all, so budget card order was whatever the
    // planner returned and could change between requests. The trailing id
    // tiebreaker makes it stable.
    `
    SELECT b.*,
      to_char(b.start_date, 'YYYY-MM-DD') AS start_date,
      to_char(b.end_date, 'YYYY-MM-DD') AS end_date,
      row_to_json(c.*) as category
    FROM budgets b
    LEFT JOIN categories c ON b.category_id = c.id AND c.user_id = b.user_id
    WHERE b.user_id = $1
    ORDER BY b.created_at ASC, b.id ASC
    `,
    [userId],
  );
  return rows;
}

export async function listExpenseTransactionsSince(userId: string, since: string) {
  const { rows } = await query<{ amount: number; category_id: string; date: string }>(
    `
    SELECT amount, category_id, to_char(date, 'YYYY-MM-DD') AS date
    FROM transactions
    WHERE user_id = $1 AND type = 'expense' AND date >= $2
    `,
    [userId, since],
  );
  return rows;
}

export async function createBudget(userId: string, data: Record<string, unknown>) {
  const queryData = buildInsertQuery("budgets", data, { user_id: userId });
  const { rows } = await query<BudgetRow>(queryData.text, queryData.values);
  return rows[0] || null;
}

export async function updateBudget(userId: string, id: string, data: Record<string, unknown>) {
  const queryData = buildUpdateQuery("budgets", data, "id = $1 AND user_id = $2", [
    id,
    userId,
  ]);
  if (!queryData) return null;
  const { rows } = await query<BudgetRow>(queryData.text, queryData.values);
  return rows[0] || null;
}

export async function deleteBudget(userId: string, id: string) {
  await query("DELETE FROM budgets WHERE id = $1 AND user_id = $2", [id, userId]);
}
