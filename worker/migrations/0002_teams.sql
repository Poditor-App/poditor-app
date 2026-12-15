-- v0.4.0 teams: three per-show roles (producer, talent, guest), invites, guest
-- episode lists, and each person's own Drive export locations.

-- Old role names map onto the new ones. Until now only owners were created.
CREATE TABLE show_members_new (
  show_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('producer', 'talent', 'guest')),
  episode_ids TEXT,          -- guests only: JSON array of the episodes they can see
  added_by TEXT,
  added_at TEXT NOT NULL,
  PRIMARY KEY (show_id, email)
);
INSERT INTO show_members_new (show_id, email, role, added_by, added_at)
  SELECT show_id, email,
    CASE role WHEN 'owner' THEN 'producer' WHEN 'producer' THEN 'producer' WHEN 'viewer' THEN 'guest' ELSE 'talent' END,
    added_by, added_at
  FROM show_members;
DROP TABLE show_members;
ALTER TABLE show_members_new RENAME TO show_members;
CREATE INDEX show_members_by_email ON show_members (email);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,       -- random, used in the invite link
  show_id TEXT NOT NULL,
  email TEXT NOT NULL,       -- only this Google account can accept it
  role TEXT NOT NULL CHECK (role IN ('producer', 'talent', 'guest')),
  episode_ids TEXT,
  invited_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (show_id, email)
);
CREATE INDEX invites_by_email ON invites (email);

-- Where each person's own "Save to Drive" put a show or episode. A teammate's
-- Drive folder can't be opened by anyone else's copy of the app.
CREATE TABLE drive_links (
  email TEXT NOT NULL,
  item_id TEXT NOT NULL,     -- show or episode id
  folder_id TEXT,
  doc_id TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (email, item_id)
);

-- Until now only the show's creator could save to Drive, so their existing
-- folders and docs become their own links.
INSERT OR IGNORE INTO drive_links (email, item_id, folder_id, doc_id, updated_at)
  SELECT created_by, id, json_extract(data, '$.driveFolderId'), NULL, updated_at
  FROM shows WHERE json_extract(data, '$.driveFolderId') IS NOT NULL;
INSERT OR IGNORE INTO drive_links (email, item_id, folder_id, doc_id, updated_at)
  SELECT s.created_by, e.id, json_extract(e.data, '$.driveFolderId'), json_extract(e.data, '$.driveDocId'), e.updated_at
  FROM episodes e JOIN shows s ON s.id = e.show_id
  WHERE json_extract(e.data, '$.driveFolderId') IS NOT NULL OR json_extract(e.data, '$.driveDocId') IS NOT NULL;
