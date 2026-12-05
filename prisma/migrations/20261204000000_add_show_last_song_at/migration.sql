-- When the setlist last changed. Replaces encoreStartedAt/lastEncoreCount, which
-- stay until a follow-up migration so the previous deploy keeps working while
-- this one builds.
ALTER TABLE "Show" ADD COLUMN "lastSongAt" TIMESTAMP(3);

-- encoreStartedAt was reset on every new encore song, so it is the time of the
-- last song for any show that reached its encore.
UPDATE "Show" SET "lastSongAt" = "encoreStartedAt" WHERE "encoreStartedAt" IS NOT NULL;
