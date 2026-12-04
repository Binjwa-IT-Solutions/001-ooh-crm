// src/modules/attendance/attendance.validator.ts
import { z } from 'zod';

const gpsSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
}).optional();

export const checkInSchema = z.object({
  gps: gpsSchema,
  workType: z.enum(['Office', 'Remote', 'Field Visit']).optional(),
  deviceInfo: z.string().optional(),
});

export const breakItemSchema = z.object({
  type: z.enum(['Lunch', 'Tea', 'Other']).default('Lunch'),
  startTime: z.coerce.date(),
  endTime: z.coerce.date(),
  durationMinutes: z.number().nonnegative(),
});

export const startBreakSchema = z.object({
  type: z.enum(['Lunch', 'Tea', 'Other']).default('Lunch'),
});

export const checkOutSchema = z.object({
  gps: gpsSchema,
  breaks: z.array(breakItemSchema).optional(),
});
/** HR / admin correction: check someone in/out, or undo a check-out. */
export const hrPunchSchema = z.object({
  /** Day being corrected, YYYY-MM-DD (defaults to today; up to 2 days back — enforced in the service). */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').optional(),
  time: z.coerce.date().optional(),
  reason: z.string().trim().max(300).optional(),
});
