# 前端模块测试文档说明（dsh-ccteamtask）

## 1. 目录用途

本目录存放前端插件模块 `dsh-ccteamtask/` 的测试计划、测试场景与测试结果文档。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`test-plan.md`](test-plan.md) | 前端测试计划：个人台账、本地两库隔离、离线启动、Token/identity、同步与界面交互（全部用例未执行） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/testing-standards.md`](../../ai/testing-standards.md)。
- 前端测试框架、代码位置与执行命令待 M0 fork 原插件后确认；本目录先维护测试场景与验收清单，框架确认后补充自动化执行方式。
- 个人台账功能、本地两库按 `userId` 隔离、旧个人库不访问、`taskExt` 不删除/不上传、离线启动与 401 处理必须覆盖（设计方案 16.7）。
- 测试结果必须如实记录通过/失败/阻塞/未执行及原因，不得将未执行描述为通过。
- 新增测试文档放在本目录，并在本 README 中登记；后端认证、权限、审计、并发场景见 [`../ccteamtask/`](../ccteamtask/README.md)。

## 4. 目录使用边界

本目录只存放前端测试文档；前端设计见 [`../../design/dsh-ccteamtask/`](../../design/dsh-ccteamtask/README.md)，开发说明见 [`../../development/dsh-ccteamtask/`](../../development/dsh-ccteamtask/README.md)，安装说明见 [`../../deployment/dsh-ccteamtask/`](../../deployment/dsh-ccteamtask/README.md)。
