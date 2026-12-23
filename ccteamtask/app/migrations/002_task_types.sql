-- 002_task_types.sql：全局任务类型元数据；扩展审计实体类型支持 task_type

CREATE TABLE task_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO task_types (code, name, created_by, created_at) VALUES
  ('DS', '数据安全', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('PO', '平台运维', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('PD', '平台研发', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('DT', '传输通道', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('PM', '项目管理', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('SP', '专项任务', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('OM', '运营管理', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('TM', '团队管理', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('CP', '党建纪检', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('GA', '综合事务', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('IM', '个人事务', 0, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));

-- SQLite 不支持修改 CHECK 约束，重建审计表以允许 entity_type='task_type'
CREATE TABLE audit_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','user','task_type')),
  entity_id INTEGER NOT NULL,
  entity_label TEXT,
  changes TEXT,
  note TEXT
);
INSERT INTO audit_log_new (id, at, actor_id, actor_name, action, entity_type, entity_id, entity_label, changes, note)
SELECT id, at, actor_id, actor_name, action, entity_type, entity_id, entity_label, changes, note FROM audit_log;
DROP TABLE audit_log;
ALTER TABLE audit_log_new RENAME TO audit_log;
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id, id);
