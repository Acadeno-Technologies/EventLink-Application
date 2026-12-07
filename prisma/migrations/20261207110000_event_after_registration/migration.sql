-- AlterTable events: persist after_registration behavior and redirect_url
ALTER TABLE "events"
  ADD COLUMN IF NOT EXISTS "after_registration" TEXT NOT NULL DEFAULT 'ticket',
  ADD COLUMN IF NOT EXISTS "redirect_url" TEXT;
