-- SidelineOS-video Migration 004: Explizites Ownership-Modell, User-Scope & granulares video_shares (#13)
-- Rein additives, idempotentes Standard-SQL (ohne PL/pgSQL-Blöcke), 001..003 bleiben prüfsummenstabil.

ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS created_by_user_id TEXT NOT NULL DEFAULT '';

ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS owner_scope TEXT NOT NULL DEFAULT '';

ALTER TABLE mod_video_media_reels
  ADD COLUMN IF NOT EXISTS storage_prefix TEXT NOT NULL DEFAULT '';

-- Bestehende Datensätze deterministisch auf das explizite Ownership-Modell abbilden
UPDATE mod_video_media_reels
SET created_by_user_id = created_by
WHERE created_by_user_id = '' AND created_by <> '';

UPDATE mod_video_media_reels
SET owner_scope = 'club:' || owner_club_id
WHERE owner_scope = '' AND owner_club_id <> '';

UPDATE mod_video_media_reels
SET owner_scope = 'user:' || created_by_user_id
WHERE owner_scope = '' AND created_by_user_id <> '';

CREATE INDEX IF NOT EXISTS idx_mod_video_media_reels_owner_scope
  ON mod_video_media_reels (owner_scope);

CREATE INDEX IF NOT EXISTS idx_mod_video_media_reels_created_by_user
  ON mod_video_media_reels (created_by_user_id);

-- Granulare Zero-Copy-Freigaben für beliebige Ziel-Scopes (user:<uuid>, team:<id>, club:<id>)
CREATE TABLE IF NOT EXISTS mod_video_shares (
  id TEXT PRIMARY KEY,
  reel_id TEXT NOT NULL REFERENCES mod_video_media_reels(id) ON DELETE CASCADE,
  target_scope TEXT NOT NULL,
  target_label TEXT NOT NULL DEFAULT '',
  permissions_json JSONB NOT NULL DEFAULT '["video:view"]'::jsonb,
  allowed_fields_json JSONB,
  granted_by_user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reel_id, target_scope)
);

CREATE INDEX IF NOT EXISTS idx_mod_video_shares_target_scope
  ON mod_video_shares (target_scope);

CREATE INDEX IF NOT EXISTS idx_mod_video_shares_reel
  ON mod_video_shares (reel_id);
