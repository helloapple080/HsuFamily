-- 以預覽版本連結；移除已歸檔照片時保留備份索引，不跟著刪除。
CREATE TABLE portal_originals (
  revision TEXT PRIMARY KEY NOT NULL CHECK (length(revision) = 36),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 22020096),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','ready','archived','removing'))
) STRICT;

-- 最近一次排程結果；不保存例外、雲端位置或帳戶資訊。
CREATE TABLE portal_archive_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at INTEGER NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('local','verified','drive_error','failed'))
) STRICT;
