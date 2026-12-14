-- Wanted board: a student asks for a book or set of notes, other students answer.

CREATE TABLE wanted (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  kind        TEXT NOT NULL CHECK (kind IN ('book','notes')),
  title       TEXT NOT NULL,
  author      TEXT,
  course_code TEXT,
  max_price   INTEGER,
  note        TEXT,
  branches    TEXT NOT NULL DEFAULT '[]',
  semesters   TEXT NOT NULL DEFAULT '[]',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','found','closed')),
  created_at  INTEGER NOT NULL,
  closed_at   INTEGER
);
CREATE INDEX idx_wanted_open ON wanted(status, created_at);
CREATE INDEX idx_wanted_user ON wanted(user_id);

-- One row per student who says "I have this". It stops a second offer from the
-- same person and gives the asker a count.
CREATE TABLE wanted_offers (
  id         TEXT PRIMARY KEY,
  wanted_id  TEXT NOT NULL REFERENCES wanted(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  note       TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (wanted_id, user_id)
);
CREATE INDEX idx_wanted_offers_wanted ON wanted_offers(wanted_id);
