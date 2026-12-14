import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env';
import { authRoutes, meRoutes, requireAuth } from './auth';
import { listingRoutes } from './listings';
import { photoRoutes } from './photos';
import { exchangeRoutes } from './exchanges';
import { notificationRoutes } from './notifications';
import { wishlistRoutes } from './wishlist';
import { wantedRoutes } from './wanted';
import { recordRoutes } from './record';
import { bankRoutes } from './banks';
import { safetyRoutes } from './safety';
import { sendDueReminders } from './reminders';
import { adminRoutes } from './admin';
import { BRANCHES, SEMESTERS } from './config';
import { cleanRateEvents, harden, jsonLimit } from './security';

type Vars = { userId: string };
type AppEnv = { Bindings: Env; Variables: Vars };

const app = new Hono<AppEnv>();

app.use('*', harden);

// Browsers may call the API only from the app's own pages. A phone app sends no
// Origin header, so those requests pass.
const DEFAULT_ORIGINS = [
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://192.168.29.242:8081',
];

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      if (!origin) return origin;
      const extra = ((c.env as Env | undefined)?.APP_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      const allowed = [...DEFAULT_ORIGINS, ...extra];
      return allowed.includes(origin) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  })
);

// JSON bodies are small. Photos use multipart and have their own limit.
app.use('/auth/*', jsonLimit(8 * 1024));
app.use('/api/*', jsonLimit(64 * 1024));

app.get('/health', (c) => c.json({ ok: true }));

// Static config for the app (branches, semesters)
app.get('/config', (c) => c.json({ branches: BRANCHES, semesters: SEMESTERS }));

app.route('/auth', authRoutes);
// Moderator area. It has its own token check, so no student login is involved.
app.route('/admin', adminRoutes);

// Public photo serving. Keys look like photos/<uuid>.<ext>. The type comes from
// the file name, never from stored metadata, and nosniff stops the browser from
// treating a file as something else.
const PHOTO_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const PHOTO_TYPE: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

app.get('/photos/:file', async (c) => {
  const file = c.req.param('file');
  if (!PHOTO_FILE.test(file)) return c.json({ error: 'not_found' }, 404);
  const bytes = await c.env.PHOTOS.get(`photos/${file}`, { type: 'arrayBuffer' });
  if (!bytes) return c.json({ error: 'not_found' }, 404);
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  const headers = new Headers();
  headers.set('content-type', PHOTO_TYPE[ext] || 'application/octet-stream');
  // The future website sits on another domain than this API, so a browser page
  // must be allowed to show these images.
  headers.set('access-control-allow-origin', '*');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('content-disposition', 'inline');
  // A key is written once and never changed, so the key is a safe version tag.
  headers.set('etag', `"${file.slice(0, file.lastIndexOf('.'))}"`);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  return new Response(bytes, { headers });
});

// Course-bank files: PDF or image, stored under docs/<uuid>.<ext>. They are
// served like photos, with the type from the file name and no sniffing.
const DOC_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$/;
const DOC_TYPE: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

app.get('/docs/:file', async (c) => {
  const file = c.req.param('file');
  if (!DOC_FILE.test(file)) return c.json({ error: 'not_found' }, 404);
  const bytes = await c.env.PHOTOS.get(`docs/${file}`, { type: 'arrayBuffer' });
  if (!bytes) return c.json({ error: 'not_found' }, 404);
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase();
  const headers = new Headers();
  headers.set('content-type', DOC_TYPE[ext] || 'application/octet-stream');
  headers.set('access-control-allow-origin', '*');
  headers.set('x-content-type-options', 'nosniff');
  // A PDF opens in the browser viewer. It is never a download, so the phone can
  // read it without another app.
  headers.set('content-disposition', 'inline');
  headers.set('etag', `"${file.slice(0, file.lastIndexOf('.'))}"`);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  return new Response(bytes, { headers });
});

const api = new Hono<AppEnv>();
api.use('*', requireAuth);
api.route('/me', meRoutes);
api.route('/listings', listingRoutes);
api.route('/photos', photoRoutes);
api.route('/exchanges', exchangeRoutes);
api.route('/notifications', notificationRoutes);
api.route('/wishlists', wishlistRoutes);
api.route('/wanted', wantedRoutes);
api.route('/record', recordRoutes);
api.route('/banks', bankRoutes);
api.route('/', safetyRoutes);
api.notFound((c) => c.json({ error: 'not_found' }, 404));
app.route('/api', api);

app.notFound((c) => c.json({ error: 'not_found' }, 404));

// A crash must not show the stack trace to the client. The detail stays in the
// Cloudflare log.
app.onError((err, c) => {
  console.error('unhandled', err);
  return c.json({ error: 'server_error' }, 500);
});

export default {
  fetch: app.fetch,
  // Cron trigger from wrangler.toml. One daily run is enough in production.
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        await sendDueReminders(env);
        await cleanRateEvents(env.DB);
      })()
    );
  },
};
