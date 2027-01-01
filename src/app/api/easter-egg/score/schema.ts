import { z } from "zod"
import { MAX_JAM_SECONDS, SONGS_PER_SET } from "@/lib/jam-game"

/** One finished set of Stretch the Jam, in jam seconds. */
export const submitScoreSchema = z
  .object({
    score: z
      .number()
      .int()
      .min(0)
      .max(MAX_JAM_SECONDS * SONGS_PER_SET),
    longestJam: z.number().int().min(0).max(MAX_JAM_SECONDS),
  })
  .refine((set) => set.longestJam <= set.score, {
    message: "The longest jam can't be longer than the whole set",
  })
