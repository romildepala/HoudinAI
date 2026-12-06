-- Remote answers: a performer answers from a second device (/control).
-- Apply once against the production database at deploy time (Replit's
-- "Approve and publish" schema review, or the Database SQL runner).
-- Safe to run more than once. Creates new tables only; changes nothing else.

CREATE TABLE IF NOT EXISTS performers (
  id serial PRIMARY KEY,
  username text NOT NULL UNIQUE,
  pin_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamp,
  show_token text NOT NULL UNIQUE,
  code_word text UNIQUE,
  time_limit_seconds integer NOT NULL DEFAULT 30,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS performer_sessions (
  token_hash text PRIMARY KEY,
  performer_id integer NOT NULL,
  expires_at timestamp NOT NULL
);

CREATE TABLE IF NOT EXISTS remote_devices (
  device_key_hash text PRIMARY KEY,
  performer_id integer NOT NULL,
  remote_mode boolean NOT NULL DEFAULT false,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS remote_questions (
  id serial PRIMARY KEY,
  performer_id integer NOT NULL,
  question text NOT NULL,
  answer text,
  expires_at timestamp NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS remote_questions_performer_idx ON remote_questions (performer_id);
