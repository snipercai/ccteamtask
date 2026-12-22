# .github 目录说明

## 目录用途

存放 GitHub 专用协作配置与模板，仅适用于托管在 GitHub 的本项目（<https://github.com/snipercai/ccteamtask>）。

## 目录结构

```text
.github/
├── README.md                         # 本说明
├── PULL_REQUEST_TEMPLATE.md          # Pull Request 模板
└── ISSUE_TEMPLATE/
    ├── bug_report.md                 # 缺陷反馈模板
    ├── feature_request.md            # 功能建议模板
    └── config.yml                    # Issue 模板入口配置
```

## 文件说明

| 文件 | 用途 |
|---|---|
| `PULL_REQUEST_TEMPLATE.md` | 提交 PR 时提示填写变更说明、具体变更、验证情况与影响风险 |
| `ISSUE_TEMPLATE/bug_report.md` | 缺陷反馈信息收集 |
| `ISSUE_TEMPLATE/feature_request.md` | 功能建议信息收集 |
| `ISSUE_TEMPLATE/config.yml` | Issue 模板选择入口配置，禁用空白 Issue |

## 使用约定

- 当前未配置 GitHub Actions 工作流；后续如需 CI，在本目录新增 `workflows/` 并同步更新本 README。
- 模板为填写指引，提交时请替换占位内容；不要在 Issue/PR 中粘贴真实 Token、密钥、数据库凭据或敏感业务数据。
- 功能建议涉及设计方案调整时，请先说明与 [`../docs/design/ccteamtask设计方案V1.5.md`](../docs/design/ccteamtask设计方案V1.5.md) 的关系。
