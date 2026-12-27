ALTER TYPE "ConfirmationStatus" ADD VALUE 'APPROVED';
ALTER TYPE "ConfirmationStatus" ADD VALUE 'HIGH_VALUE_APPROVED';

ALTER TABLE "order_confirmations"
  ADD COLUMN "approved_at" TIMESTAMP(3),
  ADD COLUMN "approved_total_paise" INTEGER,
  ADD COLUMN "high_value_approved_at" TIMESTAMP(3),
  ADD COLUMN "high_value_approved_total_paise" INTEGER;
