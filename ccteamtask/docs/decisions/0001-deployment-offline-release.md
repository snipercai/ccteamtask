# 0001 部署载体与离线生产发布（ccteamtask-0001）

## 1. 决策背景与问题

后端 `ccteamtask` 需要在无外网的生产服务器上独立部署。用户明确要求部署文档补充离线生产发布打包步骤，并支持三种部署载体：本地部署（Linux / Windows）、Docker 部署、Kubernetes 部署。

原设计方案 1.4、4.2、14.2、18.4 及 AGENTS/README/规范中明确写着“不使用 Docker/K8s”，与本需求直接冲突。需要明确是否将 Docker/K8s 纳入部署载体，并同步修订相关约束，避免文档之间矛盾。

## 2. 约束条件

- 服务端唯一权威与安全边界不变：权限判断仅在 `app/permissions.py`，写事务与审计规则不变。
- 技术栈不变：Python >=3.12 + FastAPI + Pydantic v2 + 标准库 `sqlite3`（同步）+ uvicorn；不引入 ORM、`aiosqlite`、Redis、消息队列、微服务。2026-12-24 修订：为备份上传表单解析新增纯 Python 依赖 `python-multipart>=0.0.9`（见公共决策 `0003`），随 `pyproject.toml`、`Dockerfile` 与离线 wheelhouse 一同打包。
- SQLite 单文件（WAL）只允许单进程写入：所有部署载体必须保持单进程、单副本；数据库位于本地磁盘或 `ReadWriteOnce` 持久卷，不得放 NFS/SMB。
- TLS 由反向代理或 Ingress 终结；管理员 Token 不进入配置、镜像或清单，仍只在初始化/重置时输出一次并仅存数据库哈希。
- 离线目标服务器无外网，发布产物需一次性携带源码、离线依赖、镜像与部署清单，并支持校验完整性。

## 3. 候选方案

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 维持排除 Docker/K8s，仅补充本地部署与离线打包 | 不改原设计边界 | 不满足用户提出的 Docker/K8s 部署需求 |
| B. 更新设计边界，支持本地/Docker/K8s 三种载体，并以模块决策记录修订 | 满足部署需求；约束清晰；文档一致 | 需同步修改设计方案、规范与多处文档，并维护 `Dockerfile` 与 K8s 清单 |
| C. 仅在部署指南中写 Docker/K8s，不改其他文档 | 改动最小 | 与设计方案、AGENTS、规范等“排除 Docker/K8s”表述持续冲突 |

## 4. 最终决策

采纳方案 B（用户于 2026-12-23 确认）：

1. 后端部署载体支持**本地部署（Linux / Windows）**、**Docker 部署**、**Kubernetes 部署**；Docker/K8s 仅作为**单进程、单副本、本地持久卷**的部署载体，不改变服务端架构与数据流。
2. 继续不引入依赖编排系统的架构能力：多副本/水平扩容、HPA、多节点共享数据库、服务网格、消息队列、微服务、多节点高可用等仍属排除项。
3. 离线生产发布包包含：后端源码（`git archive`，不含 `.env`/数据/缓存）、Linux 与 Windows wheelhouse（覆盖 `pyproject.toml` 全部运行依赖，含 `python-multipart`）、`docker save` 导出的镜像 tar、K8s 部署清单（`namespace`/`configmap`/`pvc`/`deployment`/`service`，不含 Secret）、`SHA256SUMS`。
4. 新增部署资源：`ccteamtask/Dockerfile`、`ccteamtask/.dockerignore`、`ccteamtask/deploy/`（K8s 清单、systemd 模板与说明）。
5. 修订设计方案 1.4、4.2、14.2、18.4、附录 A D15，以及 AGENTS.md、README、`docs/ai/coding-standards.md`、`docs/ai/workflow.md`、后端架构/功能需求/设计概览/安全文档中的 Docker/K8s 排除表述，改为上述“仅作单进程单副本部署载体”的边界。
6. 备份推荐使用 Python 标准库 `sqlite3` 在线备份 API（不依赖 `sqlite3` CLI），同时保留 `sqlite3` CLI 作为可选方式。

## 5. 影响与风险

- 部署指南新增离线打包、本地/Docker/K8s 部署、验证、备份恢复与升级回滚章节；其余业务设计、API、权限、数据库结构不变。
- 维护成本增加：`Dockerfile`、K8s 清单需随依赖或配置变化同步更新。
- 当前环境未安装 Docker、kubectl，且无 Linux systemd 环境：镜像构建/导入/运行、K8s 部署与本地 Linux 服务化部署**尚未实际执行验证**，已在部署指南中明确标注；部署时须按验证表逐项执行并记录结果。
- 多节点集群若误用多副本或共享存储会破坏 SQLite 一致性，已在清单中固定 `replicas: 1` 与 `Recreate` 策略并在文档中强调。

## 6. 决策状态

| 项目 | 内容 |
|---|---|
| 决策编号 | `ccteamtask-0001` |
| 适用模块 | 后端 `ccteamtask`（部署与发布） |
| 状态 | 已采纳 |
| 决策日期 | 2026-12-23 |
| 关联决策 | 设计方案附录 A D15（部署：团队内服务器独立部署，单进程）；修订 1.4、4.2、14.2、18.4 中 Docker/K8s 排除表述 |

## 7. 参考资料

- [`../../../docs/ccteamtask设计方案V1.5.md`](../../../docs/ccteamtask设计方案V1.5.md)
- [`../deployment-guide.md`](../deployment-guide.md)
- [`../architecture.md`](../architecture.md)
- [`../../README.md`](../../README.md)
- [`../../deploy/README.md`](../../deploy/README.md)
