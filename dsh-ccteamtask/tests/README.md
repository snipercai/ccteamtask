# tests 目录说明

## 1. 目录用途

本目录用于存放项目的自动化测试代码、测试辅助组件与测试数据。测试策略、验证要求与测试报告等说明文档放入 [docs/testing/](../docs/testing/README.md)，AI 测试行为规范见 [docs/ai/testing-standards.md](../docs/ai/testing-standards.md)。

## 2. 当前状态

- 仓库尚未接入自动化测试框架，`package.json` 未配置 `test` 脚本，本目录当前仅包含本说明文件，没有实际测试代码与子目录。
- 当前验证方式为构建检查 `node build.mjs` 加 DeepSeek Harness 中的人工验证，详见 [CONTRIBUTING.md](../CONTRIBUTING.md) 与 [docs/testing/README.md](../docs/testing/README.md)。

## 3. 规划目录结构

引入自动化测试框架后按需创建下列子目录，不预先创建空目录：

```text
tests/
├── README.md
├── unit/           # 单元测试（如 compute、filter、merge、import 等纯函数模块）
├── integration/    # 集成测试（跨模块协作、Dexie 测试等）
├── e2e/            # 端到端测试（如宿主内交互流程）
├── fixtures/       # 公共测试初始化、辅助组件和模拟资源
└── testdata/       # 测试所需的数据文件
```

## 4. 编写与使用约定

- 测试代码遵循 [docs/ai/testing-standards.md](../docs/ai/testing-standards.md)：目标明确、独立可重复、断言有效、测试数据隔离并可清理。
- 时间相关逻辑使用项目已有的显式 `today` 参数固定输入，避免依赖不可控系统时间。
- 不得提交真实密码、令牌（含 GitLab PAT）、私钥或未经授权的真实业务数据；测试数据使用人工构造或脱敏数据。
- 涉及 DSH 宿主能力、GitLab API、对话会话的测试应合理模拟或使用隔离测试环境，不得对真实共享仓库执行回滚、清理等破坏性操作。
- 引入测试框架或新增/调整测试目录时，同步更新本 README、[docs/testing/README.md](../docs/testing/README.md)、[CONTRIBUTING.md](../CONTRIBUTING.md) 与 `package.json` 脚本；测试命令必须真实存在且经过验证，不得在本 README 中编造。
