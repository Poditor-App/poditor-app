-- Poditor data. Each show and episode is stored as a JSON document plus the
-- columns the Worker needs for access checks and conflict detection.

CREATE TABLE users (
  email TEXT PRIMARY KEY,
  name TEXT,
  imported_at TEXT,          -- set once the one-time Drive import has run
  created_at TEXT NOT NULL
);

CREATE TABLE shows (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,        -- the Show object as JSON
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- Who can see and edit a show. v0.2 only creates owners; the other roles are
-- ready for the team features.
CREATE TABLE show_members (
  show_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'producer', 'host', 'editor', 'viewer')),
  added_by TEXT,
  added_at TEXT NOT NULL,
  PRIMARY KEY (show_id, email)
);
CREATE INDEX show_members_by_email ON show_members (email);

CREATE TABLE episodes (
  id TEXT PRIMARY KEY,
  show_id TEXT NOT NULL,
  data TEXT NOT NULL,        -- the Episode object as JSON
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX episodes_by_show ON episodes (show_id);
