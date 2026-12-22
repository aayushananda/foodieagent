-- Omission on evaluator profiles means no profile cap. Existing values, including
-- zero, are preserved. Password accounts still require an explicit budget.
ALTER TABLE principals ALTER COLUMN budget_paise DROP NOT NULL;
ALTER TABLE principals ADD CONSTRAINT account_budget_required
  CHECK (email IS NULL OR budget_paise IS NOT NULL);
