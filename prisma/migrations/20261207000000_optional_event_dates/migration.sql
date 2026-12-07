-- AlterTable events: allow events to be created without start_date / end_date
ALTER TABLE "events"
  ALTER COLUMN "start_date" DROP NOT NULL,
  ALTER COLUMN "end_date" DROP NOT NULL;
