export const SCHEMA_VERSION = 1;

export const TABLES = `
CREATE TABLE workspace (
  id TEXT PRIMARY KEY,
  settings TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE proposals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspace(id),
  status TEXT NOT NULL CHECK (status IN ('draft','published','viewed','accepted','declined')),
  share_token TEXT NOT NULL UNIQUE CHECK (length(share_token) >= 32),
  is_demo INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  draft TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  draft_dirty INTEGER NOT NULL DEFAULT 1,
  revision_open INTEGER NOT NULL DEFAULT 0,
  current_version_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE proposal_versions (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  content TEXT NOT NULL,
  studio TEXT NOT NULL,
  suggested_total_minor INTEGER NOT NULL CHECK (suggested_total_minor >= 0),
  full_total_minor INTEGER NOT NULL CHECK (full_total_minor >= 0),
  published_at TEXT NOT NULL,
  UNIQUE (proposal_id, number)
) STRICT;

CREATE TABLE configurations (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES proposal_versions(id) ON DELETE CASCADE,
  client_name TEXT NOT NULL,
  message TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX configurations_proposal ON configurations(proposal_id);
CREATE INDEX configurations_version ON configurations(version_id);

CREATE TABLE acceptances (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE RESTRICT,
  version_id TEXT NOT NULL UNIQUE REFERENCES proposal_versions(id) ON DELETE RESTRICT,
  client_name TEXT NOT NULL CHECK (length(client_name) > 0),
  snapshot TEXT NOT NULL,
  accepted_at TEXT NOT NULL
) STRICT;
CREATE INDEX acceptances_proposal ON acceptances(proposal_id);

CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX activity_proposal ON activity(proposal_id, created_at);
CREATE INDEX activity_recent ON activity(created_at);
`;

/**
 * Published versions and acceptances never change. A version may only disappear when its
 * proposal does, and the foreign key above stops that once anything was accepted.
 */
export const GUARDS = `
CREATE TRIGGER versions_no_update BEFORE UPDATE ON proposal_versions
BEGIN SELECT RAISE(ABORT, 'published versions are immutable'); END;
CREATE TRIGGER versions_no_delete BEFORE DELETE ON proposal_versions
WHEN EXISTS (SELECT 1 FROM proposals WHERE id = OLD.proposal_id)
BEGIN SELECT RAISE(ABORT, 'published versions are immutable'); END;
CREATE TRIGGER acceptances_no_update BEFORE UPDATE ON acceptances
BEGIN SELECT RAISE(ABORT, 'acceptances are immutable'); END;
CREATE TRIGGER acceptances_no_delete BEFORE DELETE ON acceptances
BEGIN SELECT RAISE(ABORT, 'acceptances are immutable'); END;
CREATE TRIGGER activity_no_update BEFORE UPDATE ON activity
BEGIN SELECT RAISE(ABORT, 'activity is append-only'); END;
`;
