-- BookBridge initial schema

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT,
  branch        TEXT,
  semester      INTEGER,
  hostel_block  TEXT,
  phone         TEXT,
  rating_avg    REAL NOT NULL DEFAULT 0,
  rating_count  INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE otp_codes (
  id          TEXT PRIMARY KEY,
  email       TEXT NOT NULL,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_otp_email ON otp_codes(email);

CREATE TABLE listings (
  id                 TEXT PRIMARY KEY,
  owner_id           TEXT NOT NULL REFERENCES users(id),
  kind               TEXT NOT NULL CHECK (kind IN ('book','notes')),
  category           TEXT NOT NULL CHECK (category IN ('academic','novel','notes')),
  title              TEXT NOT NULL,
  author             TEXT,
  edition            TEXT,
  description        TEXT,
  course_code        TEXT,
  branches           TEXT NOT NULL DEFAULT '[]',   -- JSON array of branch codes
  semesters          TEXT NOT NULL DEFAULT '[]',   -- JSON array of ints
  mode               TEXT NOT NULL CHECK (mode IN ('sell','lend','both')),
  price              INTEGER NOT NULL DEFAULT 0,   -- paise-free whole rupees; 0 = free
  deposit            INTEGER,
  lend_days          INTEGER,
  condition          TEXT NOT NULL CHECK (condition IN ('new','like_new','good','worn')),
  highlight_density  TEXT CHECK (highlight_density IN ('clean','light','heavy')),
  photos             TEXT NOT NULL DEFAULT '[]',   -- JSON array of URLs/keys
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed','deleted')),
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX idx_listings_status ON listings(status);
CREATE INDEX idx_listings_owner ON listings(owner_id);

CREATE TABLE exchanges (
  id            TEXT PRIMARY KEY,
  listing_id    TEXT NOT NULL REFERENCES listings(id),
  owner_id      TEXT NOT NULL REFERENCES users(id),
  initiator_id  TEXT NOT NULL REFERENCES users(id),
  type          TEXT NOT NULL CHECK (type IN ('buy','lend')),
  status        TEXT NOT NULL DEFAULT 'requested'
                CHECK (status IN ('requested','accepted','declined','cancelled','completed','returned','expired')),
  qr_token      TEXT,
  qr_expires_at INTEGER,
  deposit_amount INTEGER,
  due_at        INTEGER,
  completed_at  INTEGER,
  returned_at   INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX idx_exchanges_listing ON exchanges(listing_id);
CREATE INDEX idx_exchanges_owner ON exchanges(owner_id, status);
CREATE INDEX idx_exchanges_initiator ON exchanges(initiator_id, status);

CREATE TABLE ratings (
  id          TEXT PRIMARY KEY,
  exchange_id TEXT NOT NULL REFERENCES exchanges(id),
  rater_id    TEXT NOT NULL REFERENCES users(id),
  ratee_id    TEXT NOT NULL REFERENCES users(id),
  stars       INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment     TEXT,
  created_at  INTEGER NOT NULL,
  UNIQUE (exchange_id, rater_id)
);

CREATE TABLE wishlists (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  query      TEXT NOT NULL,
  max_price  INTEGER,
  branches   TEXT NOT NULL DEFAULT '[]',
  semesters  TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_wishlists_user ON wishlists(user_id);

CREATE TABLE notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  data       TEXT NOT NULL DEFAULT '{}',
  read_at    INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, created_at);
