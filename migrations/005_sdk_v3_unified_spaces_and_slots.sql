-- SidelineOS-video Migration 005: SDK v3.0 Unified Space Model, Calendar Entity-Slots, Hybrid-Grants & Multi-Pool-Storage
-- Rein additives, idempotentes Standard-SQL (ohne PL/pgSQL-Blöcke); Migrationen 001..004 bleiben unverändert prüfsummenstabil.

-- 1. Media-Reels: Unified Space Owner, Event-Verknüpfung (sideline://calendar/event/<id>) & Storage-Pool-Standort
ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS owner_space_id TEXT NOT NULL DEFAULT '';

ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS event_uri TEXT;

ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS storage_node_id TEXT NOT NULL DEFAULT 'default';

UPDATE mod_video_media_reels
SET owner_space_id = COALESCE(NULLIF(owner_team_id, ''), NULLIF(owner_club_id, ''), '')
WHERE owner_space_id = '';

UPDATE mod_video_media_reels
SET owner_scope = 'space:' || SUBSTRING(owner_scope FROM 6)
WHERE owner_scope LIKE 'club:%';

UPDATE mod_video_media_reels
SET owner_scope = 'space:' || SUBSTRING(owner_scope FROM 6)
WHERE owner_scope LIKE 'team:%';

CREATE INDEX IF NOT EXISTS idx_mod_video_media_reels_owner_space
  ON mod_video_media_reels (owner_space_id);

CREATE INDEX IF NOT EXISTS idx_mod_video_media_reels_event_uri
  ON mod_video_media_reels (event_uri)
  WHERE event_uri IS NOT NULL;

-- 2. Access-Zeilen: Vereinheitlichte space_id & sportartagnostische Tag-Sichtbarkeitsfilter
ALTER TABLE mod_video_team_reel_access
  ADD COLUMN IF NOT EXISTS space_id TEXT NOT NULL DEFAULT '';

ALTER TABLE mod_video_team_reel_access
  ADD COLUMN IF NOT EXISTS allowed_tags_json JSONB;

UPDATE mod_video_team_reel_access
SET space_id = team_id
WHERE space_id = '' AND team_id <> '';

CREATE INDEX IF NOT EXISTS idx_mod_video_access_space
  ON mod_video_team_reel_access (space_id);

-- 3. Granulare Video-Freigaben: Vereinheitlichung auf PrincipalRef (user:, space:, space-role:) + Hybrid-Link zu core.resource_grants
ALTER TABLE mod_video_shares
  ADD COLUMN IF NOT EXISTS core_grant_id TEXT;

ALTER TABLE mod_video_shares
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

UPDATE mod_video_shares
SET target_scope = 'space:' || SUBSTRING(target_scope FROM 6)
WHERE target_scope LIKE 'team:%';

UPDATE mod_video_shares
SET target_scope = 'space:' || SUBSTRING(target_scope FROM 6)
WHERE target_scope LIKE 'club:%';

-- 4. Saisons, Schemata & Smart Playlists: Einheitliche space_id (verlustfreie 1:1-Übernahme der bisherigen team_id)
ALTER TABLE mod_video_seasons
  ADD COLUMN IF NOT EXISTS space_id TEXT NOT NULL DEFAULT '';

UPDATE mod_video_seasons
SET space_id = team_id
WHERE space_id = '' AND team_id <> '';

CREATE INDEX IF NOT EXISTS idx_mod_video_seasons_space
  ON mod_video_seasons (space_id);

ALTER TABLE mod_video_team_schemas
  ADD COLUMN IF NOT EXISTS space_id TEXT NOT NULL DEFAULT '';

UPDATE mod_video_team_schemas
SET space_id = team_id
WHERE space_id = '' AND team_id <> '';

ALTER TABLE mod_video_playlists
  ADD COLUMN IF NOT EXISTS space_id TEXT NOT NULL DEFAULT '';

UPDATE mod_video_playlists
SET space_id = team_id
WHERE space_id = '' AND team_id <> '';

CREATE INDEX IF NOT EXISTS idx_mod_video_playlists_space
  ON mod_video_playlists (space_id);

-- 5. Space-Registry: Vereinheitlichung der bekannten Spaces für Multi-Space-Übersichten
ALTER TABLE mod_video_club_teams_registry
  ADD COLUMN IF NOT EXISTS space_id TEXT NOT NULL DEFAULT '';

UPDATE mod_video_club_teams_registry
SET space_id = team_id
WHERE space_id = '' AND team_id <> '';
