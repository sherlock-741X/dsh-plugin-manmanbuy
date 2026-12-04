# 打包 / 装机 / 烟测证据（t6 初测 + t9 收尾复核）

> 复核对象：t4 服务端数据面 + t5 单一设置卡 + t11 三条路由 + t13/t16 的判活收紧与「撤回」+ t20 注释修复。
> 契约以 `docs/contract.md` v1.5 为准。本文件只记录**实际跑过的命令、退出码与关键输出**；
> 没有跑过的（如票活时的三链路结构断言）一律标成未验证，不写成通过。

> **计数以本文件为准**（t9 收尾复核，2026-11-30 22:32–22:45 全量复跑最后一版代码）：
> 离线 `smoke:core` **294** 条 / `smoke:client` **35** 条、`verify:install` **48/48**、
> `smoke:live` **11 PASS / 4 SKIP**、`npm pack` **30 个文件（70.0 kB）**。
> t6 首次记录（判活收紧之前的实现）里各条计数都更小，那是**旧版本**的产物；
> 旧计数已按最后一版代码整组刷新、不在本文件保留；§5 装机与 §6 回滚的证据仍然有效（profile 的 stamp、
> 备份文件与 link 解析在本轮复核时逐项复查过，未变）。

- 时间：t6 2026-11-30 21:22–21:45；**t9 收尾复核 2026-11-30 22:32–22:45**（+08:00）
- 环境：node v22.23.1 / pnpm 12.23.0 / `DSH_HOME=/root/.dsh` / profile=`web`
- 仓库：`/root/github/repos/dsh-plugin-manmanbuy`（`dsh-plugin-manmanbuy@0.1.0`）
- 票状态：**已失效**（旧票 2026-11-07 12:07 写入，票龄已超 560 小时；三条链路实测均为死票形态）

## 0. 总览

| # | 命令（在仓库根目录） | 退出码 | 结论 |
|---|---|---|---|
| 1 | `npm run build` | 0 | 服务端 + 客户端编译并包装 `lib/client.js` |
| 2 | `npm run smoke` | 0 | 离线全绿：`smoke:core` 294 条 PASS / `smoke:client` 35 条 ✓（合计 329） |
| 3 | `npm run smoke:live` | 0 | 票死 → 三种形态 SKIPPED，`mmb_status` 如实 dead，11 PASS / 4 SKIP / 0 FAIL |
| 4 | `npm pack --dry-run` | 0 | 30 个文件 / 70.0 kB；真实 tarball 27 个 `lib/` + `cordis.patch.yml` + `package.json` + `README.md` |
| 5 | `npm run verify:install` | 0 | 48/48 PASS（V1–V10 + 路由功能级断言 V4e–V4v） |
| 6 | `npm run install:profile -- --dry-run` | 0 | 装机计划打印完整，零写入（profile md5 不变） |
| 7 | `npm run install:profile` | 0 | 双写 `dependencies` + `dsh.profile.bundles`；`pnpm install` 7.2s；link 解析通过 |
| 8 | `npm run install:profile -- --rollback <stamp> --dry-run` | 0 | 回滚计划打印完整，零写入 |
| 9 | `npm run install:profile -- --rollback <stamp>` | 0 | 真实回滚：`package.json` / `pnpm-lock.yaml` 与备份**逐字节一致**，link 被移除 |
| 10 | `cd /root/.dsh/profiles/web && pnpm ls dsh-plugin-manmanbuy` | 0 | `dsh-plugin-manmanbuy@link:../../../github/repos/dsh-plugin-manmanbuy` |

## 1. 构建

```
$ npm run build
> dsh-plugin-manmanbuy@0.1.0 build
> node scripts/build.mjs
Successfully wrapped lib/client.js
[build] 完成
EXIT=0
```

## 2. 离线烟测 `npm run smoke`

`package.json` 里 `smoke` 是 **t6 新增的聚合别名**（契约 §14 只列了 `smoke:core` / `smoke:client` 两条，
验收命令要求 `npm run smoke`）：内容为 `node scripts/smoke-core.mjs && node scripts/smoke-client.mjs`，
两条都注入假传输层、零外网、不读真实票。

```
$ npm run smoke
...
合计 294 条断言：PASS 294，FAIL 0
...
smoke:client 35/35 通过
预览已写入 .../preview/index.html
EXIT=0
```

## 3. 在线烟测 `npm run smoke:live`

`scripts/smoke-live.mjs`。**票死不是插件缺陷**：打印 `SKIPPED(...)` 并 exit 0，但必须同时断言
`mmb_status` 自己报 dead（L1/L2），不许静默绿。

### 3.1 场景 A：真实数据目录已有票（宿主装完插件后首次启动已只读导入）

```
$ npm run smoke:live
== smoke:live（在线；票死 → SKIPPED + exit 0；票活 → 结构断言）==
模式: 数据目录=/root/.dsh/data/dsh-plugin-manmanbuy（已有票）
[ INFO ] 真实数据目录已有票 → 只读复制进临时目录再跑（token 32 位 / dev_id 28 位；值不打印）
[ PASS ] L0b 真实数据目录全程零写入（token/dev_id/state/engine.log 的 size+mtime+mode+ino 不变） — token.txt:未变 dev_id.txt:未变 state.json:未变 engine.log:未变
-- [0] 路由契约（恰好 3 条；只注册，不出网）--
[ PASS ] L0r   路由恰为 GET /status、POST /settings、POST /probe 三条
[ PASS ] L0r-2 没有 search / trend / prom 页面代理路由，且每条 requestBody=buffered
[ PASS ] L0r-3 GET /status 离网可读（不触发上游）— HTTP 200 upstream=0
-- [1] 探针（最小搜索）--
[ INFO ] 探针结果: dead elapsed=160ms stage=token_dead
[ SKIP ] L1  — SKIPPED(code=7700 · form=A（search code=7700）)
        探针明细: result=dead code=7700 form=A where=data,result restrictAction=requestLogin error_code=session_invalid
[ PASS ] L2   mmb_status 如实报 dead — data.session.result=dead
[ PASS ] L2b  死票带可读的 restrictAction / code — restrict_action=requestLogin code=7700
[ PASS ] L2c  死票不伪装成 ok 信封
-- [1b] 趋势端点的死票形态（form=B）--
[ SKIP ] L1b  — SKIPPED(form=B · trend code=0 msg="token失效")
[ PASS ] L1b-2 form=B 精确匹配「token失效」，不是普通业务错误 — code=0
-- [1c] 空票形态（form=C；空票诊断：不带任何真实票）--
[ SKIP ] L1c  — SKIPPED(form=C · trend code=0 msg="请先登录"（空票）)
[ PASS ] L1c-2 form=C 判定为 not_logged_in（与失效票区分）
[ PASS ] L1c-3 空票诊断零落盘（cfg.dataDir 文件集合与每个文件 size/mtime/ino 不变）
[ PASS ] L1c-4 空票诊断恰 1 个请求 — requests=1
[ SKIP ] L3   search/trend/prom 结构断言 — SKIPPED(token_dead · 票活后重跑本脚本即恢复)
== 结论：SKIPPED 票死（form=A），exit 0 ==
EXIT=0        # 11 PASS / 4 SKIP / 0 FAIL
```

三形态的真实来源（同一张旧票实测）：

| 形态 | 端点 | 观测到的响应 | 插件判定 |
|---|---|---|---|
| A | `POST /japi/sprice/queryMiniPrograms`（search / prom2） | `code=7700`，`data.restrict=true` + `result.restrict=true` | `token_dead`，`form=A`，`restrict_action=requestLogin`，`where=[data,result]` |
| B | `POST /weixin/trendApp.ashx`（trend） | `code=0`，`msg="token失效"` | `token_dead`，`form=B`（**只认精确 msg**，`链接失效` 不算） |
| C | 同一 trend 端点 + 空票 | `code=0`，`msg="请先登录"` | `token_dead`，`form=C`，`error_code=not_logged_in` |

> form=C 是「空票诊断」：插件自身在未配置票时是 `config_missing`（根本不发请求），
> 所以脚本用 `__test.endpoints(post, cfg, '', '')` 直接打趋势端点观察真实响应。
> 该请求不带任何真实票，输出里也明确标注了是空票诊断。

### 3.2 场景 B：真实数据目录无票（v1.3 起一律 SKIPPED，不读旧凭证）

```
$ DSH_HOME=/tmp/t9-no-ticket-home npm run smoke:live
模式: 数据目录=/tmp/t9-no-ticket-home/data/dsh-plugin-manmanbuy（无票）
[ INFO ] 真实数据目录没有 token.txt / dev_id.txt：按契约 v1.3 不读旧凭证，直接 SKIPPED
[ SKIP ] L1 — SKIPPED(token_missing · 真实数据目录没有可用票)
== 结论：SKIPPED(token_missing)，exit 0（外部状态，不是插件缺陷）==
EXIT=0
```

无票路径的纪律（契约 v1.3 §14.3 / §16 X-12）：**不再读旧凭证文件，也不得以 `importFromHermes` 触发导入**——
t6 当时的场景 B 是「走一次只读导入再断言」，t15（v1.3）把它收掉了，理由是脚本不该为了凑出 PASS 去碰旧凭证
（导入是宿主首次启动的行为，已由 `verify:install` V6 覆盖）。无票就是外部状态，如实 SKIP。

### 3.3 凭证纪律的实际执行（本轮复核逐条对照）

| 纪律（X-12） | 本轮观测 |
|---|---|
| 只读真实数据目录 | L0b：四个文件 `size+mtime+mode+ino` 前后一致 |
| 票只进 `mkdtemp`（0600）、退出即删 | `[ INFO ] 只读复制进临时目录再跑`，脚本结束时删目录 |
| 不打印票值 | 输出只有长度（32 / 28）与诊断字段；扫描无 24 位以上连续串 |
| 不装定时器 | 脚本只调 `__test` 与探针函数，不 `apply` |
| 不写仓库 | 仓库工作区与 `lib/` 时间戳未变 |
| 对旧凭证没有例外 | 无票路径直接 SKIP（§3.2），不读来源文件 |

## 4. 打包

```
$ npm pack --dry-run
npm notice total files: 30
npm notice package size: 70.0 kB
npm notice unpacked size: 219.8 kB
dsh-plugin-manmanbuy-0.1.0.tgz
EXIT=0
```

真实 tarball（`npm pack --pack-destination /tmp/t6-evidence/pack`，EXIT=0）解包清单：

```
package/README.md
package/cordis.patch.yml
package/lib/client.js  ... package/lib/tools.js（27 个 lib 文件，js + d.ts）
package/package.json
```

```
$ tar -tzf dsh-plugin-manmanbuy-0.1.0.tgz | grep -c '^package/lib/'         → 27
$ tar -tzf dsh-plugin-manmanbuy-0.1.0.tgz | grep -c '^package/cordis.patch.yml$' → 1
$ tar -xzOf … package/package.json | node -e 'JSON.parse(...)'
name=dsh-plugin-manmanbuy version=0.1.0 files=["lib","cordis.patch.yml"] main=lib/index.js bundlePatch={"patch":"./cordis.patch.yml"}
EXIT=0
```

`src/`、`scripts/`、`preview/`、`node_modules/`、`docs/` 都不进包（`files` 白名单 `["lib","cordis.patch.yml"]`；
`README.md` 与 `package.json` 由 npm 自动带上，不受白名单约束——这是 t9 补 README 之后的包构成）。

## 5. 装机

profile 由 **pnpm** 管理（有 `pnpm-lock.yaml`、无 `package-lock.json`），所以装/回滚都用 pnpm（F-5）。

```
$ npm run install:profile -- --dry-run
[dry-run] 将要做的改动（零写入）：
  1) 备份: cp /root/.dsh/profiles/web/package.json /root/.dsh/profiles/web/package.json.bak-20261130_213254-manmanbuy
  2) 备份: cp /root/.dsh/profiles/web/pnpm-lock.yaml /root/.dsh/profiles/web/pnpm-lock.yaml.bak-20261130_213254-manmanbuy
  3) 写 package.json: dependencies["dsh-plugin-manmanbuy"] = "link:/root/github/repos/dsh-plugin-manmanbuy"
  4) 写 package.json: dsh.profile.bundles 追加 "dsh-plugin-manmanbuy"
  5) 安装: cd /root/.dsh/profiles/web && pnpm install
  6) 校验: node_modules/dsh-plugin-manmanbuy 解析到 /root/github/repos/dsh-plugin-manmanbuy
[dry-run] 结束：没有写任何文件。
EXIT=0     # 前后 profile md5 未变
```

真实装机（当前生效的一份：`stamp=20261130_213332`；首次装机 `stamp=20261130_213300` 已被回滚往返验证消费）：

```
$ npm run install:profile
已备份：/root/.dsh/profiles/web/package.json.bak-20261130_213332-manmanbuy
        /root/.dsh/profiles/web/pnpm-lock.yaml.bak-20261130_213332-manmanbuy
已写入：dependencies["dsh-plugin-manmanbuy"] = "link:/root/github/repos/dsh-plugin-manmanbuy"
已写入：dsh.profile.bundles += "dsh-plugin-manmanbuy"

$ cd /root/.dsh/profiles/web && pnpm install
+ dsh-plugin-manmanbuy <- ../../../github/repos/dsh-plugin-manmanbuy
Done in 7.2s using pnpm v12.23.0

校验通过：node_modules/dsh-plugin-manmanbuy → /root/github/repos/dsh-plugin-manmanbuy
EXIT=0
```

核对（脚本内 + 独立复查）：

| 项 | 结果 |
|---|---|
| 两处都写包名 | `dependencies["dsh-plugin-manmanbuy"] = "link:/root/github/repos/dsh-plugin-manmanbuy"`；`dsh.profile.bundles` 末项 = `dsh-plugin-manmanbuy` |
| 其余键未变 | 把新增的两处从当前文件移除后与备份深比较：**相同** |
| 备份命名 | `package.json.bak-<YYYYMMDD_HHMMSS>-manmanbuy`（lock 同规则） |
| 备份 = 装机前状态 | `package.json` md5 `38cfaae61909bfad1be60d1c52c2bced`、`pnpm-lock.yaml` md5 `0dd2a21a14a725f0f42411781e1f1a19`，与装机前 md5 逐字节一致 |
| 装完后的当前值 | `package.json` md5 `da1053828c023bb614b0e7fdd4d0303d`、`pnpm-lock.yaml` md5 `3c47f601833f42e9d7626180847759ae`（2026-11-30 22:45 复核）。与备份的差异**恰好只有新增的两行**（`dependencies` 一条 + `bundles` 一项），`diff` 已逐行看过，无其它改动 |
| link 解析 | `node_modules/dsh-plugin-manmanbuy -> ../../../../github/repos/dsh-plugin-manmanbuy`，`pnpm ls` 退出码 0 |
| profile 的 `cordis.patch.yml` | 未改动（N-15d） |
| 宿主 | 未自动重启，只提示需重启 `dsh web`（N-15a） |

装完后正在运行的 `dsh web` 已加载到本插件（profile 里两处都有包名，宿主热加载）。真实数据目录随之出现
首次启动的证据（只读导入 + 探针，均为插件自身行为，不含票值）：

```
$ cat $DSH_HOME/data/dsh-plugin-manmanbuy/state.json | 摘录
"import":  { "attempted_at": "2026-11-30T13:33:34.322Z", "result": "ok", "from": "legacy-credential" }
"session": { "result": "dead", "code": 7700, "restrict_action": "requestLogin", "form": "A", ... }
$ tail engine.log
2026-11-30 13:33:34 已从旧凭证一次性导入 session(len=32) dev_id(len=28)
2026-11-30 13:37:31 ★ 探针 dead code=7700 restrictAction=requestLogin where=data,result（120ms）
```

> 说明：这是「插件在真实宿主里确实被加载并工作」的旁证，不是 M1。M1（设置卡渲染位置）仍需人工看一眼。

## 6. 回滚

```
$ npm run install:profile -- --rollback 20261130_213332 --dry-run
== 回滚 dsh-plugin-manmanbuy（profile=web，stamp=20261130_213332）==
将执行：
  cd /root/.dsh/profiles/web
  cp /root/.dsh/profiles/web/package.json.bak-20261130_213332-manmanbuy package.json
  cp /root/.dsh/profiles/web/pnpm-lock.yaml.bak-20261130_213332-manmanbuy pnpm-lock.yaml
  pnpm install
[dry-run] 零写入：以上命令没有执行。
EXIT=0
```

真实回滚往返（用首装 `stamp=20261130_213300`，回滚后**再装回**，最终状态是已安装）：

```
$ npm run install:profile -- --rollback 20261130_213300
dependencies:
- dsh-plugin-manmanbuy 0.1.0
Done in 171ms using pnpm v12.23.0
已回滚：package.json 与备份逐字节相同；lock=已覆盖
重启 dsh web 后生效（脚本不会自动重启宿主，N-15a）。
EXIT=0

$ md5sum /root/.dsh/profiles/web/package.json /root/.dsh/profiles/web/pnpm-lock.yaml
38cfaae61909bfad1be60d1c52c2bced  package.json      # == 装机前
0dd2a21a14a725f0f42411781e1f1a19  pnpm-lock.yaml    # == 装机前
$ ls /root/.dsh/profiles/web/node_modules/dsh-plugin-manmanbuy
ls: cannot access '...': No such file or directory      # link 已移除
```

回滚后再装回（`stamp=20261130_213332`，EXIT=0），当前 profile 已安装本插件（`link:` 指向仓库）。
回滚后 md5 回到 `38cfaae6…` / `0dd2a21a…`（与备份一致），装回后是 `da105382…` / `3c47f601…`（见 §5 表）——
两个值都只描述「有没有那两行」，不代表别的东西被改过。

## 7. `npm run verify:install`（48/48）

stub 上下文真实 `import lib/index.js` + 真宿主同一条客户端加载路径 + 假传输层把三条路由真的调一遍。

| 组 | 断言 | 结果 |
|---|---|---|
| V1 | `name` / `inject=['tools']` / `Config` 导出 | 3 PASS |
| V2 | `tools.register` 恰为 `mmb_prom, mmb_search, mmb_status, mmb_token, mmb_trend`（无多无少） | PASS |
| V3 | 客户端：`inject` 恰 1 次 `plugins.bundle.config`；`register` 恰 1 次且声明深等于 `{key,name}`；无第二个 slot / 侧栏页 | 6 PASS |
| V4 | 路由恰 3 条（`status`/`settings`/`probe`）、无 search/trend/prom、每条 `requestBody:'buffered'`、方法正确 | 4 PASS |
| V4 功能 | `GET /status` 200 且**离网**（0 次上游）· `?probe=1` 也不出网 · `POST /settings` 一次写入 token+dev_id+proxy+探针间隔 · token 落盘 0600 · 响应无明文 · 死票下 probe=dead · 死票后 `/status` 报 dead · `POST /probe` **HTTP 200 + `stage=token_dead`** 且 `ok=false`（不被判为正常）· 探针打的是 search 不是 `index_json.ashx` | 13 PASS |
| V5 | `dataDir()`（`DSH_HOME` 指向临时目录）=== `join($DSH_HOME,'data','dsh-plugin-manmanbuy')`；显式 `dataDir` 优先 | 2 PASS |
| V6 | `apply` 不抛错；临时数据目录无 `token.txt`/`dev_id.txt`（没读真实旧凭证）；装了 1 个探针 effect | 3 PASS |
| V7 | dispose 后定时器全清（created=1 / cleared=1 / leaked=0） | PASS |
| V8 | `name` / `engines` / `capabilities` / `dsh.client` / `files` / `exports` 与契约 §3 一致 | 6 PASS |
| V9 | `cordis.patch.yml` 含 `id`，config 恰 9 键，无 `token/session/secret/dev_id` 键名 | 3 PASS |
| V10 | `lib/client.js` 以 `window.__ModuleLoader__.load(` 开头且只出现一次 | PASS |

```
$ npm run verify:install
== 48/48 通过 ==
EXIT=0
```

## 8. 安全复核（与契约 §16 对照）

| 项 | 方法 | 结果 |
|---|---|---|
| X-1 仓库/文档/产物无真实票 | 用真实 `session`/`dev_id` 原文对全仓（排除 `node_modules`）做 `grep -rlF` | **0 命中** |
| X-2 旧凭证路径只在 `src/legacy-import.ts` | `grep -rn "\.hermes" src/ scripts/` | 只命中 `src/legacy-import.ts:17`（脚本改成 import `LEGACY_SOURCE_DEFAULT`，不再写字面量） |
| X-3 票文件 0600 普通文件 | `stat` + `readlink` 真实数据目录 | `token.txt mode=600 size=33`、`dev_id.txt mode=600 size=29`、非软链 |
| X-4 Hermes 零写入 | 导入/探测前后 `size/mtime/mode/ino` | 一致（L0b / §3.3），无票路径连读都不读（SKIPPED） |
| X-5 写票不回显 | `smoke:live` / `verify:install` 输出扫描 24 位以上连续字母数字串 | 0 命中；`POST /settings` 响应断言不含票与 dev_id |
| X-6 探针打业务端点 | V4v 记录的上游 URL | 只有 `…/japi/sprice/queryMiniPrograms`，无 `index_json.ashx` |
| X-11 单一设置卡 | V3、smoke:client U3/U4/U7 | 通过 |

> 本文件里出现的 32 位十六进制串只有一种来源：profile `package.json` / `pnpm-lock.yaml` 的 md5
> （用于证明回滚逐字节一致），不是任何票值；插件/脚本输出里
> 出现 24 位以上连续字母数字串的扫描结果为 0 命中（见 X-5）。

## 9. 与契约/任务书的差异（如实记录，不藏）

1. **`npm run smoke` 是聚合别名**（`smoke:core && smoke:client`，不含自己的断言）。契约 v1.2 §14 已把它与
   `build:server`、`build` 的实际命令一起回填，不再是「仓库有、契约没有」的偏差。
2. **路由契约检查放在 `verify:install`（V4）与 `smoke:core`（J6–J10）做功能级断言**（假传输层，零外网），
   `smoke:live` 里只做注册面静态检查（L0r 三条）。原因：在线脚本的凭证纪律（v1.3 §16 X-12）要求
   **真实数据目录零写入**（L0b），而 `POST /probe` 会按设计落 `state.json` / `engine.log`，在在线脚本里
   真跑它会破坏这条纪律。契约 v1.2 §14.5 已把这个归属写死。
3. **`smoke:live` 不读旧凭证、不写真实数据目录**：真实目录有票时**只读复制**进 `mkdtemp`（0600）再跑，
   L0b 断言前后 `size/mtime/mode/ino` 全等；没有票时**直接 SKIPPED(token_missing)**（v1.3 起，t6 当时的
   「无票就导入一次」已被 X-12 收掉）。`probeNow` 的落盘只发生在临时目录，退出即删。
4. **form=C 只能空票观测**：插件在未配置票时是 `config_missing`（不发请求），所以用空票直打趋势端点
   观察真实 `请先登录`。输出里明确写了「空票诊断」。
5. **票活时的三链路结构断言（L3）本轮仍未执行**：票已死是外部状态，脚本按 L1 打了 SKIPPED。票活后
   `npm run smoke:live` 会自动走 [2][3][4] 结构与口径断言，无需改脚本。

## 10. 仍未做的（留给人工）

- **M1（contract §15.4）**：重启 `dsh web` 后，人工到 `plugins.bundle.config` 槽位看「慢慢买」设置卡
  实际渲染位置，并确认左侧栏**没有**「慢慢买」入口。本机宿主尚未重启，脚本不会自动重启（N-15a）。
  操作卡见 `docs/install-notes.md`。
- **trend 两格的保守行为**（契约 v1.5 §19 K-19b / K-19c：正文不是对象 → `api_error` 不撤回；
  `code=1` + 空 `single` → `not_found` 不记 `alive`）经用户 2026-11-30「按现状收口」裁决**不再改**，
  且**没有脚本断言**，只能等票活后人工实测。
- 票活后的 `smoke:live` 三链路（L3）与设置卡「立即探测」在真实票下的前端渲染（smoke:client 已用夹具覆盖）。

## 11. 证据文件（本机，可复跑）

```
# t9 收尾复核（本轮计数与 §0 的表都来自这里；2026-11-30 22:32–22:45）
/tmp/t9-evidence/build.log           # 由 npm run build 输出（EXIT=0）
/tmp/t9-evidence/smoke-core.log      # 294 PASS
/tmp/t9-evidence/smoke-client.log    # 35/35
/tmp/t9-evidence/smoke.log           # 聚合 npm run smoke：294 + 35，EXIT=0
/tmp/t9-evidence/verify-install.log  # 48/48
/tmp/t9-evidence/smoke-live.log      # 11 PASS / 4 SKIP
/tmp/t9-evidence/pack-dryrun.log     # 30 files / 70.0 kB

# t6 首测遗留（历史证据，计数已被上面取代；装机与回滚部分仍然有效）
/tmp/t6-evidence/build.log
/tmp/t6-evidence/smoke.log
/tmp/t6-evidence/smoke-live.log
/tmp/t6-evidence/smoke-live-empty.log
/tmp/t6-evidence/pack-dryrun.log
/tmp/t6-evidence/pack-real.log
/tmp/t6-evidence/pack-parse.log
/tmp/t6-evidence/verify-install.log
/tmp/t6-evidence/pnpm-ls.log
/tmp/t6-evidence/rollback-manual.sh
```

> `/tmp` 下的日志是**过程证据**，随时可能被系统清掉；结论以本文件的命令与断言编号为准，
> 任何一条都可以在仓库根目录重跑复现（`npm run build` / `smoke` / `smoke:live` / `verify:install` /
> `pack --dry-run`）。

## 12. t9 收尾复核记录（最后一版代码）

2026-11-30 22:32–22:45（+08:00），在 t13 / t16 / t20 落地之后、按交付前状态全量复跑一次：

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `npm run build` | 0 | `Successfully wrapped lib/client.js` / `[build] 完成` |
| `npm run smoke:core` | 0 | `合计 294 条断言：PASS 294，FAIL 0` |
| `npm run smoke:client` | 0 | `smoke:client 35/35 通过` |
| `npm run smoke`（聚合） | 0 | 294 + 35，两条子命令均 exit 0 |
| `npm run verify:install` | 0 | `== 48/48 通过 ==`（含 V4p–V4v 路由功能级断言） |
| `npm run smoke:live` | 0 | 11 PASS / 4 SKIP / 0 FAIL；`dead form=A code=7700`、`form=B code=0`、`form=C not_logged_in` |
| `DSH_HOME=/tmp/t9-no-ticket-home npm run smoke:live` | 0 | `SKIPPED(token_missing)`，不读旧凭证（§3.2） |
| `npm pack --dry-run` | 0 | 30 files / 70.0 kB / 219.8 kB（比 t6 多一个 `README.md`） |
| `npm run install:profile -- --dry-run` | 0 | `已安装（两处都有包名）：不做任何改动`；link 解析通过（幂等复查） |

同时复查：profile 备份 `package.json.bak-20261130_213332-manmanbuy` 与
`pnpm-lock.yaml.bak-20261130_213332-manmanbuy` 仍在；真实数据目录 `token.txt` / `dev_id.txt` 仍是
`0600` 普通文件、非软链；`mmb_status` 报 `dead / code=7700 / form=A`（与本文件 §3 一致）。

> 本轮**没有**重新执行真实回滚（§6 的记录来自 t6 的真实往返）；§12 的 profile 检查是只读的
> `--dry-run` 与 `ls` / `stat`，没有写 profile。
