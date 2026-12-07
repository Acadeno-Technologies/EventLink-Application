-- AlterEnum
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'marketing';

-- AlterTable events
ALTER TABLE "events"
  ADD COLUMN IF NOT EXISTS "spin_enabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable courses
CREATE TABLE IF NOT EXISTS "courses" (
  "id" UUID NOT NULL,
  "org_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "original_fee" DECIMAL(10,2) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "spin_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "courses_slug_key" ON "courses"("slug");

-- AlterTable registrations
ALTER TABLE "registrations"
  ADD COLUMN IF NOT EXISTS "course_id" UUID,
  ADD COLUMN IF NOT EXISTS "course_name" TEXT;

-- CreateTable spin_campaign_configs
CREATE TABLE IF NOT EXISTS "spin_campaign_configs" (
  "id" UUID NOT NULL,
  "org_id" UUID NOT NULL,
  "event_id" UUID,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "google_sheet_id" TEXT,
  "google_sheet_url" TEXT,
  "google_sheet_error" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "spin_campaign_configs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "spin_campaign_configs_event_id_key" ON "spin_campaign_configs"("event_id");

-- CreateTable spin_discount_options
CREATE TABLE IF NOT EXISTS "spin_discount_options" (
  "id" UUID NOT NULL,
  "org_id" UUID NOT NULL,
  "event_id" UUID,
  "course_id" UUID,
  "label" TEXT NOT NULL,
  "discount_percentage" INTEGER NOT NULL,
  "probability_weight" DECIMAL(6,2) NOT NULL DEFAULT 10,
  "is_enabled" BOOLEAN NOT NULL DEFAULT true,
  "max_winners" INTEGER,
  "color" TEXT,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "spin_discount_options_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "spin_discount_options_event_id_course_id_idx" ON "spin_discount_options"("event_id", "course_id");

-- CreateTable spin_results
CREATE TABLE IF NOT EXISTS "spin_results" (
  "id" UUID NOT NULL,
  "registration_id" UUID NOT NULL,
  "event_id" UUID NOT NULL,
  "user_id" UUID,
  "course_id" UUID,
  "course_name" TEXT NOT NULL,
  "original_course_fee" DECIMAL(10,2) NOT NULL,
  "winning_discount_percentage" INTEGER NOT NULL,
  "discount_amount" DECIMAL(10,2) NOT NULL,
  "final_course_fee" DECIMAL(10,2) NOT NULL,
  "amount_saved" DECIMAL(10,2) NOT NULL,
  "spin_status" TEXT NOT NULL DEFAULT 'completed',
  "spin_timestamp" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "coupon_code" TEXT NOT NULL,
  "offer_status" TEXT NOT NULL DEFAULT 'active',
  "lead_status" TEXT NOT NULL DEFAULT 'New',
  "assigned_executive" TEXT,
  "last_contacted_date" DATE,
  "next_followup_date" DATE,
  "marketing_remarks" TEXT,
  "google_sheet_sync_status" "SheetSyncStatus" NOT NULL DEFAULT 'PENDING',
  "google_sheet_synced_at" TIMESTAMPTZ,
  "google_sheet_error" TEXT,
  CONSTRAINT "spin_results_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "spin_results_registration_id_key" ON "spin_results"("registration_id");
CREATE UNIQUE INDEX IF NOT EXISTS "spin_results_coupon_code_key" ON "spin_results"("coupon_code");
CREATE INDEX IF NOT EXISTS "spin_results_event_id_idx" ON "spin_results"("event_id");
CREATE INDEX IF NOT EXISTS "spin_results_course_id_idx" ON "spin_results"("course_id");
CREATE INDEX IF NOT EXISTS "spin_results_lead_status_idx" ON "spin_results"("lead_status");
CREATE INDEX IF NOT EXISTS "spin_results_google_sheet_sync_status_idx" ON "spin_results"("google_sheet_sync_status");
