# 前端插件安装说明（dsh-ccteamtask）

## 1. 适用范围与当前状态

本文档说明前端插件模块 `dsh-ccteamtask/` 的构建前提、替代安装方式、首次登录、验证与升级回滚，依据 [`ccteamtask设计方案V1.5.md`](../../design/ccteamtask设计方案V1.5.md)（下称“设计方案”）第二、三、六、七、十一章整理。后端服务部署见 [`../ccteamtask/deployment-guide.md`](../ccteamtask/deployment-guide.md)。

**当前状态（2026-12-22）**：已 fork 原插件并完成团队功能源码与构建产物 `dsh-ccteamtask/lib/client.js`（`node build.mjs` 通过）。**插件尚未安装到任何 DSH profile，界面手工验收尚未执行**；DSH 宿主的具体本地插件安装方式待按所用 DSH 版本确认（本机存在运行中的 DeepSeek Harness，但未修改其 profile 配置）。

## 2. 安装前置

| 项目 | 要求 | 说明 |
|---|---|---|
| DSH 宿主 | 支持 DSH 插件（peer `@deepseek-ai/dsh >=0.2.2-rc.5`） | 版本以实际环境为准 |
| 后端服务 | 团队功能必需 | `ccteamtask` 后端已启动并可访问（HTTPS 建议）；个人台账离线可用但首次需登录获取 `userId` |
| 浏览器 | 支持 IndexedDB、localStorage | 通过 HTTPS（或 localhost）访问 |
| 插件构建产物 | `dsh-ccteamtask/lib/client.js`（已随仓库提交）及 `index.js`/`cordis.patch.yml`/`locale/`/`icon.svg` | 已构建 |
| 原个人插件 | 需要被团队版替代 | 团队版安装后卸载原个人插件 |

## 3. 构建（已验证）

在 `dsh-ccteamtask/` 目录执行：

```powershell
npm install --legacy-peer-deps
node build.mjs      # 产出 lib/client.js
```

- 插件 id 在 `cordis.patch.yml`、`index.js`、`build.mjs`、`__ModuleLoader__.load({id})` 四处为 `dsh-ccteamtask`。
- 重新生成 API 类型（后端运行后）：`npx openapi-typescript http://localhost:8000/openapi.json -o src/client/api-types.ts`。

## 4. 安装步骤

| 步骤 | 操作内容 | 执行方式 | 状态 |
|---|---|---|---|
| 1 | 准备插件构建产物 | 使用本仓库 `dsh-ccteamtask/`（含 `lib/client.js`、`cordis.patch.yml` 等） | 已完成 |
| 2 | 安装团队版插件 | 按所用 DSH 版本的插件/本地插件安装方式安装 `dsh-ccteamtask`（本机 DSH profile 未被修改） | 待执行 |
| 3 | 卸载原个人插件 | 在 DSH 中卸载原个人任务台账插件 | 待执行 |
| 4 | 首次登录 | 在登录页输入后端服务地址与 Access Token（`type=password`，提供显示/隐藏与清除） | 代码已实现，待界面验证 |
| 5 | 验证功能 | 查看个人台账、团队台账、我的台账、任务抽屉与历史、指派、归档、用户管理 | 待手工验收 |

> 旧个人库不会被打开、迁移或删除；升级后旧个人数据在新版中不可见（D03、D27）。

## 5. 安装验证清单（均待 DSH 手工执行）

| 验证项 | 验证方式 | 预期结果 | 状态 |
|---|---|---|---|
| 插件入口 | 打开 DSH 侧栏 | 出现“团队任务台账”入口 | 未执行 |
| 登录与身份 | 有效 Token 登录 | 登录成功并进入台账；Token 不出现在 URL/控制台日志 | 未执行 |
| 离线行为 | 后端不可用时打开插件 | 个人台账可读写；团队台账只读并提示数据可能过期 | 未执行 |
| 401 处理 | 无效/已重置 Token 或服务端返回 401 | 清除 `auth` 与 `identity`，回登录页 | 未执行 |
| 数据隔离 | 切换 Token 登录另一用户 | 看不到上一用户个人任务、个人扩展与团队缓存 | 未执行 |
| 旧库保护 | 浏览器存在旧个人插件库 | 旧库不被打开、迁移或删除 | 未执行 |
| 增量同步 | 另一用户修改/归档任务后等待 30s 或窗口 focus | 团队台账自动更新/移除 | 未执行 |

完整用例见 [前端测试计划](../../testing/dsh-ccteamtask/test-plan.md)。

## 6. 升级与回滚

- 升级前端插件时替换为新版本构建产物，沿用替代安装方式；具体 DSH 升级步骤待宿主确认。
- 升级前建议记录当前插件版本并备份后端数据库；前端本地库通过 Dexie `version` 只追加迁移，不得修改已发布版本。
- 回滚：替换为旧版本构建产物并重新加载插件；不得以回滚为由删除旧个人库或团队缓存数据。

## 7. 安全注意事项

- 使用 HTTPS 访问后端；Token 仅存 localStorage `dsh-ccteamtask:auth`，由 `src/client/auth/tokenStore.ts` 唯一接触。
- Token 不得进入 URL query、`console.log`、错误上报或 `fetch` query 参数；输入框 `type=password`，提供显示/隐藏与清除。
- 不在浏览器中保存明文密码；Token 明文仅由管理员在创建/重置时交付一次。
- 个人数据与 `taskExt` 仅存本地、永不上传；团队数据以服务端为准，前端不绕过 API 写入。
- 插件不使用 `dangerouslySetInnerHTML`；依赖 React 默认转义。

## 8. 故障处理

| 场景 | 处理方式 | 状态 |
|---|---|---|
| 提示服务不可用/连接异常 | 团队台账只读并提示数据可能过期，写操作禁用；个人台账继续可用 | 代码已实现，界面验收待执行 |
| 登录提示“无法连接服务”，后端日志出现 `OPTIONS ... 405` | 跨域预检失败：确认后端 `ccteamtask/.env` 的 `CORS_ORIGINS=*`（默认放通），或写入当前页面来源 `location.origin`（如 `http://127.0.0.1:<DSH端口>,http://localhost:<DSH端口>`）；重启后端（`python -m app`）后重试 | 根因已修复（默认 `CORS_ORIGINS=*`） |
| 登录失败/401 | 提示失败；自动清除 `auth` 与 `identity`、关闭两库、回登录页 | 代码已实现，界面验收待执行 |
| 修改或指派返回 409 | 用最新行刷新缓存，提示“已被他人修改”，保留草稿供重提；不自动合并 | 代码已实现，界面验收待执行 |
| 团队任务归档后 `taskExt` | 不物理删除；界面标“关联任务已归档或不可用”，提供手动清理 | 代码已实现，界面验收待执行 |
| 升级后旧个人数据看不到 | 属预期行为：旧个人库不打开、不迁移、不删除（D27） | 设计约定 |
