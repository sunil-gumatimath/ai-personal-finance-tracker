import { query } from "../_repositories/db.js";
import { buildInsertQuery, buildUpdateQuery } from "../_repositories/_query-builder.js";
import type {
  TransactionSortDir,
  TransactionSortField,
  TransactionType,
} from "../_domain/transactions.js";

export type TransactionRow = Record<string, unknown> & {
  id: string;
  type?: string;
  amount?: number | string;
  description?: string | null;
};

export type ListTransactionsParams = {
  userId: string;
  since?: string;
  until?: string;
  limit?: number | null;
  offset?: number;
  type?: TransactionType;
  q?: string;
  categoryId?: string;
  accountId?: string;
  sortField?: TransactionSortField;
  sortDir?: TransactionSortDir;
};

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function resolveOrderBy(
  sortField: TransactionSortField = "date",
  sortDir: TransactionSortDir = "desc",
): string {
  const dir = sortDir === "asc" ? "ASC" : "DESC";
  switch (sortField) {
    case "amount":
      return `t.amount ${dir}, t.date DESC, t.id DESC`;
    case "description":
      return `LOWER(COALESCE(t.description, '')) ${dir}, t.date DESC, t.id DESC`;
    case "category":
      return `LOWER(COALESCE(c.name, '')) ${dir}, t.date DESC, t.id DESC`;
    case "date":
    default:
      return `t.date ${dir}, t.id ${dir}`;
  }
}

export async function findTransactionById(userId: string, id: string) {
  const { rows } = await query<TransactionRow>(
    "SELECT * FROM transactions WHERE id = $1 AND user_id = $2",
    [id, userId],
  );
  return rows[0] || null;
}

function buildTransactionWhereClause({
  userId,
  since,
  until,
  type,
  q,
  categoryId,
  accountId,
}: Omit<ListTransactionsParams, "limit" | "offset" | "sortField" | "sortDir">) {
  const whereParts = ["t.user_id = $1"];
  const params: unknown[] = [userId];

  if (since) {
    params.push(since);
    whereParts.push(`t.date >= $${params.length}`);
  }
  if (until) {
    params.push(until);
    whereParts.push(`t.date <= $${params.length}`);
  }
  if (type) {
    params.push(type);
    whereParts.push(`t.type = $${params.length}`);
  }
  if (categoryId) {
    params.push(categoryId);
    whereParts.push(`t.category_id = $${params.length}`);
  }
  if (accountId) {
    params.push(accountId);
    whereParts.push(`(t.account_id = $${params.length} OR t.to_account_id = $${params.length})`);
  }
  if (q) {
    params.push(`%${escapeLikePattern(q)}%`);
    const p = `$${params.length}`;
    whereParts.push(
      `(COALESCE(t.description, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(c.name, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(a.name, '') ILIKE ${p} ESCAPE '\\' OR CAST(t.amount AS TEXT) ILIKE ${p} ESCAPE '\\')`,
    );
  }

  return { whereClause: whereParts.join(" AND "), params };
}

export async function countTransactions(
  filters: Omit<ListTransactionsParams, "limit" | "offset" | "sortField" | "sortDir">,
): Promise<number> {
  const { whereClause, params } = buildTransactionWhereClause(filters);
  const { rows } = await query<{ count: string | number }>(
    `
    SELECT COUNT(*)::int AS count
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.user_id = t.user_id
    LEFT JOIN accounts a ON t.account_id = a.id AND a.user_id = t.user_id
    WHERE ${whereClause}
    `,
    params,
  );
  return Number(rows[0]?.count ?? 0) || 0;
}

export async function listTransactions({
  userId,
  since,
  until,
  limit,
  offset = 0,
  type,
  q,
  categoryId,
  accountId,
  sortField = "date",
  sortDir = "desc",
}: ListTransactionsParams) {
  const { whereClause, params } = buildTransactionWhereClause({
    userId,
    since,
    until,
    type,
    q,
    categoryId,
    accountId,
  });

  const limitClause = limit ? `LIMIT $${params.length + 1}` : "";
  if (limit) params.push(limit);

  const offsetClause = offset > 0 ? `OFFSET $${params.length + 1}` : "";
  if (offset > 0) params.push(offset);

  const orderBy = resolveOrderBy(sortField, sortDir);

  const { rows } = await query<TransactionRow & { total_count?: number }>(
    `
    SELECT
      t.*,
      row_to_json(c.*) as category,
      row_to_json(a.*) as account,
      row_to_json(ta.*) as to_account,
      -- Total matching rows BEFORE the limit, so the client can tell a
      -- genuinely complete set from a truncated one. Without it the Reports
      -- page had to infer truncation from the row count, which is wrong at
      -- the boundary: a user with exactly 1000 transactions saw a truncation
      -- warning for a set that was not truncated.
      COUNT(*) OVER () as total_count
    FROM transactions t
    LEFT JOIN categories c ON t.category_id = c.id AND c.user_id = t.user_id
    LEFT JOIN accounts a ON t.account_id = a.id AND a.user_id = t.user_id
    LEFT JOIN accounts ta ON t.to_account_id = ta.id AND ta.user_id = t.user_id
    WHERE ${whereClause}
    -- The trailing ", t.id DESC" is a TIEBREAKER, not decoration.
    --
    -- Combined with a LIMIT, ordering by date alone makes WHICH rows survive
    -- the cut non-deterministic: transactions sharing a date can come back in
    -- any order. Reports requests limit: 1000, so a user with 1,050
    -- transactions could get an arbitrary subset of one day's rows -- and the
    -- September totals, category breakdown, trend chart and exported PDF would
    -- all change on reload with no way for the client to detect it.
    ORDER BY ${orderBy}
    ${limitClause}
    ${offsetClause}
    `,
    params,
  );

  return rows;
}

export type MonthlySummaryRow = {
  month: string;
  income: string | number;
  expenses: string | number;
  count: number;
};

export type CategorySummaryRow = {
  category_id: string | null;
  name: string;
  color: string | null;
  amount: string | number;
  count: number;
};

export async function summarizeTransactions({
  userId,
  since,
  until,
}: {
  userId: string;
  since?: string;
  until?: string;
}) {
  const whereParts = ["t.user_id = $1"];
  const params: unknown[] = [userId];

  if (since) {
    params.push(since);
    whereParts.push(`t.date >= $${params.length}`);
  }
  if (until) {
    params.push(until);
    whereParts.push(`t.date <= $${params.length}`);
  }

  const whereClause = whereParts.join(" AND ");

  const [monthlyResult, categoriesResult] = await Promise.all([
    query<MonthlySummaryRow>(
      `
      SELECT
        to_char(t.date, 'YYYY-MM') AS month,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS expenses,
        COUNT(*)::int AS count
      FROM transactions t
      WHERE ${whereClause}
      GROUP BY to_char(t.date, 'YYYY-MM')
      ORDER BY month ASC
      `,
      params,
    ),
    query<CategorySummaryRow>(
      `
      SELECT
        t.category_id,
        COALESCE(c.name, 'Uncategorized') AS name,
        c.color AS color,
        COALESCE(SUM(t.amount), 0) AS amount,
        COUNT(*)::int AS count
      FROM transactions t
      LEFT JOIN categories c ON t.category_id = c.id AND c.user_id = t.user_id
      WHERE ${whereClause} AND t.type = 'expense'
      GROUP BY t.category_id, c.name, c.color
      ORDER BY amount DESC
      `,
      params,
    ),
  ]);

  return {
    monthly: monthlyResult.rows,
    categories: categoriesResult.rows,
  };
}

export async function createTransaction(userId: string, data: Record<string, unknown>) {
  const queryData = buildInsertQuery("transactions", data, { user_id: userId });
  const { rows } = await query<TransactionRow>(queryData.text, queryData.values);
  return rows[0] || null;
}

export async function updateTransaction(
  userId: string,
  id: string,
  data: Record<string, unknown>,
) {
  const queryData = buildUpdateQuery(
    "transactions",
    data,
    "id = $1 AND user_id = $2",
    [id, userId],
  );

  if (!queryData) return null;

  const { rows } = await query<TransactionRow>(queryData.text, queryData.values);
  return rows[0] || null;
}

export async function deleteTransaction(userId: string, id: string) {
  await query("DELETE FROM transactions WHERE id = $1 AND user_id = $2", [id, userId]);
}

export async function findTransactionsByIds(userId: string, ids: string[]) {
  const { rows } = await query<{ id: string; type: string }>(
    "SELECT id, type FROM transactions WHERE user_id = $1 AND id = ANY($2::uuid[])",
    [userId, ids],
  );
  return rows;
}

export async function bulkDeleteTransactions(userId: string, ids: string[]): Promise<number> {
  const { rowCount } = await query(
    "DELETE FROM transactions WHERE user_id = $1 AND id = ANY($2::uuid[])",
    [userId, ids],
  );
  return rowCount;
}

export async function bulkCategorizeTransactions(
  userId: string,
  ids: string[],
  categoryId: string | null,
  expectedType?: string,
): Promise<number> {
  if (categoryId && expectedType) {
    const { rowCount } = await query(
      "UPDATE transactions SET category_id = $3 WHERE user_id = $1 AND id = ANY($2::uuid[]) AND type = $4",
      [userId, ids, categoryId, expectedType],
    );
    return rowCount;
  }
  const { rowCount } = await query(
    "UPDATE transactions SET category_id = $3 WHERE user_id = $1 AND id = ANY($2::uuid[])",
    [userId, ids, categoryId],
  );
  return rowCount;
}

export async function findExistingTransactionsInWindow(
  userId: string,
  accountId: string,
  since: string,
  until: string,
) {
  const { rows } = await query<{
    date: string;
    type: string;
    amount: string | number;
    description: string | null;
  }>(
    `
    SELECT
      to_char(date, 'YYYY-MM-DD') AS date,
      type,
      amount,
      description
    FROM transactions
    WHERE user_id = $1
      AND account_id = $2
      AND date >= $3
      AND date <= $4
    `,
    [userId, accountId, since, until],
  );
  return rows;
}

export async function batchInsertTransactions(
  userId: string,
  accountId: string,
  rows: Array<{
    date: string;
    description: string;
    amount: number;
    type: "income" | "expense";
    category_id: string | null;
  }>,
): Promise<TransactionRow[]> {
  if (rows.length === 0) return [];
  const params: unknown[] = [userId, accountId];
  const valueTuples: string[] = [];

  for (const row of rows) {
    const base = params.length;
    params.push(
      row.category_id,
      row.type,
      row.amount,
      row.description || null,
      row.date,
    );
    valueTuples.push(
      `($1, $2, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, false)`,
    );
  }

  const { rows: inserted } = await query<TransactionRow>(
    `
    INSERT INTO transactions (
      user_id,
      account_id,
      category_id,
      type,
      amount,
      description,
      date,
      is_recurring
    )
    VALUES ${valueTuples.join(", ")}
    RETURNING *
    `,
    params,
  );
  return inserted;
}
