-- ====================================================================
-- MIGRATION 009: Correct the debt `current_balance` trigger
--
-- Fixes a regression introduced by migration 006.
--
-- 006 rebuilt `update_debt_balance_on_payment` to recompute the balance
-- from `SUM(principal_amount)`, but stored `LEAST(original, SUM(principal))`
-- — the amount PAID — into a column the entire app reads as the amount
-- REMAINING:
--
--   * `getProgress` (`src/lib/debt-calculations.ts`) computes
--     `paid = original - current_balance`, so a stored paid-figure made
--     progress read backwards.
--   * `DebtCard` renders `{current_balance} remaining` and treats
--     `current_balance === 0` as paid-off.
--   * The payoff calculator uses it as outstanding principal.
--   * The overpayment pre-check in `debts.service` compares the payment
--     against it.
--
-- Net effect: the first principal payment on any debt flipped it to
-- "nearly paid off". Migration 002's original decrementing trigger had
-- the right semantics; this restores them via the recompute-from-history
-- form (symmetric across INSERT/UPDATE/DELETE) with the correct
-- `original - paid` remainder.
--
-- Idempotent: `CREATE OR REPLACE FUNCTION` + guarded trigger recreate.
-- Zero `debt_payments` rows existed when this was written, so no
-- backfill of already-corrupted balances is required; the recompute is
-- derived from payment history on the next touch regardless.
-- ====================================================================

CREATE OR REPLACE FUNCTION update_debt_balance_on_payment()
RETURNS TRIGGER AS $$
DECLARE
  v_debt_id UUID;
  v_original NUMERIC;
  v_total NUMERIC;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.debt_id IS DISTINCT FROM NEW.debt_id THEN
    SELECT original_amount INTO v_original FROM debts WHERE id = OLD.debt_id;
    SELECT COALESCE(SUM(p.principal_amount), 0) INTO v_total
      FROM debt_payments p
     WHERE p.debt_id = OLD.debt_id;
    IF v_original IS NOT NULL THEN
      UPDATE debts
         SET current_balance = GREATEST(0, v_original - v_total)
       WHERE id = OLD.debt_id;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_debt_id := NEW.debt_id;
  ELSIF TG_OP = 'UPDATE' THEN
    v_debt_id := NEW.debt_id;
  ELSE
    v_debt_id := OLD.debt_id;
  END IF;

  SELECT original_amount INTO v_original FROM debts WHERE id = v_debt_id;

  -- The row change is already visible here (AFTER trigger), so a single
  -- recompute handles all three operations symmetrically.
  SELECT COALESCE(SUM(p.principal_amount), 0) INTO v_total
    FROM debt_payments p
   WHERE p.debt_id = v_debt_id;

  -- Refuse overpayments loudly rather than silently clamping to 0.
  IF v_total > v_original THEN
    RAISE EXCEPTION
      'debt payment would bring total principal % above original amount % on debt %',
      v_total, v_original, v_debt_id;
  END IF;

  -- current_balance = REMAINING principal, floored at 0. See header.
  UPDATE debts
     SET current_balance = GREATEST(0, v_original - v_total)
   WHERE id = v_debt_id;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- The function body is what changed; the trigger definition itself is
-- unchanged, but recreate it guarded so this file is safe to re-run.
DROP TRIGGER IF EXISTS trigger_update_debt_balance ON debt_payments;
CREATE TRIGGER trigger_update_debt_balance
  AFTER INSERT OR UPDATE OR DELETE ON debt_payments
  FOR EACH ROW EXECUTE FUNCTION update_debt_balance_on_payment();
