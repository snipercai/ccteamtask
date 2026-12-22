# 测试文档目录说明

## 1. 目录用途

本目录用于存放项目测试计划、测试场景、测试执行记录与测试报告类文档。项目包含前后端两个完整子模块，测试文档按模块分目录维护，避免测试范围混淆。

## 2. 目录结构

| 目录 | 适用模块 | 测试重点 |
|---|---|---|
| [`ccteamtask/`](ccteamtask/README.md) | 后端模块 | 认证与 Token、角色与责任范围权限、指派、审计、归档恢复、并发与事务（设计方案第十六章 16.1–16.6） |
| [`dsh-ccteamtask/`](dsh-ccteamtask/README.md) | 前端插件模块 | 个人台账与本地两库隔离、离线启动、tokenStore/identity、UI 视图与交互、增量同步（设计方案 11.1–11.3、16.7） |

跨模块端到端联调场景（如前端登录调用后端 `/me`、409 冲突交互）按验证主体归属记录在对应模块测试计划中，必要时相互引用，不重复维护同一场景。

## 3. 文档组织与命名

- 模块测试计划分别命名为 `docs/testing/ccteamtask/test-plan.md` 与 `docs/testing/dsh-ccteamtask/test-plan.md`。
- 测试场景编号建议延续 `TC-<类别>-<序号>`，与所属模块测试计划一致；前端本地库场景使用 `TC-LOCAL-*`，前端界面/交互场景使用 `TC-UI-*`。
- 测试代码不放在本目录：后端测试位于 `ccteamtask/tests/`（待创建），前端测试位置待 M0 fork 后确认；本目录仅存放测试说明与结果文档。
- 后续补充测试报告时按模块放入对应目录，命名为 `test-report-<版本或日期>.md`。

## 4. 当前文件

| 文件 | 用途 |
|---|---|
| [`ccteamtask/test-plan.md`](ccteamtask/test-plan.md) | 后端测试计划（全部用例未执行） |
| [`dsh-ccteamtask/test-plan.md`](dsh-ccteamtask/test-plan.md) | 前端测试计划（全部用例未执行） |

## 5. 编写与维护要求

- 遵循 [`../ai/documentation-standards.md`](../ai/documentation-standards.md) 与 [`../ai/testing-standards.md`](../ai/testing-standards.md)。
- 测试场景来源：设计方案第十六章核心测试场景、第八章权限矩阵、第九章任务流程、第十一章前端设计及各里程碑验收标准。
- 测试结果必须真实记录：区分通过、失败、阻塞、未执行及原因；不得虚构测试数量、通过率或覆盖率。
- 新建测试文档可参考通用测试文档模板结构（测试概述、环境、范围、内容、执行结果、问题、结论、遗留风险、参考资料），只保留有实际价值的章节。
- 测试执行命令、环境与依赖变更时，同步更新对应模块测试计划与开发指南。
