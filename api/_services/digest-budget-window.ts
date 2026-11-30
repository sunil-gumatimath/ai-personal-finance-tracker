/**
 * SQL fragment for the digest's budget spend window. Kept in its own module
 * so the week-start rule can be unit-tested without importing the service's
 * process-global DB/AI mocks.
 */
export function digestBudgetWindowExpression(): string {
	return `CASE b.period
             WHEN 'weekly'  THEN GREATEST(COALESCE(b.start_date, '1970-01-01'::date), DATE_TRUNC('week', CURRENT_DATE) - INTERVAL '1 day')
             WHEN 'monthly' THEN GREATEST(COALESCE(b.start_date, '1970-01-01'::date), DATE_TRUNC('month', CURRENT_DATE))
             ELSE GREATEST(COALESCE(b.start_date, '1970-01-01'::date), DATE_TRUNC('year', CURRENT_DATE))
           END`;
}
