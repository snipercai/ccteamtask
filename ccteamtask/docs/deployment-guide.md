# 后端部署指南（ccteamtask）

## 1. 适用范围与当前状态

本文档说明后端模块 `ccteamtask/` 的离线生产发布打包、本地部署（Linux / Windows）、Docker 部署、Kubernetes 部署、配置、验证、备份与升级回滚要求，依据 [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)（下称“设计方案”）第四、七、十、十二章及模块决策 [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md) 整理。前端插件部署与发布指南见 [`../../dsh-ccteamtask/docs/deployment-guide.md`](../../dsh-ccteamtask/docs/deployment-guide.md)。

**当前状态（2026-12-25）**：

- 已通过：后端代码、`pyproject.toml`、CLI 与迁移脚本（`001_init.sql`、`002_task_types.sql`、`003_recode_tasks.sql`、`004_unify_task_ids.sql`、`005_help_feedback.sql`）已落地；本地 `pytest -q` 128 项通过（含统一任务 ID 迁移、任务移动、在线备份/恢复、离线备份上传、安全校验、旧版本迁移、操作记录、调度辅助与旧备份按天清理、GitLab 业务数据迁移校验与三种恢复模式/离线快照/校验和兼容、归档任务彻底删除、帮助文档与反馈留言、SQLite 连接跨线程使用回归测试）；真实 uvicorn HTTP 冒烟（健康检查、认证、CORS 白名单、建任务/指派/归档/恢复/历史）通过；离线 wheelhouse 下载命令（Windows `win_amd64` 与交叉下载 Linux `manylinux2014_x86_64`、Python 3.12，依赖含 `python-multipart>=0.0.9`）已同步更新，Windows 依赖集合下载与临时 venv 离线安装已重新验证（`fastapi`、`pydantic`、`uvicorn`、`multipart` 导入成功），Linux 交叉下载命令未重新执行；Python 标准库 `sqlite3` 在线备份 API 已在临时 WAL 数据库验证。
- 未执行：Docker 镜像构建/导出/加载/运行、Kubernetes 清单 apply 与集群内验证（本机未安装 `docker`、`kubectl`）；本地 Linux systemd 部署（本机为 Windows）；生产反向代理与 HTTPS；生产环境每日定时自动备份的真实等待触发与真实数据恢复；`sqlite3` CLI。
- 未执行项在部署时必须按第 8 节逐项验证并记录结果，不得描述为已通过。

## 2. 部署架构与约束

后端在服务器上独立部署，支持三种部署载体：**本地部署（Linux / Windows）**、**Docker 部署**、**Kubernetes 部署**。三者运行的是同一个单进程 FastAPI + uvicorn 服务，部署载体不改变以下约束：

```text
DSH 宿主（前端插件 dsh-ccteamtask，React 18）
   │  HTTPS + Authorization: Bearer <token>
   ▼
反向代理 / Ingress（TLS 终结，待部署环境确认）
   │
   ▼
ccteamtask 后端：Python >=3.12 + FastAPI + uvicorn + python-multipart（备份上传表单解析），单进程、单副本
   │
   ▼
SQLite 单文件（WAL），本地磁盘或 ReadWriteOnce 持久卷
```

- **单进程单副本**：只能运行一个 uvicorn 进程；不得多 worker、多容器副本、多节点共享同一 `.db` 文件。K8s 必须 `replicas: 1` 且使用 `Recreate` 策略，不得配置 HPA。
- **本地磁盘**：数据库文件与备份必须位于本地磁盘或 `ReadWriteOnce` 持久卷，不得放在 NFS/SMB 等网络文件系统。
- **TLS**：后端不内置 TLS，由反向代理或 Ingress 终结；前端通过 HTTPS 访问。
- **部署载体边界**：Docker/K8s 仅作为单进程、单副本、本地持久卷的部署载体；不引入消息队列、Redis、微服务、多节点高可用或依赖编排系统的业务逻辑（见模块决策 `0001`）。
- 部署资源模板见 [`../deploy/README.md`](../deploy/README.md)、[`../Dockerfile`](../Dockerfile)、[`../deploy/k8s/`](../deploy/k8s/)、[`../deploy/local/ccteamtask.service`](../deploy/local/ccteamtask.service)。

## 3. 部署环境

| 项目 | 要求 | 说明 |
|---|---|---|
| 操作系统 | Linux（systemd）或 Windows | 本地部署两者均给出步骤；容器/K8s 以 Linux 容器为准 |
| Python | >= 3.12（本次验证 3.12.4 / 3.13.2） | 本地部署需预装 Python 与 venv；容器镜像使用 `python:3.12-slim` |
| 后端依赖 | `fastapi>=0.110`、`pydantic>=2.6`、`uvicorn>=0.27`、`python-multipart>=0.0.9`（本次开发环境验证 0.168.4 / 2.14.4 / 0.58.0 / 0.0.26；离线 wheelhouse 验证安装 0.0.37） | 离线部署通过 wheelhouse 安装；`python-multipart` 仅用于备份上传 `multipart/form-data` 解析；开发测试另需 `pytest`、`httpx` |
| 磁盘 | 本地磁盘 | 存放 SQLite 文件、备份与日志；容器使用命名卷或绑定目录，K8s 使用 PVC |
| 反向代理 / Ingress | 支持 HTTPS 与转发 `Authorization` 头 | 具体软件待部署环境确认 |
| Docker（可选） | 构建机需 Docker；目标机需 Docker Engine | 离线目标机只需 `docker load` 导入镜像 tar |
| Kubernetes（可选） | 集群可用，具备默认 StorageClass 或指定 `storageClassName` | 单副本部署；离线环境需在各可能调度节点导入镜像 |
| 备份工具 | 后端自带 Python 标准库 `sqlite3` 备份 API | 不依赖 `sqlite3` CLI；`sqlite3` CLI 方式本机未验证 |

## 4. 配置说明（实际默认值）

配置由 `ccteamtask/.env`（模板 `ccteamtask/.env.example`，`.env` 已 gitignore 不提交）与进程环境变量提供；**进程环境变量优先于 `.env`**。Docker/K8s 中不使用 `.env` 文件，直接通过 `-e` / ConfigMap 注入环境变量。

| 配置项 | 形式 | 默认值 | 说明 |
|---|---|---|---|
| `HOST` | `.env` / 环境变量 | `127.0.0.1` | `python -m app` 监听地址；本地部署建议保持 `127.0.0.1` 由反向代理转发；容器/K8s 内必须设为 `0.0.0.0` |
| `PORT` | `.env` / 环境变量 | `8000` | `python -m app` 监听端口；`uvicorn --port` 可显式覆盖 |
| `DB_PATH` | `.env` / 环境变量 | `ccteamtask/data/ccteamtask.db`（相对代码目录，自动创建目录） | SQLite 文件路径，须在本地磁盘或持久卷；容器/K8s 建议 `/data/ccteamtask.db` |
| `CORS_ORIGINS` | `.env` / 环境变量 | `*`（默认放通所有来源） | 默认 `*`；生产建议改为逗号分隔的来源白名单收紧。允许 `Authorization, Content-Type` 头、GET/POST/PATCH/DELETE/OPTIONS，`allow_credentials=False` |
| `BACKUP_ENABLED` | `.env` / 环境变量 | `true` | 自动备份开关（`true/false`、`1/0` 等） |
| `BACKUP_TIME` | `.env` / 环境变量 | `04:00` | 每日自动备份时间，按服务器本地时区解释，格式 `HH:MM` |
| `BACKUP_DIR` | `.env` / 环境变量 | 数据库文件同级 `backup/`（如 `/data/backup`） | 备份根目录，自动按月写入 `YYYY-MM/` 子目录；须位于本地磁盘或持久卷，备份含 Token 哈希需限制访问权限 |
| `BACKUP_RETENTION_DAYS` | `.env` / 环境变量 | `30` | 旧备份保留天数；成功自动/手工备份后清理更早备份，始终保留最新至少 1 份；`0` 关闭清理 |

- 配置与日志中不得出现 Token 明文、Token 哈希或数据库凭据。
- 当前所有配置项均非敏感信息；管理员 Token 不通过配置下发，仅由 CLI 初始化/重置时输出一次并只在数据库保存哈希，因此部署清单不包含 Secret。
- 默认备份目录在数据库同级 `backup/`：Docker/K8s 使用 `/data/ccteamtask.db` 时自动落到 `/data/backup`（随 `/data` 持久卷保留）；本地 Linux 示例若希望使用 `/var/backups/ccteamtask`，请显式设置 `BACKUP_DIR=/var/backups/ccteamtask` 并确保运行用户可写。备份目录与文件由服务尽力设置 `0o700`/`0o600` 权限。
- 若宿主网关阻断跨域，优先使用同源反向代理，不使用 query token。

## 5. 开发阶段部署与发布

本节面向开发、联调与测试环境，说明如何直接以源码运行、部署到开发/测试服务器以及完成开发阶段发布；正式上线仍按第 6 节离线打包与第 7 节部署执行。

### 5.1 本机开发与联调

在 `ccteamtask/` 目录执行（PowerShell 示例，Linux 将 `.\.venv\Scripts\python.exe` 替换为 `.venv/bin/python`）：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
# 或直接安装依赖包（不带 -e）：
# .\.venv\Scripts\python.exe -m pip install fastapi uvicorn python-multipart pytest httpx
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m app.cli init-admin --name admin   # Token 仅打印一次
.\.venv\Scripts\python.exe -m app                               # 单进程启动
.\.venv\Scripts\python.exe -m pytest -q                         # 128 passed
```

- 开发配置：`HOST=127.0.0.1`、`PORT=8000`、`DB_PATH` 使用默认 `ccteamtask/data/ccteamtask.db`（本地磁盘，已 gitignore）、`CORS_ORIGINS=*` 或前端页面来源；开发库不得指向生产数据库。
- 需要热重载时仅开发环境使用 `python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`；生产不得使用 `--reload`，任何环境都不得多 worker 共用同一 `.db`。
- 验证：`GET http://127.0.0.1:8000/health` 返回 `{"status":"ok"}`；用管理员 Token 请求 `GET /api/v1/me` 返回 `{id,name,role}`；前端插件登录时将服务地址指向本机后端。
- 已有系统管理员时 `init-admin` 会拒绝重复初始化；需重置 Token 使用 `reset-admin --name <名字>`。

### 5.2 开发/测试服务器部署

开发/测试服务器直接部署源码，无需制作离线发布包与 `docker save`：

- **本地 Linux**：将分支代码放到服务器目录（如 `/opt/ccteamtask-dev`），创建 venv 并安装依赖（`pip install -e ".[dev]"` 或运行依赖），配置 `.env`（`DB_PATH` 指向开发库，建议 `/var/lib/ccteamtask-dev/ccteamtask.db`），按 [`../deploy/local/ccteamtask.service`](../deploy/local/ccteamtask.service) 调整 `WorkingDirectory`、`User` 与 `ExecStart` 路径后用 systemd 启动。
- **本地 Windows**：将源码放到如 `C:\ccteamtask-dev`，创建 venv 并安装依赖，配置 `.env`，执行 `.\.venv\Scripts\python.exe -m app`；长期运行可用任务计划程序或 NSSM 托管，保持单进程。
- **Docker**：在源码目录执行 `docker build -t ccteamtask:dev .`，以命名卷挂载 `/data`、设置 `HOST=0.0.0.0`、`DB_PATH=/data/ccteamtask.db` 后运行；镜像标签可用 `dev` 或提交号，步骤与 7.3 相同但无需离线 wheelhouse 与 `docker save`。
- **Kubernetes**：复用 [`../deploy/k8s/`](../deploy/k8s/) 清单，改用独立命名空间或 PVC，并将镜像标签改为 `dev` 或提交号；仍须保持 `replicas: 1` 与 `Recreate` 策略。

### 5.3 开发阶段发布流程

后端没有 npm/PyPI 发布环节，开发阶段“发布”指将指定提交部署到开发/测试环境：

1. 在功能分支完成开发与测试（`pytest -q` 通过），提交 PR 合入 `master`，同步更新受影响文档与 [`CHANGELOG.md`](../../CHANGELOG.md)。
2. 开发/测试环境：拉取目标提交 → 依赖有变化时重新安装 → 重启服务（启动时自动执行未应用迁移）→ 按第 8 节验证 `/health` 与 `/api/v1/me`。
3. 正式发布前：更新 `pyproject.toml` 版本号与 `CHANGELOG.md`，打 tag（如 `v0.1.0`），再按第 6 节制作离线发布包并按第 7 节部署。
4. 当前项目尚未建立 CI 与自动化发布流程（见 [`../../CONTRIBUTING.md`](../../CONTRIBUTING.md)），以上步骤均为手工执行；发布前如涉及数据结构变更，先备份数据库并确认迁移影响。

### 5.4 开发环境与生产环境差异

| 项目 | 开发/联调 | 生产 |
|---|---|---|
| 协议 | 允许 HTTP | 必须 HTTPS（反向代理/Ingress 终结 TLS） |
| CORS | 可 `CORS_ORIGINS=*` | 收紧为前端来源白名单或同源反向代理 |
| 热重载 | 可使用 `--reload` | 禁止，单进程运行 |
| 数据库 | 本地开发库，可随时重建 | 本地磁盘或持久卷，升级前备份 |
| 发布产物 | 源码或 `dev` 镜像 | 离线发布包（wheelhouse + 镜像 tar + 清单） |

## 6. 离线生产发布打包步骤

离线发布包在**可联网的构建机**上生成（构建机也完全离线时需预先准备 `python:3.12-slim` 基础镜像 tar 与 Linux wheelhouse），传输到**无外网的生产服务器**后按第 7 节部署。

### 6.1 发布包目录结构

```text
ccteamtask-0.1.0-offline/
├── ccteamtask/                       # 后端源码与部署资源（来自 git archive，不含 .env/data/.venv）
│   ├── app/
│   ├── deploy/
│   │   ├── k8s/
│   │   └── local/
│   ├── docs/
│   ├── Dockerfile
│   ├── .dockerignore
│   ├── .env.example
│   ├── pyproject.toml
│   └── README.md
├── wheelhouse/
│   ├── linux-x86_64-cp312/           # Linux x86_64 / Python 3.12 离线依赖 wheel
│   └── win-amd64-cp312/              # Windows x86_64 / Python 3.12 离线依赖 wheel
├── images/
│   └── ccteamtask-0.1.0-image.tar    # docker save 导出的生产镜像
└── SHA256SUMS                        # 发布包文件校验和
```

- 版本号以 `ccteamtask/pyproject.toml` 的 `version` 为准（当前 `0.1.0`），下称 `<version>`。
- wheelhouse 目录后缀需与**目标机**操作系统、CPU 架构和 Python 主次版本一致（示例为 `cp312`；目标机为 Python 3.13 时改用 `cp313` 与 `--python-version 3.13`）。
- 镜像内已包含 Linux 运行依赖，Docker/K8s 部署只需 `images/` 下的镜像 tar；`wheelhouse/linux-x86_64-cp312/` 同时供 Linux 本地部署使用。

### 6.2 准备源码

在仓库根目录执行（仅打包已提交内容，避免带入 `.env`、`data/`、`.venv`、缓存等）：

Linux / Git Bash：

```bash
VERSION=0.1.0
RELEASE="dist/ccteamtask-${VERSION}-offline"
mkdir -p "$RELEASE/images"
git archive --format=tar HEAD ccteamtask | tar -x -C "$RELEASE"
```

Windows PowerShell：

```powershell
$Version = "0.1.0"
$Release = "dist\ccteamtask-$Version-offline"
New-Item -ItemType Directory -Force -Path "$Release\images" | Out-Null
git archive --format=tar -o "$Release\ccteamtask-src.tar" HEAD ccteamtask
tar -xf "$Release\ccteamtask-src.tar" -C $Release
Remove-Item "$Release\ccteamtask-src.tar"
```

说明：`git archive` 只包含已提交文件；发布前需先提交代码并在干净工作区执行。`tar` 为 Windows 10+ 自带命令。

### 6.3 下载离线依赖 wheelhouse

依赖范围与 `pyproject.toml` 保持一致，使用 `--only-binary=:all:` 确保全部为 wheel（`pydantic-core` 为编译扩展，需匹配目标平台与 Python 版本）。以下命令已在构建机（Windows、Python 3.12.4、pip 26.1.2）验证下载成功；2026-12-24 新增 `python-multipart>=0.0.9` 后已重新验证 Windows `win_amd64` 依赖集合下载与临时 venv 离线安装（导入 `fastapi`/`pydantic`/`uvicorn`/`multipart` 成功）：

Windows 目标（在 Windows 构建机执行）：

```powershell
python -m pip download --dest "dist\ccteamtask-0.1.0-offline\wheelhouse\win-amd64-cp312" --only-binary=:all: "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"
```

Linux x86_64 目标（在 Linux 构建机执行，使用本机 pip 平台）：

```bash
python3.12 -m pip download --dest "dist/ccteamtask-0.1.0-offline/wheelhouse/linux-x86_64-cp312" --only-binary=:all: "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"
```

从 Windows 构建机交叉下载 Linux x86_64 依赖（已验证）：

```powershell
python -m pip download --dest "dist\ccteamtask-0.1.0-offline\wheelhouse\linux-x86_64-cp312" --only-binary=:all: --platform manylinux2014_x86_64 --python-version 3.12 --implementation cp --abi cp312 "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"
```

从 Linux 构建机交叉下载 Windows 依赖：

```bash
python3.12 -m pip download --dest "dist/ccteamtask-0.1.0-offline/wheelhouse/win-amd64-cp312" --only-binary=:all: --platform win_amd64 --python-version 3.12 --implementation cp --abi cp312 "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"
```

- 交叉下载时 `--platform`、`--python-version`、`--implementation`、`--abi` 必须与目标机一致；若目标机为 ARM64，替换为 `manylinux2014_aarch64` / `win_arm64` 等对应平台。
- 离线安装依赖时无需联网，安装命令见第 7.1、7.2 节（2026-12-24 已用 Windows 临时 venv 重新验证包含 `python-multipart` 的 `pip install --no-index --find-links` 成功）。

### 6.4 构建并导出 Docker 镜像

在具备 Docker 的构建机执行，构建上下文为 `ccteamtask/` 源码目录。`Dockerfile` 会优先使用 `deploy/wheelhouse/` 中的 Linux wheel 离线安装依赖，否则回退到在线 pip 安装。

```bash
# 1. 将 Linux wheelhouse 放入构建上下文（离线构建必需；在线构建可跳过）
cp -r dist/ccteamtask-0.1.0-offline/wheelhouse/linux-x86_64-cp312 dist/ccteamtask-0.1.0-offline/ccteamtask/deploy/wheelhouse

# 2. 构建镜像（构建机离线时需先 docker load 基础镜像 python:3.12-slim）
docker build -t ccteamtask:0.1.0 dist/ccteamtask-0.1.0-offline/ccteamtask

# 3. 清理临时 wheelhouse，避免重复进入发布包
rm -rf dist/ccteamtask-0.1.0-offline/ccteamtask/deploy/wheelhouse

# 4. 导出镜像 tar
docker save ccteamtask:0.1.0 -o dist/ccteamtask-0.1.0-offline/images/ccteamtask-0.1.0-image.tar
```

Windows PowerShell 对应命令：

```powershell
Copy-Item -Recurse "dist\ccteamtask-0.1.0-offline\wheelhouse\linux-x86_64-cp312" "dist\ccteamtask-0.1.0-offline\ccteamtask\deploy\wheelhouse"
docker build -t ccteamtask:0.1.0 "dist\ccteamtask-0.1.0-offline\ccteamtask"
Remove-Item -Recurse -Force "dist\ccteamtask-0.1.0-offline\ccteamtask\deploy\wheelhouse"
docker save ccteamtask:0.1.0 -o "dist\ccteamtask-0.1.0-offline\images\ccteamtask-0.1.0-image.tar"
```

- 基础镜像为 `python:3.12-slim`；构建机完全离线时先在联网环境 `docker pull python:3.12-slim && docker save python:3.12-slim -o python-3.12-slim.tar`，在构建机 `docker load -i python-3.12-slim.tar`。
- 镜像内以非 root 用户 `10001:10001` 运行，默认 `HOST=0.0.0.0`、`PORT=8000`、`DB_PATH=/data/ccteamtask.db`，暴露端口 `8000`，健康检查访问 `/health`。
- 状态：本机未安装 Docker，上述 `docker build/save` **尚未实际执行**。

### 6.5 生成校验和并归档

Linux / Git Bash：

```bash
cd dist/ccteamtask-0.1.0-offline
find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
cd ..
tar -czf ccteamtask-0.1.0-offline.tar.gz ccteamtask-0.1.0-offline
```

Windows PowerShell：

```powershell
Set-Location "dist\ccteamtask-0.1.0-offline"
Get-ChildItem -Recurse -File | Where-Object Name -ne "SHA256SUMS" |
  ForEach-Object { "{0}  {1}" -f (Get-FileHash -Algorithm SHA256 $_.FullName).Hash.ToLower(), ((Resolve-Path -Relative $_.FullName) -replace '^\.\\', '') } |
  Set-Content -Encoding ascii SHA256SUMS
Set-Location ..
Compress-Archive -Path "ccteamtask-0.1.0-offline" -DestinationPath "ccteamtask-0.1.0-offline.zip" -Force
```

传输到生产服务器后先校验：Linux 执行 `sha256sum -c SHA256SUMS`；Windows 执行 `Get-FileHash` 与清单比对。发布包不含 `.env`、真实 Token、数据库文件或集群凭据。

## 7. 部署方式

### 7.1 本地部署（Linux，systemd）

前置条件：目标机已安装 Python >= 3.12（含 `python3.12-venv` 系统包；离线环境需预先安装系统包）与 systemd；已解压离线发布包（假设解压到 `/opt/ccteamtask-0.1.0-offline`）。

```bash
# 1. 创建运行用户与目录（数据库目录与代码目录分离）
sudo useradd --system --home-dir /var/lib/ccteamtask --shell /usr/sbin/nologin ccteamtask
sudo mkdir -p /opt/ccteamtask /var/lib/ccteamtask /var/backups/ccteamtask
sudo cp -r /opt/ccteamtask-0.1.0-offline/ccteamtask/* /opt/ccteamtask/
sudo chown -R ccteamtask:ccteamtask /opt/ccteamtask /var/lib/ccteamtask /var/backups/ccteamtask

# 2. 创建虚拟环境并离线安装依赖
sudo -u ccteamtask python3.12 -m venv /opt/ccteamtask/.venv
sudo -u ccteamtask /opt/ccteamtask/.venv/bin/python -m pip install --no-index \
  --find-links /opt/ccteamtask-0.1.0-offline/wheelhouse/linux-x86_64-cp312 \
  "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"

# 3. 配置 .env
sudo -u ccteamtask cp /opt/ccteamtask/.env.example /opt/ccteamtask/.env
# 编辑 /opt/ccteamtask/.env：HOST=127.0.0.1、PORT=8000、
# DB_PATH=/var/lib/ccteamtask/ccteamtask.db、CORS_ORIGINS=<前端来源白名单或 *>

# 4. 初始化首个系统管理员（Token 仅输出一次，立即安全保存）
cd /opt/ccteamtask && sudo -u ccteamtask .venv/bin/python -m app.cli init-admin --name admin

# 5. 安装并启动 systemd 服务
sudo cp /opt/ccteamtask/deploy/local/ccteamtask.service /etc/systemd/system/ccteamtask.service
sudo systemctl daemon-reload
sudo systemctl enable --now ccteamtask
sudo systemctl status ccteamtask --no-pager

# 6. 本机验证
curl -fsS http://127.0.0.1:8000/health
```

- systemd 模板默认 `WorkingDirectory=/opt/ccteamtask`、`User=ccteamtask`、`ExecStart=/opt/ccteamtask/.venv/bin/python -m app`；如路径或用户不同需同步修改模板。
- 保持单进程：不要添加 `--workers`，不要启动多个实例。
- 对外提供服务时由同机反向代理（如 Nginx）终结 TLS 并转发到 `127.0.0.1:8000`，转发时保留 `Authorization` 请求头。
- 状态：本机无 Linux 环境，上述 systemd 部署步骤**尚未实际执行**。

### 7.2 本地部署（Windows）

前置条件：目标机已安装 Python 3.12（x64，含 venv 模块）；已解压离线发布包（假设解压到 `C:\ccteamtask-0.1.0-offline`）。在 PowerShell 中执行：

```powershell
# 1. 准备代码目录
New-Item -ItemType Directory -Force -Path C:\ccteamtask | Out-Null
Copy-Item -Recurse -Force C:\ccteamtask-0.1.0-offline\ccteamtask\* C:\ccteamtask\

# 2. 创建虚拟环境并离线安装依赖（已在临时 venv 验证）
Set-Location C:\ccteamtask
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --no-index `
  --find-links C:\ccteamtask-0.1.0-offline\wheelhouse\win-amd64-cp312 `
  "fastapi>=0.110" "uvicorn>=0.27" "python-multipart>=0.0.9"

# 3. 配置 .env（模板复制后编辑）
Copy-Item .env.example .env
# 编辑 .env：HOST=127.0.0.1、PORT=8000、DB_PATH=C:/ccteamtask/data/ccteamtask.db、CORS_ORIGINS=<白名单或 *>

# 4. 初始化首个系统管理员（Token 仅输出一次）
.\.venv\Scripts\python.exe -m app.cli init-admin --name admin

# 5. 启动服务
.\.venv\Scripts\python.exe -m app

# 6. 另开终端验证
Invoke-RestMethod http://127.0.0.1:8000/health
```

- 生产运行需由进程托管工具（如 Windows 服务包装器 NSSM 或任务计划程序）托管并设置开机自启、失败重启；具体工具与配置待部署环境确认，本次未验证。无论采用何种方式，必须保证只运行一个进程。
- 对外提供服务时由本机反向代理（IIS / Nginx for Windows 等）终结 TLS 并转发到 `127.0.0.1:8000`。
- 状态：离线依赖安装已在临时 venv 验证；完整 Windows 服务化部署步骤**尚未实际执行**。

### 7.3 Docker 部署

**目标机导入与运行**（离线，无需外网）：

```bash
# 1. 导入镜像
docker load -i ccteamtask-0.1.0-image.tar
docker images ccteamtask

# 2. 启动容器（使用命名卷持久化 SQLite；仅绑定本机回环端口，由宿主机反向代理终结 TLS）
docker run -d --name ccteamtask --restart unless-stopped \
  -p 127.0.0.1:8000:8000 \
  -e HOST=0.0.0.0 -e PORT=8000 \
  -e DB_PATH=/data/ccteamtask.db \
  -e CORS_ORIGINS='*' \
  -v ccteamtask-data:/data \
  ccteamtask:0.1.0

# 3. 初始化首个系统管理员（Token 仅在终端输出一次，不要重定向到日志文件）
docker exec ccteamtask python -m app.cli init-admin --name admin

# 4. 验证
curl -fsS http://127.0.0.1:8000/health
docker logs --tail 50 ccteamtask
```

- 容器内默认 `HOST=0.0.0.0`、`DB_PATH=/data/ccteamtask.db`；必须挂载 `/data`，否则重建容器会丢失数据库。
- 使用绑定目录替代命名卷时（`-v /srv/ccteamtask/data:/data`），需先 `chown -R 10001:10001 /srv/ccteamtask/data`（镜像内以 uid/gid `10001` 运行）。
- 更新配置（如 `CORS_ORIGINS`）需删除并重建容器（保留命名卷）；或改用 `--env-file` 管理环境变量。
- 严禁 `--scale`/多副本指向同一数据卷；不要使用多 worker。
- 状态：本机未安装 Docker，上述导入与运行步骤**尚未实际执行**。

**Docker 升级**：先按第 9 节备份数据库；`docker load` 新版本镜像；`docker stop ccteamtask && docker rm ccteamtask`（保留命名卷）；用新镜像标签按原命令重建容器；验证 `/health` 与 `/api/v1/me`。

**Docker 回滚**：停止并删除新容器，用旧版本镜像标签挂载同一命名卷重建；若新版本已执行数据库迁移，先按第 9 节恢复升级前数据库备份再启动旧镜像。

### 7.4 Kubernetes 部署

部署清单位于 [`../deploy/k8s/`](../deploy/k8s/)：`namespace.yaml`、`configmap.yaml`、`pvc.yaml`、`deployment.yaml`、`service.yaml`。

**部署前调整**：

1. 将 `deployment.yaml` 的镜像改为本次发布标签（如 `ccteamtask:0.1.0`）；离线环境 `imagePullPolicy: IfNotPresent`。
2. 按实际前端来源修改 `configmap.yaml` 的 `CORS_ORIGINS`；`HOST` 保持 `0.0.0.0`、`DB_PATH` 保持 `/data/ccteamtask.db`。
3. `pvc.yaml` 按集群存储配置 `storageClassName`（留空使用默认 StorageClass）；容量默认 `1Gi`。
4. 保持 `replicas: 1` 与 `strategy.type: Recreate`；不得扩容或配置 HPA。多节点集群应通过节点选择/亲和性固定到同一节点（镜像已导入且本地卷可调度）。

**导入镜像到集群节点**（离线）：

```bash
# Docker 运行时（在可能调度到的节点执行）
docker load -i ccteamtask-0.1.0-image.tar

# containerd 运行时（如 k3s：k3s ctr images import ...）
ctr -n k8s.io images import ccteamtask-0.1.0-image.tar
```

**部署与初始化**（以下命令在 `ccteamtask/` 源码目录执行，或使用发布包内对应路径）：

```bash
kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/configmap.yaml -f deploy/k8s/pvc.yaml -f deploy/k8s/deployment.yaml -f deploy/k8s/service.yaml

kubectl -n ccteamtask rollout status deploy/ccteamtask
kubectl -n ccteamtask get pods,pvc,svc

# 初始化首个系统管理员（Token 仅在当前终端输出一次，避免写入 Pod 日志或脚本日志）
kubectl -n ccteamtask exec -it deploy/ccteamtask -- python -m app.cli init-admin --name admin

# 本机临时验证（或经 Ingress/反向代理访问）
kubectl -n ccteamtask port-forward svc/ccteamtask 8000:8000
curl -fsS http://127.0.0.1:8000/health
```

- Service 为 `ClusterIP`，对外暴露由 Ingress 或集群内反向代理终结 TLS 后转发到 `ccteamtask.ccteamtask.svc:8000`，保留 `Authorization` 头。
- 修改 ConfigMap 后需重启 Pod：`kubectl -n ccteamtask rollout restart deploy/ccteamtask`。
- 不创建 Secret：当前无非敏感之外的凭据配置；管理员 Token 不入 ConfigMap/Secret。
- 状态：本机未安装 kubectl 与可用集群，上述清单 apply、exec 与集群验证**尚未实际执行**。

**K8s 升级**：备份数据库；将新镜像导入节点；修改 `deployment.yaml` 镜像标签并 `kubectl apply -f deploy/k8s/deployment.yaml`（或 `kubectl -n ccteamtask set image deploy/ccteamtask ccteamtask=ccteamtask:<新版本>`）；等待 `rollout status` 并验证。

**K8s 回滚**：`kubectl -n ccteamtask rollout undo deploy/ccteamtask`（`Recreate` 策略下会先停新 Pod 再起旧 Pod）；若新版本已执行数据库迁移，先停服（`kubectl -n ccteamtask scale deploy/ccteamtask --replicas=0`）并恢复升级前数据库备份，再回滚镜像并恢复 `replicas=1`。

## 8. 部署验证

| 验证项 | 验证方式 | 预期结果 | 状态 |
|---|---|---|---|
| 服务健康 | `GET /health` | 200 `{"status":"ok"}` | 已通过（pytest + 真实 uvicorn）；Docker/K8s 内待验证 |
| 认证可用 | 管理员 Token 请求 `GET /api/v1/me` | 返回 `{id,name,role}` | 已通过（pytest/冒烟）；部署后需复验 |
| 数据库文件 | 检查 `DB_PATH` 文件与 WAL 文件 | 文件创建，WAL 模式 | 已通过（临时目录冒烟/测试） |
| CORS | 白名单来源与非白名单来源 OPTIONS 预检 | 白名单返回 ACAO，非法来源无 ACAO | 已通过（真实 uvicorn 冒烟） |
| 离线依赖下载 | `pip download --only-binary=:all:`（Windows 与 Linux x86_64 cp312，含 `python-multipart>=0.0.9`） | 生成完整 wheel 集合 | 已通过（构建机 Windows Python 3.12.4）；2026-12-24 重新验证 Windows 依赖集合含 `python-multipart`，Linux 交叉下载未重新执行 |
| 离线依赖安装 | 临时 venv 执行 `pip install --no-index --find-links ...` | 成功导入 fastapi/pydantic/uvicorn/multipart | 已通过（Windows 临时 venv；2026-12-24 重新验证 `python-multipart` 0.0.37 导入成功） |
| 在线备份 API | 临时 WAL 库执行 Python `sqlite3` `backup()` | 备份库可读且数据一致 | 已通过 |
| 备份/恢复服务 API | pytest 临时库执行手工备份、离线上传（multipart 与拒绝场景）、恢复回滚、校验拒绝、旧版本迁移与旧备份清理 | 备份文件有效、上传校验与失败不落盘、恢复后数据一致、操作记录持久、超期备份被清理 | 已通过（pytest，生产部署待验证） |
| 日志安全 | 检查启动与请求日志 | 无 Token 明文/哈希与敏感凭据 | 代码审查通过；部署日志检查未执行 |
| 管理员 CLI | `init-admin`/`reset-admin`/`delete-admin` | Token 仅打印一次、拒绝重复初始化、重置/删除后旧 Token 失效 | 已通过（pytest） |
| 本地 Linux systemd | 按 7.1 部署并 `systemctl status`、`/health` | 服务运行、开机自启、健康检查 200 | 未执行（无 Linux 环境） |
| Docker 部署 | 按 7.3 `docker load/run`、`exec init-admin`、`/health` | 容器运行、数据卷持久化、健康检查 200 | 未执行（本机无 Docker） |
| K8s 部署 | 按 7.4 `kubectl apply`、`rollout status`、`exec init-admin` | Pod Ready、PVC 挂载、健康检查 200 | 未执行（本机无 kubectl/集群） |
| 反向代理与 HTTPS | 经反向代理访问 `/health` 与 `/api/v1/me` | HTTPS 正常、`Authorization` 透传 | 未执行（待部署环境） |

## 9. 日常运维与备份

- 服务必须保持单进程/单副本运行；启停、重启由部署载体管理（systemd / Docker restart policy / K8s Deployment）。
- 日志不得输出 Token 明文或哈希。
- **备份（服务内置，推荐）**：服务使用 Python 标准库 `sqlite3` 在线备份 API 生成完整单文件快照，不直接拷贝 WAL 模式下的 `.db` 文件。
  - 自动备份：默认每日服务器本地时间 04:00，写入 `BACKUP_DIR/YYYY-MM/`（默认数据库同级 `backup/`）；可通过 `BACKUP_ENABLED`/`BACKUP_TIME`/`BACKUP_DIR` 配置。服务启动时已过当日时间不补跑。
  - 管理员 API（仅 `system_admin`）：`GET /api/v1/admin/backups` 查看备份与调度、`POST /api/v1/admin/backups` 手工备份、`POST /api/v1/admin/backups/restore` 传 `{"backup_id":"YYYY-MM/文件名.db"}` 整库恢复、`GET /api/v1/admin/backups/operations?limit=200` 查看详细操作记录。
  - 恢复会自动先生成 `pre_restore` 安全备份；恢复期间已有请求完成、新数据库请求短暂等待，完成后原子替换数据库文件，无需重启服务。恢复会回滚整个库（含用户 Token 哈希），操作前确认备份目标与管理员身份。
  - 操作记录保存在 `BACKUP_DIR/operations.jsonl`，不写业务库，整库恢复后仍可查询。
  - 旧备份清理：`BACKUP_RETENTION_DAYS` 默认 30（`0` 关闭），每次成功自动/手工备份后删除 `BACKUP_DIR/YYYY-MM/` 中超过保留天数的 `.db` 文件，始终保留最新至少 1 份并清理空月份目录；被删 ID 记录在操作记录 `removedBackups`。`pre_restore` 安全备份不触发清理。若 `BACKUP_DIR` 混放其他文件，请确认该策略符合预期。
  - 手工备份/恢复 API 已通过 pytest 临时数据库验证；生产环境的每日定时触发、真实数据恢复与并发行为尚未在部署环境实操验证。

- **应急离线备份/恢复（服务不可用时）**：使用 Python 标准库 `sqlite3` 在线备份 API（不依赖 `sqlite3` CLI，已在临时 WAL 库验证）。

  本地 Linux（在 `ccteamtask/` 目录或使用绝对路径）：

  ```bash
  .venv/bin/python -c "import sqlite3, datetime; s=sqlite3.connect('/var/lib/ccteamtask/ccteamtask.db'); d=sqlite3.connect('/var/backups/ccteamtask/ccteamtask-%s.db' % datetime.date.today().isoformat()); s.backup(d); d.close(); s.close()"
  ```

  本地 Windows（PowerShell，在 `C:\ccteamtask`）：

  ```powershell
  .\.venv\Scripts\python.exe -c "import sqlite3, datetime, os; os.makedirs(r'C:\backups\ccteamtask', exist_ok=True); s=sqlite3.connect(r'C:\ccteamtask\data\ccteamtask.db'); d=sqlite3.connect(r'C:\backups\ccteamtask\ccteamtask-%s.db' % datetime.date.today().isoformat()); s.backup(d); d.close(); s.close()"
  ```

  Docker：

  ```bash
  docker exec ccteamtask python -c "import sqlite3, datetime; s=sqlite3.connect('/data/ccteamtask.db'); d=sqlite3.connect('/data/ccteamtask-%s.db' % datetime.date.today().isoformat()); s.backup(d); d.close(); s.close()"
  docker cp ccteamtask:/data/ccteamtask-$(date +%F).db /backup/ccteamtask-$(date +%F).db
  docker exec ccteamtask rm -f /data/ccteamtask-$(date +%F).db
  ```

  Kubernetes：

  ```bash
  POD=$(kubectl -n ccteamtask get pod -l app=ccteamtask -o jsonpath='{.items[0].metadata.name}')
  kubectl -n ccteamtask exec "$POD" -- python -c "import sqlite3, datetime; s=sqlite3.connect('/data/ccteamtask.db'); d=sqlite3.connect('/data/ccteamtask-%s.db' % datetime.date.today().isoformat()); s.backup(d); d.close(); s.close()"
  kubectl -n ccteamtask cp "$POD:/data/ccteamtask-$(date +%F).db" ./ccteamtask-$(date +%F).db
  kubectl -n ccteamtask exec "$POD" -- rm -f /data/ccteamtask-$(date +%F).db
  ```

- 如部署环境已安装 `sqlite3` CLI，也可使用：

  ```bash
  sqlite3 /path/to/ccteamtask.db ".backup '/path/to/backup/ccteamtask-$(date +%F).db'"
  ```

  该 CLI 命令为运维示例，**本机未安装 `sqlite3` CLI，尚未实操验证**。
- 备份文件包含用户 Token 哈希、任务与审计数据，需与数据库同等权限保护并妥善存放；服务内置调度已覆盖日常自动备份，外部 cron/任务计划可作为额外兜底。
- **应急恢复**（服务无法启动或需离线维护时）：先备份当前库，再停服 → 用备份文件替换 `DB_PATH` 指向的数据库文件，并删除同目录残留的 `-wal`、`-shm` 文件 → 启动服务 → 验证 `GET /health` 与 `GET /api/v1/me`。服务正常运行时优先使用管理员恢复 API；不要并发执行离线替换与在线恢复。
  - Docker：`docker stop ccteamtask` → `docker cp <备份文件> ccteamtask:/data/ccteamtask.db` → `docker run --rm -v ccteamtask-data:/data --entrypoint sh ccteamtask:0.1.0 -c "rm -f /data/ccteamtask.db-wal /data/ccteamtask.db-shm"` → `docker start ccteamtask`。
  - Kubernetes：`kubectl -n ccteamtask scale deploy/ccteamtask --replicas=0` → 启动临时维护 Pod 挂载同一 PVC，将备份文件覆盖 `/data/ccteamtask.db` 并删除 `/data/ccteamtask.db-wal`、`/data/ccteamtask.db-shm` → 删除维护 Pod → 恢复 `replicas=1` → 验证。恢复步骤未在集群实操验证。
- 前端插件本地库由用户浏览器/DSH 家目录持有，不涉及服务器运维，不得迁移或删除（D27）。

## 10. 升级与回滚

- 数据库迁移使用 `PRAGMA user_version`（`app/migrations/NNN_*.sql` 只追加，已发布迁移不可修改）；启动时自动执行未应用的迁移。
- 升级前先按第 9 节备份数据库并验证可恢复；记录当前版本号与部署载体（本地/Docker/K8s）。
- 本地升级：替换 `/opt/ccteamtask` 或 `C:\ccteamtask` 代码并更新 venv 依赖（离线使用新 wheelhouse）→ 重启服务 → 验证；迁移在启动时自动执行。
- Docker/K8s 升级与回滚步骤分别见 7.3、7.4。
- 回滚：恢复升级前备份数据库并部署上一版本代码/镜像；若已应用新增迁移，旧版本代码需确认兼容（当前尚无已发布版本；迁移记录以 `app/migrations/` 与 `PRAGMA user_version` 为准）。
- 涉及数据结构变更必须先说明备份、恢复与兼容影响并取得确认。

## 11. 安全注意事项

- 生产环境必须使用 HTTPS；Token 不得进入 URL query、日志、错误响应或前端 `console.log`。
- 数据库文件仅由服务进程与授权运维访问；限制文件权限（Linux 目录与文件权限、容器非 root `10001`、K8s `fsGroup: 10001`）。备份文件同等保护。
- 错误响应不泄露 Token、数据库路径及内部敏感信息（统一 `{error:{code,message}}`）。
- 管理员 Token 仅返回/打印一次；`reset-admin`/`delete-admin` 仅允许在服务器/容器/集群内由授权管理员执行。`delete-admin` 为软删除并清空 Token，任务与审计保留，操作前确认当前管理员身份与备份。
- 发现 Token 泄露时立即重置对应 Token 或禁用用户/Token，并评估审计记录。
- 容器与 K8s 部署不要将后端端口直接暴露到公网：Docker 仅绑定 `127.0.0.1` 或由宿主机反向代理转发；K8s 使用 `ClusterIP` + Ingress/反向代理，并在部署层限制 `/docs`、`/redoc`、`/openapi.json` 访问。
- 离线发布包与镜像 tar 不包含 `.env`、Token 与数据库；镜像以非 root 用户运行。

## 12. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 前端提示服务不可用 | 后端异常时前端团队台账只读并提示数据可能过期，个人台账继续可用 | 前端已实现；界面验收待执行 |
| 前端登录提示“无法连接服务”，后端日志出现 `OPTIONS /api/v1/me 405` | 旧版本默认未启用 CORS；现默认 `CORS_ORIGINS=*` 放通所有来源。如仍失败，检查 `.env` / 容器环境变量 / ConfigMap 是否把 `CORS_ORIGINS` 设为未包含当前页面来源的白名单，改为 `*` 或加入 `location.origin`，重启后端（本地重启服务/容器重启/K8s `rollout restart`）后重试 | 已验证（默认 `*` 预检返回 200 且带 `Access-Control-Allow-Origin: *`，见 `test_auth.py`；白名单限制见 `test_http_smoke.py`） |
| 容器内服务无法从宿主机访问 | 检查是否将 `HOST` 设为 `0.0.0.0`、是否映射端口、容器日志与健康检查 | 待部署验证 |
| K8s Pod 无法写入数据库 | 检查 PVC 是否 `Bound`、`fsGroup: 10001` 是否生效、存储卷是否支持 `ReadWriteOnce` 与本地磁盘 | 待部署验证 |
| Token 无效或用户/Token 被禁用 | 返回 401，前端清除本地认证并回到未登录工作台（默认待办提醒） | 后端测试通过；前端已实现，界面验收待执行 |
| 恢复任务返回 409 `parent_deleted` | 父任务仍处于删除状态，需先恢复父任务批次 | 后端测试通过 |
| 并发修改返回 409 `rev_conflict` | 响应附最新任务行；前端刷新缓存、提示并保留草稿重提 | 后端测试通过；前端已实现，界面验收待执行 |
| 数据库备份/恢复 | 正常运行时使用管理员备份/恢复 API（第 9 节）；服务不可用时按应急离线步骤恢复。不得直接拷贝 WAL 模式下的 `.db` 文件 | API 已由 pytest 验证；生产自动定时触发与真实数据恢复未验证 |

## 13. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../docs/ccteamtask设计方案V1.5.md)
- [`decisions/README.md`](decisions/README.md)
- [`decisions/0001-deployment-offline-release.md`](decisions/0001-deployment-offline-release.md)
- [`decisions/0002-online-backup-restore.md`](decisions/0002-online-backup-restore.md)
- [`design-overview.md`](design-overview.md)
- [`functional-requirements.md`](functional-requirements.md)
- [`architecture.md`](architecture.md)
- [`api-design.md`](api-design.md)
- [`database-design.md`](database-design.md)
- [`security.md`](security.md)
- [`../../docs/ai/security-standards.md`](../../docs/ai/security-standards.md)
- [`development-guide.md`](development-guide.md)
- [`../README.md`](../README.md)
- [`../deploy/README.md`](../deploy/README.md)
- [`../Dockerfile`](../Dockerfile)
- [`../deploy/k8s/deployment.yaml`](../deploy/k8s/deployment.yaml)
- [`../deploy/local/ccteamtask.service`](../deploy/local/ccteamtask.service)
- [`../../dsh-ccteamtask/docs/deployment-guide.md`](../../dsh-ccteamtask/docs/deployment-guide.md)

## 14. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用部署指南，覆盖后端部署、配置、备份与运维说明（代码未实现，未验证） |
| 2026-12-22 | 后端实现后同步：更新实际配置默认值、已验证部署/验证项、备份恢复命令与未验证项（反向代理/HTTPS、sqlite3 CLI 备份实操） |
| 2026-12-22 | 补充后端功能需求、架构、安全、API 设计、数据库设计文档并同步参考资料 |
| 2026-12-23 | 按模块决策 `0001` 补充离线生产发布打包步骤（源码、wheelhouse、Docker 镜像 tar、K8s 清单、校验和）、本地 Linux/Windows 部署、Docker 部署、Kubernetes 部署、Python 标准库在线备份与升级回滚说明；新增 `Dockerfile`、`.dockerignore` 与 `deploy/` 资源模板；标注 Docker/K8s/Linux systemd 未执行验证 |
| 2026-12-23 | 新增第 5 章“开发阶段部署与发布”：本机开发与联调、开发/测试服务器部署（本地/Docker/K8s）、开发阶段发布流程与开发/生产环境差异；原第 5–13 章顺延为第 6–14 章并同步章节引用 |
| 2026-12-24 | 新增在线备份/恢复服务 API 与自动备份配置：更新状态、配置表、验证表、备份恢复运维步骤与故障处理；保留应急离线备份示例 |
| 2026-12-24 | 新增 `BACKUP_RETENTION_DAYS` 旧备份自动清理：更新配置表、备份运维说明、验证项与测试数量 |
| 2026-12-24 | 离线备份上传与离线迁移快照：新增依赖 `python-multipart>=0.0.9` 并同步更新依赖表、开发安装命令、wheelhouse 下载/安装命令、`Dockerfile` 与验证表；重新验证 Windows 依赖集合下载与临时 venv 离线安装（导入 `fastapi`/`pydantic`/`uvicorn`/`multipart` 成功） |
