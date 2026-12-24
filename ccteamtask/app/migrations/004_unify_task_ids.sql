-- 004_unify_task_ids.sql
-- 统一团队任务内部 ID 为 T-YYYYMMDD-XXXXXXXX（首字母 + 7 位 Base32 随机码），
-- 同步迁移 parent_id、任务审计引用，并推进全局 rev 触发客户端刷新。

CREATE TEMP TABLE _task_id_map (
  old_id INTEGER PRIMARY KEY,
  new_id TEXT NOT NULL UNIQUE
);

INSERT INTO _task_id_map (old_id, new_id)
SELECT
  id,
  'T-' || replace(substr(created_at, 1, 10), '-', '') || '-' ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 1 + ((random() & 9223372036854775807) % 26), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1) ||
  substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 1 + ((random() & 9223372036854775807) % 32), 1)
FROM tasks;

CREATE TABLE tasks_new (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  parent_id TEXT REFERENCES tasks_new(id),
  child_seq INTEGER NOT NULL DEFAULT 0,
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

INSERT INTO tasks_new (
  id, code, parent_id, child_seq, name, task_type, task_tag, status,
  planned_date, actual_date, workload, co_owners, progress, risk_next,
  deliverable, owner_id, rev, created_by, created_at, updated_by,
  updated_at, deleted_at, deleted_by, delete_batch
)
SELECT
  m.new_id, t.code, pm.new_id, t.child_seq, t.name, t.task_type, t.task_tag, t.status,
  t.planned_date, t.actual_date, t.workload, t.co_owners, t.progress, t.risk_next,
  t.deliverable, t.owner_id, t.rev, t.created_by, t.created_at, t.updated_by,
  t.updated_at, t.deleted_at, t.deleted_by, t.delete_batch
FROM tasks t
JOIN _task_id_map m ON m.old_id = t.id
LEFT JOIN _task_id_map pm ON pm.old_id = t.parent_id;

DROP TABLE tasks;
ALTER TABLE tasks_new RENAME TO tasks;
CREATE INDEX ix_tasks_parent ON tasks(parent_id);
CREATE INDEX ix_tasks_owner ON tasks(owner_id);
CREATE INDEX ix_tasks_rev ON tasks(rev);

CREATE TABLE audit_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','user','task_type')),
  entity_id TEXT NOT NULL,
  entity_label TEXT,
  changes TEXT,
  note TEXT
);

INSERT INTO audit_log_new (
  id, at, actor_id, actor_name, action, entity_type, entity_id,
  entity_label, changes, note
)
SELECT
  a.id, a.at, a.actor_id, a.actor_name, a.action, a.entity_type,
  CASE
    WHEN a.entity_type = 'task' THEN (
      SELECT m.new_id FROM _task_id_map m WHERE m.old_id = CAST(a.entity_id AS INTEGER)
    )
    ELSE CAST(a.entity_id AS TEXT)
  END,
  a.entity_label, a.changes, a.note
FROM audit_log a;

DROP TABLE audit_log;
ALTER TABLE audit_log_new RENAME TO audit_log;
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id, id);

UPDATE meta SET value = value + 1 WHERE key = 'rev';
UPDATE tasks SET rev = (SELECT value FROM meta WHERE key = 'rev');

DROP TABLE _task_id_map;
