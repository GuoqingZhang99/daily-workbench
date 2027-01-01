PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS item (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('goal','plan','project','task','book','note','life','feedback')),
  parent TEXT REFERENCES item(id),
  title TEXT NOT NULL, state TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 3),
  start TEXT, due TEXT, details TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(details)),
  rev INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL, updated TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  CHECK(start IS NULL OR due IS NULL OR start<=due),
  CHECK(parent IS NULL OR parent<>id)
) STRICT;
CREATE INDEX IF NOT EXISTS scope_items ON item(kind,archived,state,due);
CREATE INDEX IF NOT EXISTS children ON item(parent,state);
CREATE TABLE IF NOT EXISTS edge (
  src TEXT NOT NULL REFERENCES item(id), dst TEXT NOT NULL REFERENCES item(id),
  role TEXT NOT NULL CHECK(role IN ('related','depends','responds','supports')),
  PRIMARY KEY(src,dst,role), CHECK(src<>dst)
) STRICT;
CREATE INDEX IF NOT EXISTS inverse ON edge(dst,role);
CREATE TABLE IF NOT EXISTS progress (
  id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES item(id),
  result TEXT NOT NULL, evidence TEXT NOT NULL, blocker TEXT NOT NULL,
  effective TEXT NOT NULL, confirmed TEXT NOT NULL, actor TEXT NOT NULL, source TEXT REFERENCES item(id),
  source_rev INTEGER, source_hash TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS progress_project ON progress(project,confirmed);
CREATE TABLE IF NOT EXISTS slot (
  id TEXT PRIMARY KEY, target TEXT NOT NULL REFERENCES item(id),
  day TEXT NOT NULL, time TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
  rev INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE INDEX IF NOT EXISTS booked ON slot(day,time);
CREATE TABLE IF NOT EXISTS commitment (
  id TEXT PRIMARY KEY, unit TEXT NOT NULL CHECK(unit IN ('day','week')),
  first TEXT NOT NULL, target TEXT NOT NULL REFERENCES item(id),
  active INTEGER NOT NULL DEFAULT 1, joined TEXT NOT NULL, changed TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
  UNIQUE(unit,first,target)
) STRICT;
CREATE TABLE IF NOT EXISTS baseline (
  unit TEXT NOT NULL, first TEXT NOT NULL, targets TEXT NOT NULL CHECK(json_valid(targets)),
  created TEXT NOT NULL, PRIMARY KEY(unit,first)
) STRICT;
CREATE TABLE IF NOT EXISTS review (
  id TEXT PRIMARY KEY, unit TEXT NOT NULL, first TEXT NOT NULL, version INTEGER NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  reflection TEXT NOT NULL, followup TEXT NOT NULL, confirmed TEXT NOT NULL,
  UNIQUE(unit,first,version)
) STRICT;
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY, target TEXT NOT NULL REFERENCES item(id), project TEXT REFERENCES item(id),
  kind TEXT NOT NULL, day TEXT NOT NULL, at TEXT NOT NULL, note TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0, start_at TEXT, end_at TEXT, value INTEGER
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_running ON activity((1)) WHERE kind='timer' AND end_at IS NULL;
CREATE INDEX IF NOT EXISTS activity_day ON activity(day,kind);
-- Older reading activities have no unit evidence. Do not infer one from
-- today's bookmark or change the original activity row.
CREATE TABLE IF NOT EXISTS reading_unit (
  activity_id TEXT PRIMARY KEY REFERENCES activity(id),
  unit TEXT NOT NULL CHECK(length(trim(unit))>0)
) STRICT;
CREATE TABLE IF NOT EXISTS body (
  target TEXT PRIMARY KEY REFERENCES item(id), file TEXT NOT NULL UNIQUE, hash TEXT NOT NULL,
  rev INTEGER NOT NULL, status TEXT NOT NULL, updated TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS journal (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, day TEXT NOT NULL, actor TEXT NOT NULL,
  op TEXT NOT NULL, target TEXT, was TEXT, state TEXT, parent TEXT, description TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS j_target ON journal(target,seq);
CREATE INDEX IF NOT EXISTS j_period ON journal(day,op);
-- Each result belongs to a specific completion, even across reopenings.
-- Its journal row carries the workspace actor, project and recording time.
CREATE TABLE IF NOT EXISTS task_result (
  seq INTEGER PRIMARY KEY REFERENCES journal(seq),
  task TEXT NOT NULL REFERENCES item(id),
  completion INTEGER NOT NULL REFERENCES journal(seq),
  result TEXT NOT NULL, evidence TEXT NOT NULL,
  source TEXT REFERENCES item(id), source_rev INTEGER, source_hash TEXT,
  CHECK(completion < seq)
) STRICT;
CREATE INDEX IF NOT EXISTS task_result_completion ON task_result(task,completion);
CREATE TABLE IF NOT EXISTS receipt (
  request TEXT PRIMARY KEY, digest TEXT NOT NULL, result TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS proposal (
  id TEXT PRIMARY KEY, created TEXT NOT NULL, expires TEXT NOT NULL, epoch INTEGER NOT NULL,
  actions TEXT NOT NULL CHECK(json_valid(actions)), summary TEXT NOT NULL, origin TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
) STRICT;
CREATE TABLE IF NOT EXISTS event_batch (
  version INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, affected TEXT NOT NULL
) STRICT;
-- The eight layouts share one revision of execution notes and follow-ups.
-- No row is needed until the first write, including on a pre-existing desk.
CREATE TABLE IF NOT EXISTS home_details (
  id INTEGER PRIMARY KEY CHECK(id=1),
  rev INTEGER NOT NULL CHECK(rev>=1),
  data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;
-- Fields owned by the regular desk are resolved by identity, never copied into attributes.
CREATE TABLE IF NOT EXISTS folio (
  id TEXT PRIMARY KEY, db TEXT NOT NULL, title TEXT,
  attributes TEXT NOT NULL CHECK(json_valid(attributes)), content TEXT NOT NULL DEFAULT '',
  created TEXT NOT NULL, updated TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
  retired INTEGER NOT NULL DEFAULT 0 CHECK(retired IN (0,1))
) STRICT;
CREATE INDEX IF NOT EXISTS by_collection ON folio(db,retired,updated);
CREATE TABLE IF NOT EXISTS folio_link (
  a TEXT NOT NULL REFERENCES folio(id), af TEXT NOT NULL,
  b TEXT NOT NULL REFERENCES folio(id), bf TEXT NOT NULL,
  PRIMARY KEY(a,af,b,bf), CHECK(a<>b)
) STRICT;
CREATE INDEX IF NOT EXISTS paired_links ON folio_link(b,bf);
CREATE TABLE IF NOT EXISTS folio_settings (
  name TEXT PRIMARY KEY, config TEXT NOT NULL CHECK(json_valid(config))
) STRICT;
CREATE TABLE IF NOT EXISTS folio_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, version INTEGER NOT NULL,
  at TEXT NOT NULL, source TEXT NOT NULL, affected TEXT NOT NULL CHECK(json_valid(affected))
) STRICT;
CREATE TABLE IF NOT EXISTS folio_runs (
  db TEXT NOT NULL, period TEXT NOT NULL, at TEXT NOT NULL, target TEXT, PRIMARY KEY(db,period)
) STRICT;
PRAGMA user_version=1;
