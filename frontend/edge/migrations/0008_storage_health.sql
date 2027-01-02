-- 三種驗證分開回報；只存時間、結果和統計，不保存檔名、路徑或帳號。
CREATE TABLE portal_storage_health (
  source TEXT PRIMARY KEY CHECK (source IN ('mac','cloud','vault')),
  checked_at INTEGER NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('verified','failed','drive_error','local')),
  drive_free INTEGER,
  drive_total INTEGER,
  archive_bytes INTEGER,
  candidates INTEGER,
  reclaim_bytes INTEGER,
  last_success_at INTEGER
) STRICT;

-- 原圖版本與密文摘要相符，才准許離線工具釋放 KV 暫存。
CREATE TABLE portal_vault_receipts (
  revision TEXT PRIMARY KEY NOT NULL REFERENCES portal_originals(revision) ON DELETE CASCADE,
  sha256 TEXT NOT NULL CHECK(length(sha256)=64)
) STRICT;
