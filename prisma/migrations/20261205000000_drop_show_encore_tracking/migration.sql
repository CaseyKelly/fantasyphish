-- Replaced by "lastSongAt" in 20261204000000_add_show_last_song_at. The
-- previous deploy removed both fields from the Prisma schema, so no running
-- build selects them any more.
ALTER TABLE "Show" DROP COLUMN "encoreStartedAt",
DROP COLUMN "lastEncoreCount";
