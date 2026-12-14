import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from './env';
import { now } from './util';
import { rateLimit, sniffDocType } from './security';
import { BRANCH_CODES } from './config';

type Vars = { userId: string };

// ---------------------------------------------------------------------------
// Course banks. One bank per course code. Any student opens a bank, any student
// puts a past paper or a note in it, and every student can read it at once.
// ---------------------------------------------------------------------------

// A scanned paper is bigger than a photo, but not much. 10 MB is enough for a
// full set of scanned pages, and it keeps one person from filling the storage.
const MAX_BYTES = 10 * 1024 * 1024;
const UPLOADS_PER_HOUR = 15;
const MAX_FILES_PER_USER = 60;
const MAX_DOC_BYTES_PER_USER = 40 * 1024 * 1024;
// The free KV space is 1 GB for the whole app and photos already use part of it.
// When this line is near, the answer is Cloudflare R2, not a bigger cap.
const MAX_DOC_BYTES_TOTAL = 600 * 1024 * 1024;
const MAX_BANKS_PER_USER = 10;
// Three students reporting one file hides it until a moderator looks.
const REPORTS_TO_HIDE = 3;

const EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const FILE_KINDS = ['pyq', 'notes', 'other'] as const;
const EXAM_TYPES = ['mid', 'end', 'other'] as const;

interface BankRow {
  id: string;
  code: string;
  name: string;
  branch: string | null;
  semester: number | null;
  created_by: string;
  created_at: number;
  creator_name: string | null;
  files: number;
  pyqs: number;
  last_file_at: number | null;
}

export interface BankFileRow {
  id: string;
  bank_id: string;
  user_id: string;
  title: string;
  kind: string;
  exam_type: string | null;
  year: number | null;
  key: string;
  bytes: number;
  mime: string;
  reports: number;
  hidden_at: number | null;
  created_at: number;
  uploader_name: string | null;
}

const createSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(1).max(24),
  branch: z.enum(BRANCH_CODES as [string, ...string[]]).optional(),
  semester: z.number().int().min(1).max(8).optional(),
});

// "cs 201" and "CS-201" must land in the same bank, so the code is stored one way.
function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

interface Viewer {
  userId: string;
}

// The bank numbers come with every read, so the list and the page never need a
// second call.
const BANK_SELECT = `
  SELECT b.*, u.name AS creator_name,
         (SELECT COUNT(*) FROM bank_files f
            WHERE f.bank_id = b.id AND f.hidden_at IS NULL) AS files,
         (SELECT COUNT(*) FROM bank_files f
            WHERE f.bank_id = b.id AND f.hidden_at IS NULL AND f.kind = 'pyq') AS pyqs,
         (SELECT COALESCE(MAX(f.created_at), 0) FROM bank_files f
            WHERE f.bank_id = b.id) AS last_file_at
  FROM course_banks b JOIN users u ON u.id = b.created_by
`;

function serializeBank(b: BankRow, viewer: Viewer) {
  return {
    id: b.id,
    code: b.code,
    name: b.name,
    branch: b.branch,
    semester: b.semester,
    createdAt: b.created_at,
    lastFileAt: b.last_file_at || null,
    files: b.files ?? 0,
    pyqs: b.pyqs ?? 0,
    createdBy: { id: b.created_by, name: b.creator_name ?? 'Student' },
    mine: b.created_by === viewer.userId,
  };
}

export function serializeBankFile(
  f: BankFileRow,
  viewer: Viewer,
  bankOwnerId: string,
  apiOrigin: string
) {
  const file = f.key.startsWith('docs/') ? f.key.slice(5) : f.key;
  return {
    id: f.id,
    title: f.title,
    kind: f.kind,
    examType: f.exam_type,
    year: f.year,
    mime: f.mime,
    bytes: f.bytes,
    reports: f.reports ?? 0,
    hidden: !!f.hidden_at,
    createdAt: f.created_at,
    uploader: { id: f.user_id, name: f.uploader_name ?? 'Student' },
    mine: f.user_id === viewer.userId,
    canDelete: f.user_id === viewer.userId || bankOwnerId === viewer.userId,
    url: `${apiOrigin}/docs/${file}`,
  };
}

const FILE_SELECT = `
  SELECT f.*, u.name AS uploader_name
  FROM bank_files f JOIN users u ON u.id = f.user_id
`;

export const bankRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

// Every bank, with a file count. A search word hits the code and the name.
bankRoutes.get('/', async (c) => {
  const userId = c.get('userId');
  const q = (c.req.query('q') || '').trim();

  const clauses: string[] = [];
  const binds: string[] = [];
  if (q) {
    clauses.push('(b.code LIKE ? OR b.name LIKE ?)');
    const like = `%${q.slice(0, 40).toUpperCase()}%`;
    const named = `%${q.slice(0, 40)}%`;
    binds.push(like, named);
  }

  const rows = await c.env.DB.prepare(
    `${BANK_SELECT} ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
     ORDER BY last_file_at DESC, b.created_at DESC LIMIT 80`
  )
    .bind(...binds)
    .all<BankRow>();

  return c.json({ banks: rows.results.map((b) => serializeBank(b, { userId })) });
});

// Open a bank. The code must be new. If it exists, the app opens the old one.
bankRoutes.post('/', async (c) => {
  const userId = c.get('userId');
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_bank' }, 400);

  const code = normalizeCode(parsed.data.code);
  if (code.length < 2) return c.json({ error: 'invalid_bank' }, 400);

  const limit = await rateLimit(c.env.DB, 'bank-create', userId, 10, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const existing = await c.env.DB.prepare('SELECT id FROM course_banks WHERE code = ?')
    .bind(code)
    .first<{ id: string }>();
  if (existing) return c.json({ error: 'bank_exists', bankId: existing.id }, 409);

  const mine = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM course_banks WHERE created_by = ?')
    .bind(userId)
    .first<{ n: number }>();
  if ((mine?.n ?? 0) >= MAX_BANKS_PER_USER) return c.json({ error: 'bank_limit' }, 409);

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO course_banks (id, code, name, branch, semester, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      code,
      parsed.data.name,
      parsed.data.branch ?? null,
      parsed.data.semester ?? null,
      userId,
      now()
    )
    .run();

  const row = await c.env.DB.prepare(`${BANK_SELECT} WHERE b.id = ?`).bind(id).first<BankRow>();
  return c.json({ bank: serializeBank(row!, { userId }) }, 201);
});

// One bank and its files. A hidden file stays visible to the person who put it
// there, so they can see what happened.
bankRoutes.get('/:id', async (c) => {
  const userId = c.get('userId');
  const id = c.req.param('id');

  const bank = await c.env.DB.prepare(`${BANK_SELECT} WHERE b.id = ?`).bind(id).first<BankRow>();
  if (!bank) return c.json({ error: 'not_found' }, 404);

  const files = await c.env.DB.prepare(
    `${FILE_SELECT} WHERE f.bank_id = ? AND (f.hidden_at IS NULL OR f.user_id = ?)
     ORDER BY f.created_at DESC LIMIT 200`
  )
    .bind(id, userId)
    .all<BankFileRow>();

  const apiOrigin = new URL(c.req.url).origin;
  return c.json({
    bank: serializeBank(bank, { userId }),
    files: files.results.map((f) => serializeBankFile(f, { userId }, bank.created_by, apiOrigin)),
  });
});

// Add a file to a bank. The type comes from the bytes, never from the file name.
bankRoutes.post('/:id/files', async (c) => {
  const userId = c.get('userId');
  const bankId = c.req.param('id');

  const bank = await c.env.DB.prepare('SELECT id, created_by FROM course_banks WHERE id = ?')
    .bind(bankId)
    .first<{ id: string; created_by: string }>();
  if (!bank) return c.json({ error: 'not_found' }, 404);

  const limit = await rateLimit(c.env.DB, 'bank-upload', userId, UPLOADS_PER_HOUR, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const declared = Number(c.req.header('content-length') || 0);
  if (declared > MAX_BYTES + 64 * 1024) return c.json({ error: 'file_too_large' }, 413);

  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'invalid_file' }, 400);

  const file = form.get('file');
  if (!file || typeof file === 'string') return c.json({ error: 'no_file' }, 400);
  if (file.size > MAX_BYTES) return c.json({ error: 'file_too_large' }, 413);

  const title = String(form.get('title') || '').trim().slice(0, 120);
  if (title.length < 2) return c.json({ error: 'invalid_file' }, 400);

  const rawKind = String(form.get('kind') || 'pyq');
  const kind = (FILE_KINDS as readonly string[]).includes(rawKind) ? rawKind : 'pyq';
  const rawExam = String(form.get('examType') || '');
  const examType = (EXAM_TYPES as readonly string[]).includes(rawExam) ? rawExam : null;
  const rawYear = Number(form.get('year') || 0);
  const year = rawYear >= 2000 && rawYear <= 2100 ? Math.trunc(rawYear) : null;

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffDocType(bytes);
  if (!type) return c.json({ error: 'unsupported_type' }, 415);

  // Space checks after the type check, so a refused file costs nothing.
  const mine = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS b FROM bank_files WHERE user_id = ?'
  )
    .bind(userId)
    .first<{ n: number; b: number }>();
  if ((mine?.n ?? 0) >= MAX_FILES_PER_USER) return c.json({ error: 'storage_full' }, 413);
  if ((mine?.b ?? 0) + bytes.length > MAX_DOC_BYTES_PER_USER) {
    return c.json({ error: 'storage_full' }, 413);
  }

  const total = await c.env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS b FROM bank_files')
    .first<{ b: number }>();
  if ((total?.b ?? 0) + bytes.length > MAX_DOC_BYTES_TOTAL) {
    return c.json({ error: 'storage_full' }, 413);
  }

  const name = `${crypto.randomUUID()}.${EXT[type]}`;
  await c.env.PHOTOS.put(`docs/${name}`, bytes, { metadata: { type } });

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO bank_files (id, bank_id, user_id, title, kind, exam_type, year, key, bytes, mime, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, bankId, userId, title, kind, examType, year, `docs/${name}`, bytes.length, type, now())
    .run();

  const row = await c.env.DB.prepare(`${FILE_SELECT} WHERE f.id = ?`).bind(id).first<BankFileRow>();
  return c.json(
    { file: serializeBankFile(row!, { userId }, bank.created_by, new URL(c.req.url).origin) },
    201
  );
});

// Remove a file. The uploader or the student who opened the bank can do it.
bankRoutes.delete('/files/:fileId', async (c) => {
  const userId = c.get('userId');
  const fileId = c.req.param('fileId');

  const row = await c.env.DB.prepare(
    `SELECT f.id, f.user_id, f.key, b.created_by
     FROM bank_files f JOIN course_banks b ON b.id = f.bank_id
     WHERE f.id = ?`
  )
    .bind(fileId)
    .first<{ id: string; user_id: string; key: string; created_by: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id !== userId && row.created_by !== userId) {
    return c.json({ error: 'forbidden' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM bank_file_reports WHERE file_id = ?').bind(row.id).run();
  await c.env.DB.prepare('DELETE FROM bank_files WHERE id = ?').bind(row.id).run();
  await c.env.PHOTOS.delete(row.key);
  return c.json({ ok: true });
});

// Report a file. Three different students hide it from the bank at once.
bankRoutes.post('/files/:fileId/report', async (c) => {
  const userId = c.get('userId');
  const fileId = c.req.param('fileId');

  const row = await c.env.DB.prepare('SELECT id, user_id, reports FROM bank_files WHERE id = ?')
    .bind(fileId)
    .first<{ id: string; user_id: string; reports: number }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.user_id === userId) return c.json({ error: 'own_file' }, 400);

  const limit = await rateLimit(c.env.DB, 'file-report', userId, 20, 3600);
  if (!limit.ok) return c.json({ error: 'too_many_requests' }, 429);

  const seen = await c.env.DB.prepare(
    'SELECT 1 AS hit FROM bank_file_reports WHERE file_id = ? AND user_id = ?'
  )
    .bind(fileId, userId)
    .first<{ hit: number }>();
  if (seen) return c.json({ error: 'already_reported' }, 409);

  await c.env.DB.prepare(
    'INSERT INTO bank_file_reports (file_id, user_id, created_at) VALUES (?, ?, ?)'
  )
    .bind(fileId, userId, now())
    .run();

  const t = now();
  await c.env.DB.prepare(
    `UPDATE bank_files
     SET reports = reports + 1,
         hidden_at = CASE WHEN reports + 1 >= ? THEN COALESCE(hidden_at, ?) ELSE hidden_at END
     WHERE id = ?`
  )
    .bind(REPORTS_TO_HIDE, t, fileId)
    .run();

  return c.json({ ok: true }, 201);
});
