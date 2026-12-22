# 前端插件安装说明（dsh-ccteamtask，规划）

## 1. 适用范围与当前状态

本文档说明前端插件模块 `dsh-ccteamtask/` 的构建前提、替代安装方式、首次登录、验证与升级回滚，依据 [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)（下称“设计方案”）第二、三、六、七、十一章整理。后端服务部署见 [`../ccteamtask/deployment-guide.md`](../ccteamtask/deployment-guide.md)。

**当前状态（2026-12-22）**：前端尚未 fork 原插件，无 `package.json`、`build.mjs` 与构建产物 `lib/client.js`；DSH 插件的具体安装方式尚未确认。本指南为**规划，尚未验证**，M0 后按实际构建与 DSH 安装方式更新。

## 2. 安装前置

| 项目 | 要求 | 说明 |
|---|---|---|
| DSH 宿主 | 待确认 | 插件运行环境；版本要求待确认 |
| 后端服务 | 可选但团队功能必需 | `ccteamtask` 后端已启动并可访问；个人台账离线可用但首次需登录获取 `userId` |
| 浏览器 | 待确认 | 需支持 IndexedDB、localStorage；通过 HTTPS 访问 |
| 插件构建产物 | `dsh-ccteamtask/lib/client.js` | 构建产物需提交；发布/分发方式待确认 |
| 原个人插件 | 需要被团队版替代 | 团队版安装后卸载原个人插件（设计方案第三章） |

## 3. 构建（规划，尚未验证）

在 `dsh-ccteamtask/` 目录执行（需先完成 M0 fork 并安装依赖）：

```bash
# 在 dsh-ccteamtask/ 目录执行
node build.mjs      # 产出 lib/client.js
```

- 依赖安装命令以 fork 后 `package.json` 为准（待确认）。
- 插件 id 必须在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处为 `dsh-ccteamtask`。

## 4. 安装步骤（规划，待 DSH 安装方式确认后验证）

| 步骤 | 操作内容 | 执行方式 | 预期结果 |
|---|---|---|---|
| 1 | 准备插件构建产物 | 获取已构建的 `dsh-ccteamtask`（含 `lib/client.js`、`cordis.patch.yml` 等） | 构建产物完整（当前尚未实现） |
| 2 | 安装团队版插件 | 按 DSH 插件安装方式安装 `dsh-ccteamtask`（具体方式待确认） | DSH 识别插件，侧栏出现“团队任务台账”入口 |
| 3 | 卸载原个人插件 | 在 DSH 中卸载原个人任务台账插件 | 不出现两个个人插件冲突；团队版作为替代安装 |
| 4 | 首次登录 | 在登录页输入后端服务地址与 Access Token（`type=password`，可从系统管理员处获取） | `GET /me` 成功，保存 `identity`，打开 `personal:u<userId>` 与 `team:u<userId>` 两库并全量同步团队任务 |
| 5 | 验证功能 | 查看个人台账、团队台账、任务抽屉与历史 | 团队数据可见，个人台账可用（待实现后验证） |

> 旧个人库不会被打开、迁移或删除；升级后旧个人数据在新版中不可见（决策 D03、D27）。

## 5. 安装验证（规划）

| 验证项 | 验证方式 | 预期结果 |
|---|---|---|
| 插件入口 | 打开 DSH 侧栏 | 出现“团队任务台账”入口，插件显示名正确 |
| 登录与身份 | 使用有效 Token 登录 | 登录成功并进入台账；Token 不出现在 URL/控制台日志 |
| 离线行为 | 后端不可用时打开插件 | 个人台账可读写；团队台账只读并提示“数据可能过期” |
| 401 处理 | 使用无效/已重置 Token 或后端返回 401 | 清除 `auth` 与 `identity`，回登录页 |
| 数据隔离 | 切换 Token 登录另一用户 | 看不到上一用户的个人任务、个人扩展与团队缓存 |
| 旧库保护 | 浏览器中存在原个人插件旧库 | 旧库不被打开、迁移或删除 |

以上验证均**尚未执行**。

## 6. 升级与回滚

- 升级前端插件时替换为新版本构建产物，沿用替代安装方式；具体 DSH 升级步骤待确认。
- 升级前建议记录当前插件版本并备份后端数据库（见后端部署指南）；前端本地库通过 `version` 只追加迁移，不得修改已发布版本。
- 回滚方式与是否兼容旧本地库结构待 M0/实现后确认；不得以回滚为由删除旧个人库或团队缓存数据。
- 当前尚无发布版本与升级记录，不得编造。

## 7. 安全注意事项

- 使用 HTTPS 访问后端；Token 仅存 localStorage `dsh-ccteamtask:auth`，由 `src/client/auth/tokenStore.ts` 唯一接触。
- Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数；输入框使用 `type=password`，提供显示/隐藏与清除入口。
- 不在浏览器中保存明文密码；Token 明文仅由管理员在创建/重置时交付一次。
- 个人数据与 `taskExt` 仅存本地、永不上传；团队数据以服务端为准，前端不得绕过 API 写入。
- 插件不得使用 `dangerouslySetInnerHTML`；用户数据渲染依赖 React 默认转义。

## 8. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 提示服务不可用/连接异常 | 团队台账只读并提示数据可能过期，写操作禁用；个人台账继续可用（设计方案 6.5、11.2、13） | 设计约定，待实现验证 |
| 登录失败/401 | 提示失败；自动清除 `auth` 与 `identity`、关闭两库、回登录页 | 设计约定，待实现验证 |
| 修改或指派返回 409 | 用最新行刷新缓存，提示“已被他人修改”，保留草稿供重提；不自动合并 | 设计约定，待实现验证 |
| 团队任务归档后 `taskExt` | 不物理删除；界面标“关联任务已归档或不可用”，提供手动清理按钮 | 设计约定，待实现验证 |
| 升级后旧个人数据看不到 | 属预期行为：旧个人库不打开、不迁移、不删除（决策 D27） | 设计约定 |

更多故障处理方式待实现与联调后补充。

## 9. 参考资料

- [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)
- [`../../design/dsh-ccteamtask/design-overview.md`](../../design/dsh-ccteamtask/design-overview.md)
- [`../../development/dsh-ccteamtask/development-guide.md`](../../development/dsh-ccteamtask/development-guide.md)
- [`../../testing/dsh-ccteamtask/test-plan.md`](../../testing/dsh-ccteamtask/test-plan.md)
- [`../../ai/security-standards.md`](../../ai/security-standards.md)
- [`../ccteamtask/deployment-guide.md`](../ccteamtask/deployment-guide.md)

## 10. 变更记录

| 日期 | 变更内容 |
|---|---|
| 2026-12-22 | 初始创建：按模块拆分自原通用部署指南，整理前端插件替代安装、构建产物、首次登录与升级说明（代码未实现，未验证） |
