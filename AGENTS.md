# AGENTS.md

本文件是 AI 参与本项目研发的**指令入口**。项目级 AI 研发规范的权威位置是 [`docs/ai/`](docs/ai/README.md)，本文件只提供入口与必要指引，不重复维护规范正文。

## 开始任务前必须阅读

1. [`docs/ai/README.md`](docs/ai/README.md)（规范索引、阅读顺序、术语约定）
2. [`docs/ai/principles.md`](docs/ai/principles.md) 与 [`docs/ai/workflow.md`](docs/ai/workflow.md)
3. 按任务类型阅读相关专项规范：
   - 代码：`coding-standards.md`
   - 测试：`testing-standards.md`
   - 文档：`documentation-standards.md`
   - 安全与敏感操作：`security-standards.md`
   - 规范维护：`maintenance.md`
4. 与任务相关的设计方案章节与实际代码/配置（如已存在）：[`ccteamtask设计方案V1.5.md`](docs/design/ccteamtask设计方案V1.5.md)、[`README.md`](README.md)
5. 按任务所属模块查阅对应文档：后端见 [`design/ccteamtask/README.md`](docs/design/ccteamtask/README.md)、[`development/ccteamtask/README.md`](docs/development/ccteamtask/README.md)、[`testing/ccteamtask/README.md`](docs/testing/ccteamtask/README.md)、[`deployment/ccteamtask/README.md`](docs/deployment/ccteamtask/README.md)；前端见 [`design/dsh-ccteamtask/README.md`](docs/design/dsh-ccteamtask/README.md)、[`development/dsh-ccteamtask/README.md`](docs/development/dsh-ccteamtask/README.md)、[`testing/dsh-ccteamtask/README.md`](docs/testing/dsh-ccteamtask/README.md)、[`deployment/dsh-ccteamtask/README.md`](docs/deployment/dsh-ccteamtask/README.md)。公共规范仅在 `docs/ai/`，模块文档不混写。

## 项目关键约束（摘要，权威内容见设计方案与 docs/ai）

- **项目现状**：M0–M6 代码与 M7 文档已落地（后端 `ccteamtask/` pytest 66 项通过；前端 `dsh-ccteamtask/` 构建通过；DSH 宿主内界面手工验收尚未执行）。不得把尚未验证的内容描述为已通过；不得编造命令、字段或测试结果。
- **服务端是唯一权威**：团队数据只能通过服务端 API 写入；权限判断只在 `ccteamtask/app/permissions.py` 实现；写操作在同一事务内完成权限校验、数据修改、`rev` 自增与审计写入。
- **权限与身份硬约束**：三级固定角色不可更改；系统管理员不得被指派为任务负责人；负责人只能通过创建时指定或 `/assign` 变更；Token 明文只返回一次，服务端只存哈希，日志/错误/文档不得出现明文或哈希。
- **数据隔离**：个人库与团队缓存库均按 `userId` 隔离；不打开、不迁移、不删除旧个人库；团队缓存只读；个人数据永不上传；`taskExt` 永不上传。
- **技术边界**：不引入设计方案明确排除的技术（SQLAlchemy、Alembic、Redis、Celery、Docker、K8s、消息队列、微服务、多节点、`aiosqlite`、分发/签收/拒绝流程等）。
- **高风险操作先确认**：删除、移动、重命名既有文件，修改既有配置/数据库迁移，执行不可逆或影响服务的操作前，先说明原因与影响并取得用户明确授权。
- **分阶段推进**：按设计方案第十五章 M0–M7 执行，每阶段结束按固定格式汇报；未满足验收不进入下一阶段。
- **真实交付**：验证结果必须区分已通过 / 未通过 / 未执行及原因；涉及既有文件不得擅自覆盖有效内容。
- **文档分模块维护**：公共规范与跨模块说明不分模块；设计、开发、测试、部署/安装及模块专属决策分别维护在 `ccteamtask` 与 `dsh-ccteamtask` 各自文档中，不把两个模块内容混写。

## 规范优先级

用户明确要求与授权边界 > 项目已有有效约定与设计方案 > `docs/ai/` 规范 > 通用规范。出现冲突时先指出冲突并请求确认，不得自行选择性忽略。
