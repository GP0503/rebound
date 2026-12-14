-- Course banks: one bank per course code. Any student can open a bank, and any
-- student can add a past paper or a note to it.

CREATE TABLE course_banks (
  id         TEXT PRIMARY KEY,
  -- The code is the key: upper case, letters and digits only. It stops two
  -- banks for the same course.
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  branch     TEXT,
  semester   INTEGER,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_banks_recent ON course_banks(created_at);

-- One row per file. The file itself lives in KV under docs/<uuid>.<ext>.
CREATE TABLE bank_files (
  id         TEXT PRIMARY KEY,
  bank_id    TEXT NOT NULL REFERENCES course_banks(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'pyq' CHECK (kind IN ('pyq','notes','other')),
  exam_type  TEXT CHECK (exam_type IN ('mid','end','other')),
  year       INTEGER,
  key        TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  mime       TEXT NOT NULL,
  reports    INTEGER NOT NULL DEFAULT 0,
  hidden_at  INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_bank_files_bank ON bank_files(bank_id, created_at);
CREATE INDEX idx_bank_files_user ON bank_files(user_id);

-- One report per student per file. Three reports hide a file from the bank
-- until a moderator looks at it.
CREATE TABLE bank_file_reports (
  file_id    TEXT NOT NULL REFERENCES bank_files(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (file_id, user_id)
);
