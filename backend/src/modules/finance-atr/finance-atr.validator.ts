import { z } from 'zod';
import { FINANCE_ATR_CATEGORIES } from './finance-atr.model.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date');

export const createFinanceAtrSchema = z.object({
  date: ymd,
  category: z.enum(FINANCE_ATR_CATEGORIES).default('Daily update'),
  title: z.string().trim().min(1, 'Enter what you did').max(150),
  details: z.string().trim().max(2000).optional().default(''),
});

export const updateFinanceAtrSchema = createFinanceAtrSchema.partial();

export const listFinanceAtrQuerySchema = z.object({
  from: ymd.optional(),
  to: ymd.optional(),
  userId: z.string().trim().optional(),
});

export type CreateFinanceAtrInput = z.infer<typeof createFinanceAtrSchema>;
export type UpdateFinanceAtrInput = z.infer<typeof updateFinanceAtrSchema>;
export type ListFinanceAtrQuery = z.infer<typeof listFinanceAtrQuerySchema>;
