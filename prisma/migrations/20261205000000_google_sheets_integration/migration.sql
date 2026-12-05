-- CreateEnum
CREATE TYPE "SheetSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED');

-- AlterTable events
ALTER TABLE "events"
  ADD COLUMN IF NOT EXISTS "college_name" TEXT,
  ADD COLUMN IF NOT EXISTS "department" TEXT,
  ADD COLUMN IF NOT EXISTS "category" TEXT,
  ADD COLUMN IF NOT EXISTS "registration_status" TEXT NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS "google_sheet_id" TEXT,
  ADD COLUMN IF NOT EXISTS "google_sheet_url" TEXT,
  ADD COLUMN IF NOT EXISTS "google_sheet_error" TEXT;

-- AlterTable registrations
ALTER TABLE "registrations"
  ADD COLUMN IF NOT EXISTS "student_name" TEXT,
  ADD COLUMN IF NOT EXISTS "email" TEXT,
  ADD COLUMN IF NOT EXISTS "normalized_email" TEXT,
  ADD COLUMN IF NOT EXISTS "phone_number" TEXT,
  ADD COLUMN IF NOT EXISTS "college_name" TEXT,
  ADD COLUMN IF NOT EXISTS "department" TEXT,
  ADD COLUMN IF NOT EXISTS "academic_year" TEXT,
  ADD COLUMN IF NOT EXISTS "google_sheet_sync_status" "SheetSyncStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "google_sheet_synced_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "google_sheet_error" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registrations_google_sheet_sync_status_idx" ON "registrations"("google_sheet_sync_status");

-- CreateIndex (Unique constraint per event + normalized email)
CREATE UNIQUE INDEX IF NOT EXISTS "registrations_event_id_normalized_email_key" ON "registrations"("event_id", "normalized_email");
