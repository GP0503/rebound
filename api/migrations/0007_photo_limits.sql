-- Photo limits. The index now remembers who uploaded each photo and how big it
-- is, so the server can cap the space one student uses and can check that a
-- listing only points at its own photos.

ALTER TABLE photo_keys ADD COLUMN owner_id TEXT;
ALTER TABLE photo_keys ADD COLUMN bytes INTEGER NOT NULL DEFAULT 0;

CREATE INDEX idx_photo_keys_owner ON photo_keys(owner_id);
