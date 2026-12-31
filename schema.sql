-- Analytics schema on database thedailyscore.
-- Local: psql -d thedailyscore -f schema.sql
-- The product pool never sets search_path to this schema.

CREATE SCHEMA IF NOT EXISTS analytics;

CREATE TABLE IF NOT EXISTS analytics.clients (
  client_id UUID PRIMARY KEY,
  user_id INTEGER,
  has_handle BOOLEAN NOT NULL DEFAULT FALSE,
  environment TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analytics.sessions (
  session_id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES analytics.clients (client_id),
  user_id INTEGER,
  environment TEXT NOT NULL,
  audience TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  last_activity TIMESTAMPTZ NOT NULL,
  arrival TEXT NOT NULL,
  arrival_path TEXT,
  referrer_host TEXT,
  surface TEXT NOT NULL,
  model TEXT,
  manufacturer TEXT,
  operating_system TEXT,
  os_version TEXT,
  is_virtual BOOLEAN,
  user_agent TEXT,
  country TEXT,
  city TEXT,
  CONSTRAINT sessions_audience_check CHECK (audience IN ('guest', 'no_handle', 'profile')),
  CONSTRAINT sessions_arrival_check CHECK (arrival IN ('direct', 'referrer', 'query', 'app_link', 'push', 'oauth')),
  CONSTRAINT sessions_surface_check CHECK (surface IN ('ios_app', 'mobile_site', 'desktop_site', 'partner'))
);

CREATE INDEX IF NOT EXISTS sessions_client_idx ON analytics.sessions (client_id, started_at);

CREATE TABLE IF NOT EXISTS analytics.events (
  event_id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES analytics.sessions (session_id),
  client_id UUID NOT NULL REFERENCES analytics.clients (client_id),
  user_id INTEGER,
  environment TEXT NOT NULL,
  audience TEXT NOT NULL,
  name TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  route TEXT,
  game_slug TEXT,
  gate TEXT,
  score_id INTEGER,
  comment_id INTEGER,
  friendship_id INTEGER,
  surface TEXT NOT NULL,
  element TEXT,
  source TEXT,
  CONSTRAINT events_audience_check CHECK (audience IN ('guest', 'no_handle', 'profile')),
  CONSTRAINT events_surface_check CHECK (surface IN ('ios_app', 'mobile_site', 'desktop_site', 'partner'))
);

CREATE INDEX IF NOT EXISTS events_client_idx ON analytics.events (client_id, occurred_at);
CREATE INDEX IF NOT EXISTS events_name_idx ON analytics.events (name, occurred_at);
CREATE INDEX IF NOT EXISTS events_user_day_idx ON analytics.events (user_id, occurred_at);

ALTER TABLE analytics.events ADD COLUMN IF NOT EXISTS element TEXT;
ALTER TABLE analytics.events ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE analytics.sessions ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE analytics.sessions ADD COLUMN IF NOT EXISTS city TEXT;

ALTER TABLE analytics.sessions DROP CONSTRAINT IF EXISTS sessions_surface_check;
ALTER TABLE analytics.sessions
  ADD CONSTRAINT sessions_surface_check CHECK (surface IN ('ios_app', 'mobile_site', 'desktop_site', 'partner'));

ALTER TABLE analytics.events DROP CONSTRAINT IF EXISTS events_surface_check;
ALTER TABLE analytics.events
  ADD CONSTRAINT events_surface_check CHECK (surface IN ('ios_app', 'mobile_site', 'desktop_site', 'partner'));

UPDATE analytics.events
SET name = 'element_click', element = 'Bug Submission'
WHERE name = 'bug_reported';

UPDATE analytics.events
SET name = 'route_impression'
WHERE name = 'screen_view';

UPDATE analytics.events SET name = 'element_click', element = 'Caption Unblurred' WHERE name = 'caption_unblurred';
UPDATE analytics.events SET name = 'element_click', element = 'Comment Posted' WHERE name = 'comment_posted';
UPDATE analytics.events SET name = 'element_click', element = 'Friend Accepted' WHERE name = 'friend_accepted';
UPDATE analytics.events SET name = 'element_click', element = 'Friend Requested' WHERE name = 'friend_requested';
UPDATE analytics.events SET name = 'element_click', element = 'Game Opened' WHERE name = 'game_opened';
UPDATE analytics.events SET name = 'element_click', element = 'Games Saved' WHERE name = 'games_saved';
UPDATE analytics.events SET name = 'element_click', element = 'Gate Hit' WHERE name = 'gate_hit';
UPDATE analytics.events SET name = 'element_click', element = 'Guest Score Filled' WHERE name = 'guest_score_filed';
UPDATE analytics.events SET name = 'element_click', element = 'Paste Abandoned' WHERE name = 'paste_abandoned';
UPDATE analytics.events SET name = 'element_click', element = 'Profile Created' WHERE name = 'profile_created';
UPDATE analytics.events SET name = 'element_click', element = 'Score Deleted' WHERE name = 'score_deleted';
UPDATE analytics.events SET name = 'element_click', element = 'Score Liked' WHERE name = 'score_liked';
UPDATE analytics.events SET name = 'element_click', element = 'Score Posted' WHERE name = 'score_posted';
UPDATE analytics.events SET name = 'element_click', element = 'TikTok' WHERE name = 'tiktok_link';
UPDATE analytics.events SET name = 'element_click', element = 'Request a game' WHERE name = 'game_requested';
