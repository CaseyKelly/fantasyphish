-- Scores for Stretch the Jam, the hidden game that replaces Donut Catch.
-- "EasterEggScore" (Donut Catch) is left in place here because the build
-- that's still live reads it while this one deploys. Nothing in this build
-- does, so a later migration can drop it.
CREATE TABLE "JamScore" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "longestJam" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JamScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JamScore_userId_key" ON "JamScore"("userId");

-- CreateIndex
CREATE INDEX "JamScore_score_idx" ON "JamScore"("score");

-- AddForeignKey
ALTER TABLE "JamScore" ADD CONSTRAINT "JamScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
