-- 005_help_feedback.sql：全局帮助文档与用户反馈留言；扩展审计实体类型

CREATE TABLE help_document (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  updated_by INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  author_id INTEGER NOT NULL,
  author_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER NOT NULL,
  closed_at TEXT,
  closed_by INTEGER,
  deleted_at TEXT,
  deleted_by INTEGER
);

CREATE INDEX ix_feedback_created ON feedback(deleted_at, created_at DESC, id DESC);
CREATE INDEX ix_feedback_author ON feedback(author_id);
CREATE INDEX ix_feedback_status ON feedback(status);

-- SQLite 不支持修改 CHECK 约束，重建审计表以允许 help / feedback 实体
CREATE TABLE audit_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('task','user','task_type','help','feedback')),
  entity_id TEXT NOT NULL,
  entity_label TEXT,
  changes TEXT,
  note TEXT
);

INSERT INTO audit_log_new (id, at, actor_id, actor_name, action, entity_type, entity_id, entity_label, changes, note)
SELECT id, at, actor_id, actor_name, action, entity_type, entity_id, entity_label, changes, note FROM audit_log;

DROP TABLE audit_log;
ALTER TABLE audit_log_new RENAME TO audit_log;
CREATE INDEX ix_audit_entity ON audit_log(entity_type, entity_id, id);
