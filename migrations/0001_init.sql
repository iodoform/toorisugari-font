CREATE TABLE submissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,               -- 文字コード（例: 3042）
  strokes TEXT NOT NULL,            -- ストロークのJSON
  created_at INTEGER NOT NULL,      -- ミリ秒
  source TEXT NOT NULL,             -- 'site' または 'kiosk:<キーのID>'
  session TEXT,                     -- 一定期間後に消す
  ip TEXT,                          -- 一定期間後に消す
  deleted_at INTEGER
);
CREATE INDEX submissions_code ON submissions (code, created_at);
CREATE INDEX submissions_time ON submissions (created_at);
CREATE INDEX submissions_ip ON submissions (ip, created_at);
CREATE INDEX submissions_session ON submissions (session, created_at);

CREATE TABLE releases (
  version TEXT PRIMARY KEY,         -- 例: 2026.12.24
  cutoff INTEGER NOT NULL,          -- この時刻より前の投稿が対象
  status TEXT NOT NULL,             -- 'pending'（作成・作り直し待ち）または 'published'
  built_at INTEGER                  -- 最後に作成した時刻。一度も作っていなければNULL
);

CREATE TABLE release_glyphs (
  version TEXT NOT NULL,
  code TEXT NOT NULL,
  submission_id TEXT NOT NULL,
  PRIMARY KEY (version, code)
) WITHOUT ROWID;
CREATE INDEX release_glyphs_code ON release_glyphs (code, submission_id);

CREATE TABLE reports (
  id INTEGER PRIMARY KEY,
  submission_id TEXT NOT NULL,
  session TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  handled_at INTEGER,
  UNIQUE (submission_id, session)
);

CREATE TABLE bans (
  ip TEXT PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  reason TEXT NOT NULL
);

CREATE TABLE kiosk_keys (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  disabled_at INTEGER
);
