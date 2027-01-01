-- Donut Catch's scores, replaced by "JamScore" in 20270101000000_add_jam_scores.
-- The previous deploy removed the model from the Prisma schema, so no running
-- build reads this table any more.
DROP TABLE "EasterEggScore";
