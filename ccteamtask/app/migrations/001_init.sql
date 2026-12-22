-- 001_init.sql：初始表结构（只追加，已发布不可修改）
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
INSERT INTO meta(key, value) VALUES ('rev', 0), ('root_seq', 0);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('system_admin','task_admin','task_owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','deleted')),
  token_hash TEXT UNIQUE,
  token_prefix TEXT,
  token_status TEXT NOT NULL DEFAULT 'none' CHECK (token_status IN ('active','disabled','none')),
  token_reset_at TEXT,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_users_name ON users(name) WHERE status <> 'deleted';

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  parent_id INTEGER REFERENCES tasks(id),
  child_seq INTEGER NOT NULL DEFAULT 0,
  -- 业务字段以个人版任务模型为准映射为 snake_case
  name TEXT NOT NULL,
  task_type TEXT,
  task_tag TEXT,
  status TEXT NOT NULL,
  planned_date TEXT,
  actual_date TEXT,
  workload REAL,
  co_owners TEXT,
  progress TEXT,
  risk_next TEXT,
  deliverable TEXT,
  -- 团队字段
  owner_id INTEGER REFERENCES users(id),
  rev INTEGER NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by INTEGER,
  delete_batch TEXT
);
CREATE INDEX ix_tasks_parent ON tasks(parent_id);
CREATE INDEX ix_tasks_owner ON tasks(owner_id);
CREATE INDEX ix_tasks_rev ON tasks(rev);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','user')),
  entity_id INTEGER NOT NULL,
  entity_label TEXT,
  changes TEXT,
  note TEXT
);
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id, id);
