# 前端模块设计文档说明（dsh-ccteamtask）

## 1. 目录用途

本目录存放前端插件模块 `dsh-ccteamtask/` 的设计文档。适用于 DSH 插件结构、前端视图、本地 Dexie 两库、离线启动、增量同步与 Token 存储等设计内容。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`design-overview.md`](design-overview.md) | 前端模块设计概览：模块边界、权威章节索引、规划模块映射与设计约束 |

## 3. 权威依据与不重复维护原则

- 前端详细设计以上层目录 [`ccteamtask设计方案V1.5.md`](../ccteamtask设计方案V1.5.md) 为准：第三章（目录与 fork/安装要求）、第五章（复用策略）、6.4（本地 Dexie 两库）、6.5（离线启动与身份缓存）、6.6（本地库迁移）、7.3（Token 客户端存储）、第十一章（前端设计）、第十三章（异常处理）、第十六章 16.7（个人与本地库场景）。
- 本目录文档只做模块边界、实现导读与规划映射，不复制完整视图规格、schema 定义与设计正文；设计方案更新时以设计方案为准并检查本目录是否需要同步。

## 4. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/coding-standards.md`](../../ai/coding-standards.md)。
- 当前前端尚无源代码与构建配置，文档中规划内容必须标注“规划/待实现/待确认”。
- 新增前端设计文档放在本目录，按主题使用小写英文与连字符命名（如 `local-db.md`、`offline-sync.md`），并在本 README 中登记。
- 前端从原个人插件 fork 后如带入其自身文档，应明确与根 `docs/` 的主从关系，避免重复权威（待 M0 确认）。
- 涉及决策变更时同步检查 [`../../decisions/`](../../decisions/README.md)；涉及开发、测试、安装说明时同步检查对应模块文档。

## 5. 目录使用边界

本目录只存放前端设计文档；前端代码位于 [`../../../dsh-ccteamtask/`](../../../dsh-ccteamtask/README.md)，安装说明见 [`../../deployment/dsh-ccteamtask/`](../../deployment/dsh-ccteamtask/README.md)，测试计划见 [`../../testing/dsh-ccteamtask/`](../../testing/dsh-ccteamtask/README.md)。
