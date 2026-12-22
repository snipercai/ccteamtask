# 后端模块测试文档说明（ccteamtask）

## 1. 目录用途

本目录存放后端模块 `ccteamtask/` 的测试计划、测试场景与测试结果文档。

## 2. 当前文件

| 文件 | 用途 |
|---|---|
| `README.md` | 本目录说明 |
| [`test-plan.md`](test-plan.md) | 后端测试计划：认证、权限、指派、审计、归档恢复、并发与事务（全部用例未执行） |

## 3. 编写与维护要求

- 遵循 [`../../ai/documentation-standards.md`](../../ai/documentation-standards.md) 与 [`../../ai/testing-standards.md`](../../ai/testing-standards.md)。
- 后端测试代码位于 `ccteamtask/tests/`（待创建），测试框架规划为 pytest；本目录只存放测试说明与结果。
- 权限矩阵全部单元格、Token 生命周期、事务与审计、整树归档恢复、乐观锁必须由后端自动化测试覆盖。
- 测试结果必须如实记录通过/失败/阻塞/未执行及原因，不得将未执行描述为通过。
- 新增测试文档放在本目录，并在本 README 中登记；前端本地库与界面场景见 [`../dsh-ccteamtask/`](../dsh-ccteamtask/README.md)。

## 4. 目录使用边界

本目录只存放后端测试文档；后端设计见 [`../../design/ccteamtask/`](../../design/ccteamtask/README.md)，开发说明见 [`../../development/ccteamtask/`](../../development/ccteamtask/README.md)。
