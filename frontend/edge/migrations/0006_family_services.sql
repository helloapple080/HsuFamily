-- 舊照片索引保留。新圖只用不可重用的隨機版本鍵，預留及刪除中均占空間。
CREATE TABLE portal_gallery (
  kind TEXT NOT NULL CHECK (kind IN ('members','events','worship','itineraries','household')),
  record_id TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND CASE WHEN kind = 'members' THEN 1 ELSE 5 END),
  revision TEXT NOT NULL UNIQUE CHECK (length(revision) = 36),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 300000),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','ready','removing')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  record_ref TEXT GENERATED ALWAYS AS (CASE WHEN kind <> 'household' THEN record_id END) VIRTUAL,
  note_ref TEXT GENERATED ALWAYS AS (CASE WHEN kind = 'household' THEN record_id END) VIRTUAL,
  PRIMARY KEY (kind, record_id, slot),
  FOREIGN KEY (kind, record_ref) REFERENCES portal_records(kind, id) ON DELETE RESTRICT,
  FOREIGN KEY (note_ref) REFERENCES portal_household_notes(id) ON DELETE RESTRICT
) STRICT;
CREATE INDEX portal_gallery_note ON portal_gallery(note_ref);
CREATE INDEX portal_gallery_record ON portal_gallery(kind, record_ref);

-- 只存偏好；收件人每次從有效、已綁定的登入資格取得。
CREATE TABLE portal_reminders (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES portal_access(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version BETWEEN 2 AND 9007199254740991),
  preferences TEXT NOT NULL CHECK (json_valid(preferences) AND length(preferences) <= 512)
) STRICT;

-- 撤權或身分異動後，舊訂閱不能自動復活；保留版本以擋下未更新的分頁。
CREATE TRIGGER portal_cancel_reminders
AFTER UPDATE OF active, email, access_subject ON portal_access
WHEN NEW.active = 0 OR NEW.email IS NOT OLD.email OR NEW.access_subject IS NOT OLD.access_subject
BEGIN
  UPDATE portal_reminders SET version = version + 1, preferences = '{"categories":[],"leadDays":7}'
    WHERE user_id = OLD.id;
END;
