# 开发协作说明（CONTRIBUTING）

本文档面向参与本项目的开发人员。AI 研发行为规范见 [`docs/ai/README.md`](docs/ai/README.md) 与 [`AGENTS.md`](AGENTS.md)，两者职责不同，不应混用。

## 项目现状

项目处于初始化阶段，业务代码尚未创建。开始开发前请先阅读：

- [`ccteamtask设计方案V1.5.md`](docs/design/ccteamtask设计方案V1.5.md)（需求、设计、API、权限与里程碑的权威依据）
- [`README.md`](README.md)
- 按开发模块查阅对应开发指南：[后端开发指南](docs/development/ccteamtask/development-guide.md) / [前端开发指南](docs/development/dsh-ccteamtask/development-guide.md)

## 开发流程

1. 在 GitHub 仓库 <https://github.com/snipercai/ccteamtask> 确认或提出问题/需求。
2. 基于默认分支 `master` 创建功能分支，分支名清晰表达用途（例如 `feature/backend-auth`）。
3. 按设计方案第十五章阶段（M0–M7）推进；每阶段先分析再修改代码，保持范围聚焦。
4. 修改代码时补充或更新对应测试，并同步更新受影响文档。
5. 提交 Pull Request，说明变更内容、验证方式与影响范围；涉及设计方案调整时先确认设计冲突。

> 分支保护、CI 与发布流程尚未建立；上述流程为当前约定，后续建立自动化后同步更新本文件。

## 提交与 PR 要求

- 提交信息简洁说明变更目的与范围，避免包含无关改动。
- 一个 PR 聚焦一件事，不混合无关重构或功能。
- PR 中如实说明已执行的检查与未执行的检查；不得将未验证内容描述为通过。
- 不提交真实 Token、密钥、`.env`、SQLite 数据库文件、`node_modules/` 等（见 [`.gitignore`](.gitignore)）。
- 前端 `dsh-ccteamtask/lib/client.js` 是构建产物，按设计方案需提交，不应加入忽略规则。

## 代码与测试约定

- 编码、架构与安全约束见 [`docs/ai/coding-standards.md`](docs/ai/coding-standards.md) 与 [`docs/ai/security-standards.md`](docs/ai/security-standards.md)。
- 后端使用 Python 3.12、FastAPI、Pydantic v2、标准库 `sqlite3`（同步）、pytest；路由使用同步 `def`，不引入 ORM 与设计方案排除的基础设施。
- 前端沿用 `snipercai/dsh-task-ledger` 的技术栈（React 18 + Dexie + Zustand + esbuild），团队功能集中在新增目录中，不大规模移动原有文件。
- 测试范围与场景按模块见 [后端测试计划](docs/testing/ccteamtask/test-plan.md) / [前端测试计划](docs/testing/dsh-ccteamtask/test-plan.md)；测试框架与命令在代码创建后补充到对应模块开发指南。
- 项目文档按模块维护：公共规范在 [`docs/ai/`](docs/ai/README.md)，设计/开发/测试/部署文档分别在 `docs/<类型>/ccteamtask/` 与 `docs/<类型>/dsh-ccteamtask/`，详见 [`docs/README.md`](docs/README.md)。

## 重点评审项

代码评审请重点关注高风险区域：

- `ccteamtask/app/db.py` 迁移（只追加）、`app/permissions.py`（权限唯一权威）、`task_service.py` 事务边界、`auth.py`（Token 哈希与校验）。
- 审计是否与业务写入同事务、是否只追加。
- 前端 `db.ts` 两库定义与迁移、`auth/tokenStore.ts` 的 Token/identity 存储、`cordis.patch.yml` 与插件 id 四处一致。
- 是否触碰旧个人库（不打开、不迁移、不删除）或个人数据上传服务端。

## 问题反馈

使用 GitHub Issues，优先使用仓库内的 Issue 模板。报告缺陷时请说明复现步骤、预期结果、实际结果及环境信息。
