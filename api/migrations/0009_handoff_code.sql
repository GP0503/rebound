-- A short code for the handoff. A student can read it under the QR image and
-- the other student can type it when the camera does not work.
ALTER TABLE exchanges ADD COLUMN handoff_code TEXT;
