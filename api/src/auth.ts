import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now, randomOtp, sha256Hex, signToken, verifyToken } from './util';
import { clientIp, rateLimit, safeEqual } from './security';
import { BRANCH_CODES } from './config';
import { deletePhotosIfUnused } from './listings';

type Vars = { userId: string };
type AppEnv = { Bindings: Env; Variables: Vars };

export interface UserRow {
  id: string;
  email: string;
  name: string | null;
  branch: string | null;
  semester: number | null;
  hostel_block: string | null;
  phone: string | null;
  rating_avg: number;
  rating_count: number;
  late_returns: number;
  token_version: number;
  suspended_at: number | null;
  created_at: number;
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    branch: u.branch,
    semester: u.semester,
    hostelBlock: u.hostel_block,
    phone: u.phone,
    ratingAvg: u.rating_avg,
    ratingCount: u.rating_count,
    lateReturns: u.late_returns ?? 0,
  };
}

// localhost or a private network address: your laptop, not a deployed worker.
function isLocalHost(url: string): boolean {
  const host = new URL(url).hostname;
  return /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
}

// The code is stored as a hash that also uses the server secret. If the table
// ever leaks, an attacker cannot test all one million codes offline without it.
async function otpHash(env: Env, email: string, code: string): Promise<string> {
  return await sha256Hex(`${env.JWT_SECRET ?? 'dev-only-secret-not-for-production-use'}:${email}:${code}`);
}

function isCollegeEmail(env: Env, email: string): boolean {
  const domains = (env.ALLOWED_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  return domains.some((d) => email.endsWith('@' + d));
}

// "Rebound <code@rebound.club>" becomes two parts. Some providers want the
// name and the address in separate fields.
function parseFrom(from: string): { name: string; email: string } {
  const match = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1] || 'Rebound', email: match[2].trim() };
  return { name: 'Rebound', email: from.trim() };
}

async function sendOtpEmail(env: Env, email: string, code: string): Promise<boolean> {
  const subject = `${code} is your Rebound code`;
  const text = `Your Rebound login code is ${code}. It expires in 10 minutes. If you didn't request it, ignore this email.`;

  // Brevo first: it is the provider that accepts a free sending address.
  if (env.BREVO_API_KEY) {
    const configured = (env.EMAIL_FROM || '').trim();
    // Brevo answers "accepted" and rejects the message a moment later when the
    // sender is not valid. Refuse here instead, so the app can say what is wrong.
    if (!configured || /@example\.(com|org)$/i.test(configured)) return false;
    const sender = parseFrom(configured);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email }],
        subject,
        textContent: text,
      }),
    });
    return res.ok;
  }

  if (!env.RESEND_API_KEY) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM || 'Rebound <onboarding@resend.dev>',
      to: [email],
      subject,
      text,
    }),
  });
  return res.ok;
}

export async function getUser(db: D1Database, id: string): Promise<UserRow | null> {
  return await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRow>();
}

// Auth middleware — mounts under /api
export const requireAuth = async (c: Context<AppEnv>, next: () => Promise<void>) => {
  const env = c.env as Env;
  const header = c.req.header('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const payload = token ? await verifyToken(env, token) : null;
  if (!payload) return c.json({ error: 'unauthorized' }, 401);
  const user = await getUser(env.DB, payload.userId);
  if (!user) return c.json({ error: 'unauthorized' }, 401);
  // A paused account keeps its data, but it cannot use the app.
  if (user.suspended_at) return c.json({ error: 'suspended' }, 403);
  // "Sign out everywhere" bumps the number, so older tokens stop here.
  if ((user.token_version ?? 0) !== payload.tokenVersion) {
    return c.json({ error: 'session_ended' }, 401);
  }
  c.set('userId', payload.userId);
  await next();
};

const otpReqSchema = z.object({ email: z.string().email().max(200) });
const otpVerifySchema = z.object({
  email: z.string().email().max(200),
  code: z.string().regex(/^\d{6}$/),
});
const profileSchema = z.object({
  name: z.string().min(2).max(50),
  branch: z.enum(BRANCH_CODES as [string, ...string[]]),
  semester: z.number().int().min(1).max(8),
  phone: z.string().regex(/^[6-9]\d{9}$/).optional(),
  hostelBlock: z.string().max(40).optional(),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/request-otp', async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const parsed = otpReqSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_email' }, 400);

  const email = parsed.data.email.trim().toLowerCase();
  if (!isCollegeEmail(env, email)) return c.json({ error: 'not_college_email' }, 403);

  const paused = await env.DB.prepare('SELECT suspended_at FROM users WHERE email = ?')
    .bind(email)
    .first<{ suspended_at: number | null }>();
  if (paused?.suspended_at) return c.json({ error: 'suspended' }, 403);

  // Two limits stop a flood of emails to one address and to one computer.
  const ipLimit = await rateLimit(env.DB, 'otp-ip', clientIp(c), 20, 3600);
  if (!ipLimit.ok) return c.json({ error: 'too_many_requests' }, 429);
  const emailLimit = await rateLimit(env.DB, 'otp-email', email, 5, 3600);
  if (!emailLimit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const t = now();
  // At most 3 codes can wait for one email.
  const active = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM otp_codes WHERE email = ? AND expires_at > ? AND consumed_at IS NULL'
  )
    .bind(email, t)
    .first<{ n: number }>();
  if ((active?.n ?? 0) >= 3) return c.json({ error: 'too_many_requests' }, 429);

  // The email provider allows 300 messages a day for the whole app. This cap
  // leaves a small margin, so no group of people can use up the day and stop
  // every login.
  const dayLimit = await rateLimit(env.DB, 'otp-day', 'all', 250, 86400);
  if (!dayLimit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const code = randomOtp();
  await env.DB.prepare(
    'INSERT INTO otp_codes (id, email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(crypto.randomUUID(), email, await otpHash(env, email, code), t + 600, t)
    .run();

  // The code is shown on screen only when the API runs on your own machine in
  // dev mode. Any other case sends a real email, so a deploy cannot leak codes
  // even if ENVIRONMENT is left as "development" by mistake.
  const isDev = env.ENVIRONMENT === 'development' && isLocalHost(c.req.url);
  const emailed = isDev ? false : await sendOtpEmail(env, email, code);

  if (!isDev && !emailed) return c.json({ error: 'email_failed' }, 502);
  if (isDev) return c.json({ ok: true, expiresIn: 600, devOtp: code });
  return c.json({ ok: true, expiresIn: 600 });
});

authRoutes.post('/verify-otp', async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const parsed = otpVerifySchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_input' }, 400);

  const email = parsed.data.email.trim().toLowerCase();
  const hash = await otpHash(env, email, parsed.data.code);
  const t = now();

  // A 6-digit code is easy to guess if the tries are free. Limit the tries from
  // one computer, and lock the newest code after 5 wrong guesses.
  const ipLimit = await rateLimit(env.DB, 'verify-ip', clientIp(c), 30, 900);
  if (!ipLimit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const row = await env.DB.prepare(
    'SELECT id, code_hash, attempts FROM otp_codes WHERE email = ? AND expires_at > ? AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1'
  )
    .bind(email, t)
    .first<{ id: string; code_hash: string; attempts: number }>();
  if (!row) return c.json({ error: 'bad_code' }, 401);
  if (row.attempts >= 5) return c.json({ error: 'too_many_attempts' }, 429);

  if (!safeEqual(row.code_hash, hash)) {
    await env.DB.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
    return c.json({ error: 'bad_code' }, 401);
  }

  // A good code closes every code still open for this email.
  await env.DB.prepare(
    'UPDATE otp_codes SET consumed_at = ? WHERE email = ? AND consumed_at IS NULL'
  )
    .bind(t, email)
    .run();

  let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first<UserRow>();
  if (user?.suspended_at) return c.json({ error: 'suspended' }, 403);
  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.prepare(
      'INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)'
    )
      .bind(id, email, t)
      .run();
    user = await getUser(env.DB, id);
  }

  const token = await signToken(env, user!.id, user!.token_version ?? 0);
  return c.json({ token, user: publicUser(user!), needsProfile: !user!.name });
});

export const meRoutes = new Hono<AppEnv>();

meRoutes.get('/', async (c) => {
  const user = await getUser(c.env.DB, c.get('userId'));
  if (!user) return c.json({ error: 'not_found' }, 404);
  return c.json({ user: { ...publicUser(user), email: user.email } });
});

meRoutes.put('/', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_profile' }, 400);
  const d = parsed.data;
  const userId = c.get('userId');
  // A field the app did not send keeps its old value. A student who only edits
  // the name must not lose the phone number and the hostel block.
  const sets = ['name = ?', 'branch = ?', 'semester = ?'];
  const binds: (string | number | null)[] = [d.name, d.branch, d.semester];
  if (d.phone !== undefined) {
    sets.push('phone = ?');
    binds.push(d.phone);
  }
  if (d.hostelBlock !== undefined) {
    sets.push('hostel_block = ?');
    binds.push(d.hostelBlock);
  }
  binds.push(userId);
  await c.env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...binds)
    .run();
  const user = await getUser(c.env.DB, userId);
  return c.json({ user: { ...publicUser(user!), email: user!.email } });
});

// Delete my account. The row stays, because the other side of an old exchange
// still needs two sides in its history. Everything that names the student is
// wiped, the email can no longer log in, all listings and photos go away, and
// every session ends.
meRoutes.delete('/account', async (c) => {
  const userId = c.get('userId');
  const t = now();

  const rows = await c.env.DB.prepare('SELECT photos FROM listings WHERE owner_id = ?')
    .bind(userId)
    .all<{ photos: string }>();

  await c.env.DB.prepare(
    `UPDATE users SET name = NULL, branch = NULL, semester = NULL, phone = NULL,
       hostel_block = NULL, email = ?, token_version = token_version + 1
     WHERE id = ?`
  )
    .bind(`deleted-${userId}@deleted.invalid`, userId)
    .run();
  await c.env.DB.prepare("UPDATE listings SET status = 'deleted', updated_at = ? WHERE owner_id = ?")
    .bind(t, userId)
    .run();
  await c.env.DB.prepare('DELETE FROM wishlists WHERE user_id = ?').bind(userId).run();
  await c.env.DB.prepare('DELETE FROM notifications WHERE user_id = ?').bind(userId).run();
  await c.env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?')
    .bind(userId, userId)
    .run();

  const photos = rows.results.flatMap((r) => JSON.parse(r.photos) as string[]);
  if (photos.length) await deletePhotosIfUnused(c.env, photos);

  // Course-bank files belong to the student, so they go too. The bank itself
  // stays: other students added to it, and it is named after a course.
  const docs = await c.env.DB.prepare('SELECT id, key FROM bank_files WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; key: string }>();
  for (const doc of docs.results) {
    await c.env.DB.prepare('DELETE FROM bank_file_reports WHERE file_id = ?').bind(doc.id).run();
    await c.env.DB.prepare('DELETE FROM bank_files WHERE id = ?').bind(doc.id).run();
    await c.env.PHOTOS.delete(doc.key);
  }
  await c.env.DB.prepare('DELETE FROM bank_file_reports WHERE user_id = ?').bind(userId).run();

  return c.json({ ok: true });
});

// Sign out on every device. The token counter goes up, so every token made
// before this call stops working. This device gets a fresh token to stay in.
meRoutes.post('/logout-all', async (c) => {
  const userId = c.get('userId');
  await c.env.DB.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
    .bind(userId)
    .run();
  const user = await getUser(c.env.DB, userId);
  const token = await signToken(c.env, userId, user!.token_version ?? 0);
  return c.json({ ok: true, token });
});
