import { z } from "zod";

export const SendTaskMessageRequestSchema = z
  .strictObject({
    text: z.string().trim().min(1).max(20_000).optional(),
    key: z
      .string()
      .regex(/^([1-9]|Enter|Escape|y|n)$/)
      .optional(),
  })
  .refine((body) => body.text !== undefined || body.key !== undefined, {
    message: "Provide text or a menu choice key",
  });
