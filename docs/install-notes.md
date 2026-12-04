# 安装 / 填票 / 探针 / 回滚 操作卡（dsh-plugin-manmanbuy）

> 面向操作者。装的是 web profile（`/root/.dsh/profiles/web`，pnpm 管理）。
> 当前状态：**插件已装好，票已失效**；填一张新票即可用（旧票死票形态见 `docs/verification.md` §3）。
> 脚本不会自动重启宿主，重启这一步永远由人做。
>
> 兄弟文档：[`README.md`](../README.md)（总览 / 用法 / 已知限制）· [`docs/contract.md`](contract.md)（契约 v1.5）
> · [`docs/acceptance.md`](acceptance.md)（验收基线与逐任务结论）

## 0. 一句话速查

```bash
cd /root/github/repos/dsh-plugin-manmanbuy && npm run build     # 改过代码才需要
node scripts/install-profile.mjs --dry-run                       # 先看计划（零写入）
node scripts/install-profile.mjs                                 # 装机（会打印 stamp 与回滚命令）
# 重启 dsh web 生效
node scripts/install-profile.mjs --rollback <stamp>               # 回滚（或照下面 §4 手工 cp）
```

## 1. 安装

前置：`pnpm` 在 PATH（web profile 由 pnpm 管理，**不用 npm install**）；仓库已构建出
`lib/index.js` 与 `lib/client.js`。

| 步 | 命令 | 说明 |
|---|---|---|
| 1 | `cd /root/github/repos/dsh-plugin-manmanbuy && npm run build` | 构建；`lib/client.js` 会被 `wrap-client.cjs` 包装成宿主客户端模块 |
| 2 | `node scripts/install-profile.mjs --dry-run` | 打印将要写的两行、备份文件名、`pnpm install` 命令、回滚命令；**零写入** |
| 3 | `node scripts/install-profile.mjs` | 备份 `package.json` 与 `pnpm-lock.yaml` → 双写 → `pnpm install` → 校验 link 解析 |
| 4 | 重启 `dsh web` | 插件加载需要重启；脚本不会自动重启 |

装机脚本做的事（契约 §15）：
1. 备份成 `package.json.bak-<stamp>-manmanbuy`、`pnpm-lock.yaml.bak-<stamp>-manmanbuy`（`<stamp>` = `YYYYMMDD_HHMMSS`）；
2. `dependencies` 增加 `"dsh-plugin-manmanbuy": "link:/root/github/repos/dsh-plugin-manmanbuy"`；
3. `dsh.profile.bundles` 末尾追加 `"dsh-plugin-manmanbuy"`（**两处都要有，缺一处宿主不加载**）；
4. 写完逐键核对「除新增两处外其余键与备份完全相同」，不符立刻回滚，退出码 4；
5. `pnpm install`，再把 `node_modules/dsh-plugin-manmanbuy` 解析到仓库路径核对一次。

幂等：两处都已有包名就直接打印「已安装」退出 0，不重复写。

## 2. 填票（首次）

票只能由真实微信客户端签发，插件不自造。首次启动时宿主会**一次性只读导入**旧凭证
（`session` + `dev_id`，来源文件只读、不改权限、不改 mtime），之后只认数据目录里的文件：

```
$DSH_HOME/data/dsh-plugin-manmanbuy/
├── token.txt      0600 普通文件（旧票导入后 mtime 继承来源，用于估算票龄）
├── dev_id.txt     0600 普通文件
├── state.json     导入记录 / 会话结论 / 探针 / 上次成功 / 最近错误
├── settings.json  设置卡写入的 proxy、probeIntervalMin
└── engine.log     探针与导入日志（不含票值）
```

换票两条路，任选其一：

| 路径 | 操作 | 说明 |
|---|---|---|
| 设置卡（推荐） | 重启后在插件设置区（`plugins.bundle.config` 槽位，与 zhihu / xhs 设置卡同一位置）打开「慢慢买」，在 **token** 密码框粘贴新票、可选填 **dev_id**，点「保存」 | 只写不打印：保存后输入框清空，只显示「••••（32 位）· 更新于 …」；保存后**立即探一枪** |
| 会话工具 | `mmb_token(action="set", token="<新票>", dev_id="<unionId>")` | 同样只写不打印，写盘后立即探测；`action="status"` 只看元数据不联网 |

同一张卡上还能改：

- **proxy**：空 = 直连；`http://host:port` 或 `https://host:port`（`socks5://` 会被拒）。
- **探针间隔**：分钟，`0` = 关闭，否则 10–10080（默认 360 = 6 小时）。票失效后探针照常跑，
  换票后自动恢复。

## 3. 探针（票活没活，只看它）

- 探针 = **一次最小搜索**（固定 `key=mmb_probe`），打的是业务端点；**不用**杂项分发端点判活
  （Hermes 那套对死票照常返回 OK，已实测复现假绿）。
- 自动：宿主加载插件 30 秒后第一枪，之后按探针间隔。手动：设置卡「立即探测」按钮，或
  `mmb_status(refresh=true)`。
- 判读：
  - `alive` → 状态条绿「会话票有效 · 上次业务成功 …」；
  - `dead` → 状态条**红**「会话票已失效，请填新票」，并带 `code` / `restrictAction`（当前票：
    `code=7700`、`restrictAction=requestLogin`）；`dead` 是确定性结论，**不要重试**，直接换票；
  - `unknown`（合法 JSON 但不是该端点的形态：网关页、缺 `searchData`、`null` / `[]` / `{}`）→
    状态条「**无法判定：上游响应形态异常**」。它会把之前的「有效」**撤回**，但不覆盖已有的「失效」；
    这不是票死了，也别当成票活着（契约 R-9.6 / R-9.8）。
  - `error`（网络/超时/HTTP/解析）→ 「不确定」，**不会**把之前的 alive/dead 结论改掉，
    详情看状态区最近错误那一行的原样 `stage`。
- `mmb_status` 在票死时**本身仍返回 ok**，死体现在 `data.session.result="dead"` 与
  `data.session.restrict_action`；设置卡与状态工具两处都能看到，不会静默。

## 4. 回滚

当前安装的 stamp：**`20261130_213332`**（备份文件已在 profile 目录里）。一条命令：

```bash
node /root/github/repos/dsh-plugin-manmanbuy/scripts/install-profile.mjs --rollback 20261130_213332
```

手工等价命令（脚本打印的也是这几行；`--dry-run` 下已验证可执行、零写入）：

```bash
cd /root/.dsh/profiles/web
cp /root/.dsh/profiles/web/package.json.bak-20261130_213332-manmanbuy package.json
cp /root/.dsh/profiles/web/pnpm-lock.yaml.bak-20261130_213332-manmanbuy pnpm-lock.yaml
pnpm install
# 重启 dsh web 后生效
```

回滚纪律：

- 回滚**不删数据目录**（token / dev_id 是机器资产，重装后直接可用，N-15f）；确需清空由人手工删。
- 回滚完成后 `package.json` / `pnpm-lock.yaml` 与备份**逐字节相同**（t6 已实测往返：md5 与装机前一致）。
- 脚本不会自动重启宿主（N-15a）。回滚前若备份不存在，脚本退出 2，什么都不做（N-15g）。

## 5. 人工确认项（装机后看一次）

| 编号 | 动作 | 期望 | 结果 |
|---|---|---|---|
| **M1** | 重启 `dsh web`，到 `plugins.bundle.config` 槽位（与 zhihu / xhs 设置卡同一位置）打开本插件 | 出现「慢慢买」设置卡；**左侧栏没有「慢慢买」入口** | ☐ 待人工 |
| M2 | `dsh --profile web --dump-config`，查 `id: dsh-plugin-manmanbuy` | 出现该条目，`config` 为契约 §4 默认 9 项 | ☐ 待人工 |
| M3 | 会话里调 `mmb_status` | 票未配置/已失效时直说；不出现任何票明文 | ☐ 待人工 |
| M4 | 看设置卡状态区，点一次「立即探测」 | 票龄 / 上次业务成功 / 最近错误 / 探针结果四行齐全；探测后刷新；死票时状态条变红并显示 `code` 与 `restrictAction` | ☐ 待人工 |
| M5 | `ls -la $DSH_HOME/data/dsh-plugin-manmanbuy` | `token.txt` / `dev_id.txt` 为 `0600` 普通文件（非软链），或尚未存在 | ☐ 待人工 |

> M1 为什么必须人工：设置卡在宿主里的实际渲染位置无法从离线 SSR 断言，只能重启后瞄一眼
> （contract §15.4）。离线侧已经断言「客户端只注册 1 个 `plugins.bundle.config` 槽位、
> 没有第二个 slot / 侧栏页」（`npm run smoke:client` U3/U4/U7、`npm run verify:install` V3）。

## 6. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 插件在宿主里没出现 | `dependencies` 或 `dsh.profile.bundles` 少写了一处；或没重启 | `grep dsh-plugin-manmanbuy /root/.dsh/profiles/web/package.json` 应两处都在；重启 `dsh web` |
| 设置卡显示「未配置会话票」 | 首次导入没成功（来源不存在/字段缺失） | 手工在设置卡粘贴新票；`mmb_status` 的 `import.result` 会给具体原因 |
| 状态条红、`code=7700` | 票失效（确定性） | 换新票，别重试 |
| 状态条说「请先登录」 | 空票 / 票没带上 | 填票；这是 form=C，与 form=A 区分显示 |
| 状态条说「无法判定：上游响应形态异常」 | 上游回了合法 JSON 但不是该端点的形态（网关 / 风控页 / 缺 `searchData`） | 不是票失效，也不代表有效；看状态区 `last_error.stage`，稍后点「立即探测」或调一次 `mmb_search` 复判 |
| `pnpm install` 报 engine 警告 | profile 里其它插件要求 node ≥24 | 与本插件无关，忽略 |
| 想确认数据目录在哪 | 配置 `dataDir` 为空时 = `$DSH_HOME/data/dsh-plugin-manmanbuy` | `$DSH_HOME` 未设时为 `~/.dsh` |
