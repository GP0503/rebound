import type { Context, MiddlewareHandler } from 'hono';
import { now } from './util';

// ---------------------------------------------------------------------------
// Small security helpers. Each one is used by more than one route.
// ---------------------------------------------------------------------------

// The visitor's IP. Cloudflare puts it in CF-Connecting-IP. Locally the header
// is missing, so everyone shares the value 'local'.
export function clientIp(c: Context): string {
  const cf = c.req.header('CF-Connecting-IP');
  if (cf) return cf.trim();
  const forwarded = c.req.header('X-Forwarded-For');
  if (forwarded) return forwarded.split(',')[0].trim();
  return 'local';
}

// Count one action, then say yes or no. The limit is "max actions per window
// per subject". Example: 5 OTP requests per email per hour.
export async function rateLimit(
  db: D1Database,
  bucket: string,
  subject: string,
  max: number,
  windowSec: number
): Promise<{ ok: boolean; retryAfter: number }> {
  const t = now();
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM rate_events WHERE bucket = ? AND subject = ? AND created_at > ?')
    .bind(bucket, subject, t - windowSec)
    .first<{ n: number }>();
  if ((row?.n ?? 0) >= max) return { ok: false, retryAfter: windowSec };
  await db
    .prepare('INSERT INTO rate_events (id, bucket, subject, created_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), bucket, subject, t)
    .run();
  return { ok: true, retryAfter: 0 };
}

// Old rate rows are useless. The daily cron deletes them.
export async function cleanRateEvents(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM rate_events WHERE created_at < ?').bind(now() - 2 * 24 * 3600).run();
  await db.prepare('DELETE FROM otp_codes WHERE expires_at < ?').bind(now() - 24 * 3600).run();
  // Each listing keeps its own view count, so the rows that stop a double count
  // are not needed after a year. This keeps the table small.
  await db
    .prepare('DELETE FROM listing_views WHERE created_at < ?')
    .bind(now() - 365 * 24 * 3600)
    .run();
}

// Headers on every response. They stop the browser from guessing a file type,
// from caching private data, from framing the API and from sending the URL on.
export const harden: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  // Photos are public on purpose and the website may live on another domain.
  // Everything else stays private to this site.
  if (c.req.path.startsWith('/photos/') || c.req.path.startsWith('/docs/')) {
    c.header('Cross-Origin-Resource-Policy', 'cross-origin');
  } else {
    c.header('Cross-Origin-Resource-Policy', 'same-site');
    c.header('Cache-Control', 'no-store');
  }
};

// Refuse a JSON body that is too big before it is parsed into memory.
// A photo is sent as form data, not JSON. It has its own 3 MB limit inside the
// photo route, so it must not be measured here.
export function jsonLimit(maxBytes: number): MiddlewareHandler {
  return async (c, next) => {
    const type = c.req.header('content-type') || '';
    if (type.includes('multipart/form-data')) return await next();
    const raw = c.req.header('content-length');
    if (raw && Number(raw) > maxBytes) {
      return c.json({ error: 'payload_too_large' }, 413);
    }
    await next();
  };
}

// Read the first bytes of a file and say what it really is. A client can lie
// about the content type; the bytes cannot.
export function sniffImageType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  return null;
}

// The same idea for a course-bank file. A PDF starts with "%PDF-" and an image
// keeps its own check. A Word file is refused on purpose: the app cannot show it
// safely, and it is easy to hide bad content in one.
export type DocType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

export function sniffDocType(bytes: Uint8Array): DocType | null {
  const image = sniffImageType(bytes);
  if (image) return image;
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }
  return null;
}

// Compare two strings without leaking where they differ through time.
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
