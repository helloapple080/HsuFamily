-- 專用備援庫；禁止在入口網的主資料庫執行。
CREATE TABLE vault_files (
  name TEXT PRIMARY KEY NOT NULL,
  digest TEXT NOT NULL CHECK(length(digest)=64),
  bytes INTEGER NOT NULL CHECK(bytes>0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
  replicated_at INTEGER
) STRICT;
CREATE TABLE vault_parts (
  name TEXT NOT NULL REFERENCES vault_files(name) ON DELETE RESTRICT,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (name,part)
) STRICT;
