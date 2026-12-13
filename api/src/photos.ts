import { Hono } from 'hono';
import type { Env } from './env';
import { rateLimit, sniffImageType } from './security';

type Vars = { userId: string };

const MAX_BYTES = 3 * 1024 * 1024;
// 20 uploads per person per hour is more than a real listing needs.
const UPLOADS_PER_HOUR = 20;
// One student cannot keep more than this much space. The free KV space is 1 GB
// for the whole app, so a single person must never be able to fill it.
const MAX_PHOTOS_PER_USER = 50;
const MAX_BYTES_PER_USER = 50 * 1024 * 1024;

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const photoRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// Upload one photo as multipart form data, field name "file".
// Auth is done by the parent /api router.
photoRoutes.post('/', async (c) => {
  const userId = c.get('userId');

  const userLimit = await rateLimit(c.env.DB, 'photo-upload', userId, UPLOADS_PER_HOUR, 3600);
  if (!userLimit.ok) return c.json({ error: 'too_many_requests' }, 429);

  // Refuse a big body before it is read into memory.
  const declared = Number(c.req.header('content-length') || 0);
  if (declared > MAX_BYTES + 4096) return c.json({ error: 'file_too_large' }, 413);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return c.json({ error: 'no_file' }, 400);
  if (file.size > MAX_BYTES) return c.json({ error: 'file_too_large' }, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());

  // Trust the bytes, not the name the browser gave. A text or HTML file sent as
  // image/jpeg is refused here, so it can never be served from our domain.
  const type = sniffImageType(bytes);
  if (!type) return c.json({ error: 'unsupported_type' }, 415);
  const ext = EXT[type];

  // Space check per student. This runs after the type check, so a refused file
  // never uses the daily read budget for nothing.
  const used = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM photo_keys WHERE owner_id = ?'
  )
    .bind(userId)
    .first<{ n: number; b: number }>();
  if ((used?.n ?? 0) >= MAX_PHOTOS_PER_USER) return c.json({ error: 'storage_full' }, 413);
  if ((used?.b ?? 0) + bytes.length > MAX_BYTES_PER_USER) {
    return c.json({ error: 'storage_full' }, 413);
  }

  const key = `photos/${crypto.randomUUID()}.${ext}`;
  await c.env.PHOTOS.put(key, bytes, { metadata: { type } });
  // The listing check reads this row, so it never has to fetch the image.
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO photo_keys (key, owner_id, bytes, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(key, userId, bytes.length, Date.now())
    .run();

  const origin = new URL(c.req.url).origin;
  return c.json({ url: `${origin}/${key}` }, 201);
});
