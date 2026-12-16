import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).optional();

/** Every field is optional (decided 2026-12-15). */
export const powAtrInputSchema = z.object({
  clientName: text(200),
  state: text(100),
  city: text(100),
  salesPersonName: text(200),
  remarks: text(2000),
});

export const powAtrQuerySchema = z.object({
  search: z.string().trim().optional(),
  /** Only this person's POW ATRs (My ATRs / a team member's history). */
  creatorId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type PowAtrInput = z.infer<typeof powAtrInputSchema>;
export type PowAtrQuery = z.infer<typeof powAtrQuerySchema>;
