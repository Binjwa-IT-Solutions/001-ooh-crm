import 'dotenv/config';

/**
 * Single place where environment variables are read.
 * Nothing else in the codebase should touch `process.env` directly.
 */

function required(name: string, fallbackInDev?: string): string {
  const value = process.env[name];
  if (value && value.trim() !== '') return value;

  if (fallbackInDev !== undefined && process.env.NODE_ENV !== 'production') {
    return fallbackInDev;
  }

  throw new Error(
    `Missing required environment variable: ${name}. Copy .env.example to .env and fill it in.`,
  );
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return raw.toLowerCase() === 'true' || raw === '1';
}

export interface OfficeLocation {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

/**
 * OFFICE_LOCATIONS is a JSON array, e.g.
 *   [{"name":"Mumbai HQ","lat":19.076,"lng":72.877,"radiusMeters":500}]
 * A typo here would silently disable the office check, so a bad value fails startup.
 */
function officeLocations(): OfficeLocation[] {
  const raw = process.env.OFFICE_LOCATIONS?.trim();
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('OFFICE_LOCATIONS must be valid JSON (an array of offices).');
  }
  if (!Array.isArray(parsed)) throw new Error('OFFICE_LOCATIONS must be a JSON array.');

  return parsed.map((entry, index) => {
    const { name, lat, lng, radiusMeters } = (entry ?? {}) as Record<string, unknown>;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof lat !== 'number' ||
      lat < -90 ||
      lat > 90 ||
      typeof lng !== 'number' ||
      lng < -180 ||
      lng > 180 ||
      typeof radiusMeters !== 'number' ||
      radiusMeters < 100
    ) {
      throw new Error(
        `OFFICE_LOCATIONS[${index}] needs name, lat (-90..90), lng (-180..180) and radiusMeters (>= 100).`,
      );
    }
    return { name: name.trim(), latitude: lat, longitude: lng, radiusMeters };
  });
}

export function deriveTestMongoUri(baseUri: string): string {
  if (process.env.MONGO_URI_TEST && process.env.MONGO_URI_TEST.trim() !== '') {
    return process.env.MONGO_URI_TEST.trim();
  }

  try {
    const parsed = new URL(baseUri);
    let pathname = parsed.pathname.replace(/^\//, '');
    if (!pathname || pathname === '') {
      pathname = 'media-octus-crm-test';
    } else if (!pathname.endsWith('-test')) {
      pathname = `${pathname}-test`;
    }
    parsed.pathname = `/${pathname}`;
    return parsed.toString();
  } catch {
    const qIndex = baseUri.indexOf('?');
    const base = qIndex !== -1 ? baseUri.slice(0, qIndex) : baseUri;
    const query = qIndex !== -1 ? baseUri.slice(qIndex) : '';
    const lastSlash = base.lastIndexOf('/');
    if (lastSlash !== -1) {
      const dbName = base.slice(lastSlash + 1);
      const newDb = dbName.endsWith('-test') ? dbName : (dbName ? `${dbName}-test` : 'media-octus-crm-test');
      return `${base.slice(0, lastSlash + 1)}${newDb}${query}`;
    }
    return `${base}/media-octus-crm-test${query}`;
  }
}

const isTestRun =
  process.env.NODE_ENV === 'test' ||
  process.execArgv.some((arg) => arg.includes('test')) ||
  process.argv.some((arg) => arg.includes('--test') || arg.includes('.test.'));

const nodeEnv = process.env.NODE_ENV ?? (isTestRun ? 'test' : 'development');
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test' || isTestRun;

const baseMongoUri = required('MONGO_URI', 'mongodb://localhost:27017/media-octus-crm?retryWrites=false');
const testMongoUri = deriveTestMongoUri(baseMongoUri);
const activeMongoUri = isTest ? testMongoUri : baseMongoUri;

const mfaEncryptionKey = required(
  'MFA_ENCRYPTION_KEY',
  'd3a6c88f29e2b4a1d3a6c88f29e2b4a1d3a6c88f29e2b4a1d3a6c88f29e2b4a1',
);

if (!/^[0-9a-fA-F]{64}$/.test(mfaEncryptionKey)) {
  throw new Error('MFA_ENCRYPTION_KEY must be a 64-character hexadecimal key.');
}

export const config = {
  nodeEnv,
  isProduction,
  isTest,
  port: num('PORT', 5000),
  security: {
    locationChangeRadiusMeters: Math.max(100, num('LOCATION_CHANGE_RADIUS_METERS', 1000)),
    maxLocationAccuracyMeters: Math.max(100, num('LOCATION_MAX_ACCURACY_METERS', 1000)),
    officeLocations: officeLocations(),
    /** true: a login without an accurate browser location waits for approval instead of only alerting admins. */
    requireAccurateLocation: bool('LOCATION_REQUIRED', false),
  },

  mongoUri: activeMongoUri,
  mongoBaseUri: baseMongoUri,
  mongoTestUri: testMongoUri,

  cors: {
    // Comma-separated list. "*" allows everything (fine for local dev only).
    origins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  },

  /** Public URL of the web app — used to build links in emails (e.g. password reset). */
  appUrl: (
    process.env.APP_URL ??
    (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(',')[0]?.trim() ??
    'http://localhost:3000'
  ).replace(/\/+$/, ''),

  passwordReset: {
    ttlMinutes: num('PASSWORD_RESET_TTL_MINUTES', 30),
    /** Minimum gap between two reset emails for the same account. */
    cooldownSeconds: num('PASSWORD_RESET_COOLDOWN_SECONDS', 60),
  },

  jwt: {
    secret: required('JWT_SECRET', 'dev-only-jwt-secret-change-me'),
    // Short-lived access token; the refresh token carries the long session.
    accessTokenTtl: process.env.JWT_ACCESS_TTL ?? '15m',
    refreshTokenTtlDays: num('JWT_REFRESH_TTL_DAYS', 7),
  },

  mfa: {
    encryptionKey: mfaEncryptionKey,
    issuer: 'Media Octus CRM',
    /**
     * DEVELOPMENT ONLY. MFA_DISABLED=true signs users in with just email + password:
     * no email OTP, no authenticator, no authenticator setup. Force-off in production —
     * deliberately not overridable by env.
     */
    disabledForDev: !isProduction && bool('MFA_DISABLED', false),
  },

  otp: {
    length: num('OTP_LENGTH', 6),
    ttlMinutes: num('OTP_TTL_MINUTES', 10),
    maxAttempts: num('OTP_MAX_ATTEMPTS', 5),
    // Seconds a user must wait before asking for a new code.
    resendCooldownSeconds: num('OTP_RESEND_COOLDOWN_SECONDS', 30),

    /**
     * How the code reaches the user.
     *   console — printed to the server log (development default, no email account needed)
     *   email   — sent through the configured email provider (Phase 2, see core/notifications)
     */
    delivery: (process.env.OTP_DELIVERY ?? 'console') as 'console' | 'email',

    /**
     * DEVELOPMENT ONLY. Returns the OTP in the HTTP response so the login screen can
     * display it and nobody has to wait for an inbox. Force-disabled in production —
     * see the guard below, which is deliberately not overridable by env.
     */
    exposeInResponse: !isProduction && bool('OTP_EXPOSE_IN_RESPONSE', true),
  },

  email: {
    // Placeholders for the real provider (Resend / SES / Postmark). See §8 of the roadmap.
    provider: process.env.EMAIL_PROVIDER ?? '',
    apiKey: process.env.EMAIL_API_KEY ?? '',
    from: process.env.EMAIL_FROM ?? 'Media Octus CRM <no-reply@example.com>',
  },

  storage: {
    /**
     * local — a folder on disk (development only)
     * s3    — Cloudflare R2 / Backblaze B2 (production; see core/files/s3-adapter.ts)
     *
     * Proof photos must never live on the VPS disk in production: it fills up,
     * and disk-based backups of a growing photo library become unmanageable.
     */
    driver: (process.env.STORAGE_DRIVER ?? 'local') as 'local' | 's3',
    localDir: process.env.STORAGE_LOCAL_DIR ?? 'storage',
    /** Where the API is reachable, used to build local file URLs. */
    publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${num('PORT', 5000)}`,
    maxUploadBytes: num('MAX_UPLOAD_MB', 15) * 1024 * 1024,

    bucket: process.env.STORAGE_BUCKET ?? '',
    region: process.env.STORAGE_REGION ?? '',
    endpoint: process.env.STORAGE_ENDPOINT ?? '',
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY ?? '',
  },

  jobs: {
    /**
     * Off by default so seven developers running the app locally do not each
     * fire the nightly rollups. On in staging and production.
     */
    enabled: bool('JOBS_ENABLED', false),
    timezone: process.env.JOBS_TIMEZONE ?? 'Asia/Kolkata',
  },

  audit: {
    /** Turn the automatic mutation log off only for a specific debugging session. */
    enabled: bool('AUDIT_ENABLED', true),
  },

  pythonChatbot: {
    url: process.env.PYTHON_CHATBOT_URL ?? 'http://127.0.0.1:8000',
    timeoutMs: num('PYTHON_CHATBOT_TIMEOUT_MS', 60000),
  },
} as const;

if (config.mfa.disabledForDev && !config.isTest) {
  console.warn(
    '\n[auth] ⚠  MFA_DISABLED=true — DEVELOPMENT ONLY. Users sign in with email + password alone ' +
      '(no OTP, no authenticator). Never set this on a shared or deployed server.\n',
  );
}

export type AppConfig = typeof config;
