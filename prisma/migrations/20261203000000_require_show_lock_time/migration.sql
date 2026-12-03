-- Give any show without a stored lock time the default: 7 PM in the venue's
-- timezone (Eastern when the timezone is unknown, matching
-- getTimezoneForLocation's default). The inner AT TIME ZONE reads the local
-- 7 PM as venue time; the outer one stores it as UTC, like Prisma does.
UPDATE "Show"
SET "lockTime" = ((("showDate"::date + TIME '19:00') AT TIME ZONE COALESCE("timezone", 'America/New_York')) AT TIME ZONE 'UTC')
WHERE "lockTime" IS NULL;

-- AlterTable
ALTER TABLE "Show" ALTER COLUMN "lockTime" SET NOT NULL;
