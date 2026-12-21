-- AlterTable: RecurringTransaction -> modelo de gastos padrões mensais
-- Decisão: dados de recorrência legados em produção podem ser ignorados.

DROP INDEX IF EXISTS "RecurringTransaction_userId_isActive_nextDate_deletedAt_idx";

ALTER TABLE "RecurringTransaction"
  DROP COLUMN IF EXISTS "frequency",
  DROP COLUMN IF EXISTS "endDate",
  DROP COLUMN IF EXISTS "nextDate",
  ADD COLUMN "durationMonths" INTEGER;

CREATE INDEX "RecurringTransaction_userId_isActive_deletedAt_idx" ON "RecurringTransaction"("userId", "isActive", "deletedAt");

DROP TYPE IF EXISTS "RecurrenceFrequency";
