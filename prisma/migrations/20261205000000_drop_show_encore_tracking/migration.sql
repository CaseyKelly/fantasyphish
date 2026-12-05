-- Replaced by "lastSongAt" in 20261204000000_add_show_last_song_at. Nothing has
-- read or written these columns since that deploy.
ALTER TABLE "Show" DROP COLUMN "encoreStartedAt",
DROP COLUMN "lastEncoreCount";
