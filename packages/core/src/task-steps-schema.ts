import { z } from "zod";

export const SendTaskMessageRequestSchema = z.strictObject({
  text: z.string().trim().min(1),
});
