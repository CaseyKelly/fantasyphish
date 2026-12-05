import { z } from "zod"
import { picksSchema } from "@/lib/submissions"

export const submitPicksSchema = z.object({
  showId: z.string(),
  picks: picksSchema,
})
