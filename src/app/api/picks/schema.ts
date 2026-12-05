import { z } from "zod"
import { picksSchema } from "@/lib/pick-rules"

export const submitPicksSchema = z.object({
  showId: z.string(),
  picks: picksSchema,
})
