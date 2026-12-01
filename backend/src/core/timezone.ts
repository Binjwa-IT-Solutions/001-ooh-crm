/**
 * Business timezone for the whole API process.
 *
 * Attendance (late marking, "today", shift start) uses the server's local
 * time. Live servers usually run in UTC, which would put a 09:30 shift at
 * 15:00 IST. Pinning TZ here makes the result the same on any server.
 *
 * Must be the FIRST import in server.ts, before anything creates a Date.
 * Override with APP_TIMEZONE in .env if ever needed.
 */
import 'dotenv/config';

process.env.TZ = process.env.APP_TIMEZONE || 'Asia/Kolkata';

export const APP_TIMEZONE = process.env.TZ;
