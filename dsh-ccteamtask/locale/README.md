# locale 目录说明

## 1. 目录用途

本目录存放插件市场/宿主展示用的元数据（非界面运行时词典）。

- 界面运行时中英文词典位于 `src/client/locales/zh.json` 与 `src/client/locales/en.json`。
- `package.json` 的 `exports` 与 `files` 声明了 `locale/*.json`，安装包随插件分发。

## 2. 文件说明

| 文件 | 用途 |
| --- | --- |
| [zh.json](zh.json) | 中文展示元数据：标题与描述，`meta.detail` 指向 `docs/requirements/functional-requirements.md` |
| [en.json](en.json) | 英文展示元数据：与中文对应的标题与描述，`meta.detail` 指向同一路径 |

## 3. 使用约定

- 修改功能范围或插件简介时，同步更新中英文两份元数据，保持语义一致。
- `meta.detail` 指向的文档路径必须真实存在；当前为 [docs/requirements/functional-requirements.md](../docs/requirements/functional-requirements.md)，移动或重命名该文档时须同步更新两份元数据。
- 元数据中不包含密钥、令牌或内部敏感信息。
