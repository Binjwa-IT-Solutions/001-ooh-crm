import { z } from 'zod';
import { HR_ATR_CATEGORIES } from './hr-atr.model.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date');

export const createHrAtrSchema = z.object({
  date: ymd,
  category: z.enum(HR_ATR_CATEGORIES).default('Daily update'),
  title: z.string().trim().min(1, 'Enter what you did').max(150),
  details: z.string().trim().max(2000).optional().default(''),
  callsMade: z.coerce.number().int().min(0).max(10000).optional().default(0),
});

export const updateHrAtrSchema = createHrAtrSchema.partial();

export const listHrAtrQuerySchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  userId: z.string().trim().optional(),
});

export type CreateHrAtrInput = z.infer<typeof createHrAtrSchema>;
export type UpdateHrAtrInput = z.infer<typeof updateHrAtrSchema>;
export type ListHrAtrQuery = z.infer<typeof listHrAtrQuerySchema>;
