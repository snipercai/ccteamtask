-- 003_recode_tasks.sql
-- 将存量团队任务 code 按前端个人台账任务ID规则重算一次：
-- 根任务 = 任务类型编码-两位序号（同类型按 id 升序）；
-- 子任务 = 父任务ID-两位序号（同父按 id 升序）；无效/缺失任务类型回退 X。
-- 仅对实际发生变化的行写入新的全局 rev，便于前端增量同步。

CREATE TEMP TABLE _recode_types AS
SELECT
  id,
  parent_id,
  CASE
    WHEN code_val <> ''
     AND length(code_val) BETWEEN 1 AND 4
     AND code_val NOT GLOB '*[^A-Z]*' THEN code_val
    WHEN instr(norm, '(') > 0
     AND substr(norm, -1) = ')'
     AND length(substr(norm, instr(norm, '(') + 1, length(norm) - instr(norm, '(') - 1)) BETWEEN 1 AND 4
     AND substr(norm, instr(norm, '(') + 1, length(norm) - instr(norm, '(') - 1) NOT GLOB '*[^A-Z]*'
    THEN substr(norm, instr(norm, '(') + 1, length(norm) - instr(norm, '(') - 1)
    ELSE 'X'
  END AS abbr
FROM (
  SELECT
    id,
    parent_id,
    trim(coalesce(task_type, '')) AS code_val,
    replace(replace(trim(coalesce(task_type, '')), '（', '('), '）', ')') AS norm
  FROM tasks
);

CREATE TEMP TABLE _recode_codes AS
WITH RECURSIVE tree(id, new_code) AS (
  SELECT
    t.id,
    printf(
      '%s-%02d',
      t.abbr,
      (SELECT COUNT(*) FROM _recode_types s
        WHERE s.parent_id IS NULL AND s.abbr = t.abbr AND s.id <= t.id)
    )
  FROM _recode_types t
  WHERE t.parent_id IS NULL
  UNION ALL
  SELECT
    c.id,
    printf(
      '%s-%02d',
      tree.new_code,
      (SELECT COUNT(*) FROM _recode_types s
        WHERE s.parent_id = c.parent_id AND s.id <= c.id)
    )
  FROM _recode_types c
  JOIN tree ON c.parent_id = tree.id
)
SELECT id, new_code FROM tree;

CREATE TEMP TABLE _recode_changed AS
SELECT t.id
FROM tasks t
JOIN _recode_codes m ON m.id = t.id
WHERE t.code <> m.new_code;

UPDATE tasks
SET code = '__recode__' || id
WHERE id IN (SELECT id FROM _recode_codes);

UPDATE tasks
SET code = (SELECT m.new_code FROM _recode_codes m WHERE m.id = tasks.id)
WHERE id IN (SELECT id FROM _recode_codes);

UPDATE meta
SET value = value + 1
WHERE key = 'rev' AND EXISTS (SELECT 1 FROM _recode_changed);

UPDATE tasks
SET rev = (SELECT value FROM meta WHERE key = 'rev')
WHERE id IN (SELECT id FROM _recode_changed);

DROP TABLE _recode_changed;
DROP TABLE _recode_codes;
DROP TABLE _recode_types;
