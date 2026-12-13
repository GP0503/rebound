-- Photos live in KV. This table is the index: a listing may only point at a
-- photo key that is written here, so a made-up link is refused without reading
-- the image back.

CREATE TABLE photo_keys (
  key        TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
