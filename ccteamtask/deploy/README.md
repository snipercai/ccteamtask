# 后端部署资源（ccteamtask/deploy）

## 1. 目录用途

本目录存放后端 `ccteamtask` 的部署资源，与 [`../docs/deployment-guide.md`](../docs/deployment-guide.md) 配套使用。部署步骤、离线发布打包流程、配置与运维说明以部署指南为准，本目录只存放可复制的模板文件。

## 2. 当前文件

| 路径 | 用途 |
|---|---|
| [`k8s/namespace.yaml`](k8s/namespace.yaml) | 命名空间 `ccteamtask` |
| [`k8s/configmap.yaml`](k8s/configmap.yaml) | 非敏感配置（`HOST`、`PORT`、`DB_PATH`、`CORS_ORIGINS`） |
| [`k8s/pvc.yaml`](k8s/pvc.yaml) | SQLite 数据持久卷声明（`ReadWriteOnce`，1Gi） |
| [`k8s/deployment.yaml`](k8s/deployment.yaml) | 单副本 `Recreate` 部署，挂载数据卷，健康探针 `/health` |
| [`k8s/service.yaml`](k8s/service.yaml) | ClusterIP Service，端口 8000 |
| [`local/ccteamtask.service`](local/ccteamtask.service) | Linux systemd 服务模板（需按实际安装路径与用户调整） |

镜像构建文件位于 [`../Dockerfile`](../Dockerfile)，构建忽略清单位于 [`../.dockerignore`](../.dockerignore)。

## 3. 约束与状态

- 所有部署方式均须保持**单进程、单副本**：SQLite 单文件（WAL）只允许一个后端进程写入，不得多 worker、多副本或多节点共享同一数据库文件。
- 数据库必须位于本地磁盘或 `ReadWriteOnce` 持久卷，不得放在 NFS/SMB 等网络文件系统。
- 当前环境未安装 Docker 与 kubectl，`Dockerfile` 构建、镜像导入与 K8s 清单 apply **尚未实际执行验证**；部署时需按部署指南第 8 节验证并记录结果。
- 本目录不存放真实 `.env`、Token、数据库文件或集群凭据。
