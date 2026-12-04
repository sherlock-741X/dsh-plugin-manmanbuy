# dsh-plugin-manmanbuy（慢慢买 · 历史价格查询）

> `0.1.0` · 4 个业务端点 · 5 个只读工具 · 1 张设置卡 · 纯 TypeScript，零运行时第三方依赖、无 Python、无浏览器。

慢慢买「历史价格查询」做成 DSH 只读插件：关键词搜索、历史价格曲线、到手价，外加会话票（`3rd_session`）自持与**真实业务端点**探针。
只做 DSH，不改 Hermes。

口径与实现的唯一真相源是 [`docs/contract.md`](docs/contract.md)（v1.5，21 章）；本 README 只讲怎么装、怎么填票、怎么读结果。

---

## 交付说明（先看这段）

**票当前已失效，填一张新票即用。**

| 项 | 实测（2026-11-30 22:40 +08） |
|---|---|
| 搜索 / 到手价端点 | `code=7700`，`data.restrict=true`、`result.restrict=true`，`restrictAction=requestLogin` → 判定 `dead`（form=A） |
| 历史曲线端点（同一张票） | `code=0` + `msg="token失效"` → 判定 `dead`（form=B，只认精确 msg） |
| 数据目录里的票 | 2026-11-07 12:07 写入的旧票，32 位 / `dev_id` 28 位 / `0600` 普通文件 / 非软链；票龄已超 560 小时 |
| 插件行为 | 如实报 `dead`，状态条红色「会话票已失效，请填新票」；**不假绿、不重试** |

- **怎么恢复**：把一张新票贴进设置卡（或 `mmb_token(action="set", token=…)`）→ 保存后插件立刻探一枪 → 状态条转绿即通。**不需要重装、不需要改配置**。
- **Hermes 侧零改动**：只在数据目录首次为空时读一次旧凭证（`~/.hermes/secrets/manmanbuy.json`，只读打开，不写、不改权限、不碰 mtime），之后两边各管各的。
- **活票也不是「一律绿灯」**：上游若是网关 / WAF 回的一段合法 JSON、或缺 `searchData` 这种「形态不符」响应，状态条显示**「无法判定：上游响应形态异常」**，不会凭空转绿（契约 v1.3 Q-12 取舍：拿不准就说不知道，宁可保守）。代价写在 [§6 已知限制](#6-已知限制) 最后两条。

---

## 1. 定位

**能力**（4 个业务端点 → 5 个工具）：

| # | 能力 | 端点 | 工具 | 说明 |
|---|---|---|---|---|
| 1 | 关键词搜索 | `POST /japi/sprice/queryMiniPrograms` | `mmb_search` | 返回搜索行；`price` 口径固定为**挂牌价**（`list`）。分词很宽松，插件不代为过滤 |
| 2 | 历史价格曲线 | `POST /weixin/trendApp.ashx` | `mmb_trend` | 规范化点列 + 五要素摘要（当前 / 最低 / 最高 / 趋势文字 / 服务端史低）；每个价格数字都带 `caliber` |
| 3 | 到手价 | `POST /japi/appsearching/prom2MiniPrograms` | `mmb_prom` | 固定两步：先搜索取第 `rank` 行，再问到价；挂牌价与到手价**并排分列**，不合并 |
| 4 | 探针 | 同 1（最小搜索） | `mmb_status` / `mmb_token` | 只打业务端点判票的死活；**不用**杂项分发端点（`index_json.ashx` 只作内部函数，Hermes 那套对死票照常返回 OK，已实测复现假绿） |

**边界（写死，不是建议）**：

- **只读**：不写商品数据、不下单、不登录、不点价保。写盘只有数据目录里的票 / 状态 / 设置。
- **查询只经工具**：前端**没有**搜索框、结果列表、曲线图、到手价面板。搜索 / 曲线 / 到手价只在会话里调 `mmb_search` / `mmb_trend` / `mmb_prom`。
- **前端只有一张设置卡**：与 zhihu / xhs 的 `plugins.bundle.config` 设置卡同构，管票、`dev_id`、代理、探针间隔和状态；没有侧栏页、没有第二个 slot。
- **零密钥配置面**：`cordis.patch.yml` 里没有任何 token / session / dev_id 字段；票只落在 `$DSH_HOME/data/dsh-plugin-manmanbuy/`。
- **票自持**：插件不自造票，也不调用微信登录；票只能由真实微信客户端签发（见 §3.4）。
- **不改 Hermes**：不写 Hermes 目录、不改它的票、不 import 它的代码；只有 `src/legacy-import.ts` 一个文件知道旧凭证路径。

---

## 2. 安装（link 到 web profile）与回滚

前置：`node ≥ 22.19.0`、`pnpm` 在 PATH（本机 web profile 由 pnpm 管理，**不要用 npm install 装 profile**）、DSH `>=0.2.2-0 <0.3.0`。

本机当前状态：profile = `/root/.dsh/profiles/web`，已装（`link:` 指向本仓库），装机戳 `20261130_213332`。

### 2.1 方式 A：link 到 profile（推荐，本机在用）

```bash
cd /root/github/repos/dsh-plugin-manmanbuy
npm run build                       # 改过代码才需要；产出 lib/ 与包装过的 lib/client.js

node scripts/install-profile.mjs --dry-run   # 先看计划：两处改动 + 备份名 + pnpm 命令 + 回滚命令（零写入）
node scripts/install-profile.mjs             # 真装：备份 → 双写 → pnpm install → 校验 link 解析
# 重启 dsh web 后生效（脚本不会自动重启宿主）
```

装机脚本做的四件事（契约 §15）：

1. 备份 `package.json` 与 `pnpm-lock.yaml` 成 `*.bak-<YYYYMMDD_HHMMSS>-manmanbuy`；
2. `dependencies` 加 `"dsh-plugin-manmanbuy": "link:/root/github/repos/dsh-plugin-manmanbuy"`；
3. `dsh.profile.bundles` 末尾追加 `"dsh-plugin-manmanbuy"`；
4. 逐键核对「除新增两处外其余键与备份完全相同」，不符则自动回滚并退出 4；再 `pnpm install`、核对 `node_modules/dsh-plugin-manmanbuy` 解析到仓库路径。

> **两处都要有包名**，缺一处宿主不加载。两处都已存在时脚本幂等：只打印「已安装」并退出 0。

### 2.2 方式 B：tgz（未在本机验证）

`npm pack` 产出的 tarball 是 30 个文件：27 个 `lib/`（js + d.ts）、`cordis.patch.yml`、`package.json`，以及 npm 自动带上的 `README.md`（`files` 白名单只写了 `["lib","cordis.patch.yml"]`，源码 / 脚本 / 文档都不进包）。装法同其它 DSH bundle（同样要让 `dependencies` 与 `dsh.profile.bundles` 两处都有包名）。本团队只实测了方式 A，方式 B 未在本机跑过。

### 2.3 回滚

```bash
# 一条命令（戳号见装机时打印的 printf，或 ls /root/.dsh/profiles/web/*.bak-*-manmanbuy）
node scripts/install-profile.mjs --rollback 20261130_213332

# 手工等价（脚本打印的就是这几行）
cd /root/.dsh/profiles/web
cp package.json.bak-20261130_213332-manmanbuy package.json
cp pnpm-lock.yaml.bak-20261130_213332-manmanbuy pnpm-lock.yaml
pnpm install
# 重启 dsh web 后生效
```

回滚纪律：

- 回滚**不删数据目录**——`token.txt` / `dev_id.txt` 是机器资产，重装后直接可用；确需清空由人手工删。
- 回滚后 `package.json` / `pnpm-lock.yaml` 与备份**逐字节相同**（t6 已做真实往返验证）。
- 备份不存在时脚本退出 2，什么都不做；脚本永不自动重启宿主。
- 操作细节与常见问题见 [`docs/install-notes.md`](docs/install-notes.md)。

---

## 3. 填票（token 自持）

票 = 慢慢买小程序的 `3rd_session`。**插件自造不了**，只能由真实微信客户端签发（§3.4）。存储：

```
$DSH_HOME/data/dsh-plugin-manmanbuy/     # $DSH_HOME 未设时 = ~/.dsh
├── token.txt      0600 普通文件（3rd_session + 换行，原子写）
├── dev_id.txt     0600 普通文件（unionId + 换行，原子写）
├── state.json     0644 导入记录 / 会话结论 / 探针 / 上次业务成功 / 最近错误（不含密钥）
├── settings.json  0644 设置卡写入的 proxy 与探针间隔覆盖（不含密钥）
└── engine.log     0644 探针与导入日志（不含票值）
```

### 3.1 首次：从 Hermes 只读导入（一次性）

数据目录第一次为空时，宿主启动后会评估一次导入。四个条件**全部**成立才读：

1. 配置 `importFromHermes !== false`（默认 `true`）；
2. `state.json` 里 `import.attempted_at` 为空（这个数据目录从未评估过）；
3. `token.txt` **不存在**（「存在但内容为空」不算，那是明确状态）；
4. 来源文件存在：`~/.hermes/secrets/manmanbuy.json`（键 `session` / `dev_id`；可用配置 `importSourcePath` 覆盖，只给离线烟测喂夹具用）。

流程与纪律：

- 只读打开来源文件，取 `session` 与 `dev_id` 两个字段；两个都非空才算成功。
- `token.txt` / `dev_id.txt` 的 **mtime 继承来源文件**（近似「上次换票时间」），所以票龄不会一律显示 0 小时；文案一律写「按写入时间估算」。
- 对来源文件**只做 `readFile` + `stat`**：不写、不改权限、不 rename、不建链接、不删除。Hermes 侧零改动。
- 评估过一次（无论成功失败）就写 `attempted_at`，**永不再评估**；之后来源文件换了新票也不会再导入。
- 失败不阻断启动：`import.result` 记 `source_missing` / `source_unreadable` / `parse_error` / `field_missing` / `field_invalid`，状态卡提示票未配置。

> 本机已导入一张 2026-11-07 的旧票（`import.result=ok`）。**它现在已失效**，见顶部交付说明。

### 3.2 之后：手动填新票（两条路，任选）

| 路径 | 操作 | 行为 |
|---|---|---|
| 设置卡（推荐） | 重启后到插件设置区（`plugins.bundle.config` 槽位，与 zhihu / xhs 设置卡同一位置）打开「慢慢买」，在 **token 密码框**粘贴新票，可选填 **dev_id**，点「保存」 | 保存后输入框清空，只显示「••••（32 位）· 更新于 …」；服务端**立即探一枪** |
| 会话工具 | `mmb_token(action="set", token="<新票>", dev_id="<unionId>")` | 与设置卡同一个落盘函数；写盘后同样立即探测 |

- 票格式：`^[A-Za-z0-9_-]{16,256}$`（现有票 32 字符）。不合规直接 `bad_input`，**不落盘**。
- 只写不打印：返回值、日志、错误消息里只有元数据（`configured` / `length` / `updated_at` / `mode` / `symlink`），任何情况下不回显票值、前缀、后缀或哈希。
- 落盘是原子写（临时文件 → `chmod 0600` → `rename`），任何时刻落盘的都是 `0600` 普通文件；若发现 `token.txt` 是软链，启动时读出内容落成本目录普通文件并删链（自愈）。
- 换票只动 `token.txt`；`dev_id` 是「一次取得长期不变」的账号标识，通常不用换。

### 3.3 `dev_id` 说明

- 是微信 unionId（现有值 28 字符，格式 `^[A-Za-z0-9_-]{1,128}$`），请求体里作 `c_mmbDevId`。
- 与票**分开存**、同等保密（也是密码框、也走 `0600` 原子写）；只在给 `mmb_token set` 传 `dev_id` 时才写，不传就不动。
- 两个都缺或缺其一时，工具返回 `config_missing`，`data.missing` 会列出缺哪个（`["token"]` / `["dev_id"]` / 两个）。

### 3.4 从哪张票来（唯一合法来源）

- 用**真实微信客户端**打开慢慢买小程序，抓它发出的 `3rd_session`（例如 PC 端微信的调试代理 / 抓包工具），**明文只贴进设置卡或 `mmb_token set`**，不要写进仓库、文档、聊天记录或任何脚本。
- 插件不提供扫码登录、不做 `code2session`：慢慢买没有开放平台，票只能由微信客户端签发。这一点是硬限制，不是没做（见 §6）。
- 票会过期，且过期是**确定性结论**（`code=7700` / 曲线端点 `msg="token失效"`）。看到 `dead` 就换票，**不要重试**——重试既没用也会白打上游。

---

## 4. 探针与状态卡

### 4.1 探针 = 一次最小搜索

```
POST {searchBaseUrl}/japi/sprice/queryMiniPrograms
公共参数 + page="1" + key="mmb_probe" + iszy="" + orderby="MR"
```

为什么不用杂项分发端点：Hermes 的探活日志记录同一张票 566 小时仍「OK」，而 6 小时后同票打业务端点已全部是死票形态——那是**假绿**。本插件只认业务端点。

调度：

- 宿主加载插件 **30 秒后第一枪**，之后按间隔跑；默认 `probeIntervalMin=360`（6 小时），`0` = 关。
- 改设置、`mmb_token set` 之后立即重排（`scheduler.refresh()`）。
- 未配置票 / `dev_id` 时跳过（写一行日志），到点再评估；上一枪没回来不叠加下一枪。
- 每次探测无论哪种结论都落 `state.json` 与 `engine.log`（`dead` 带 `★`），**失败不静默**。

### 4.2 探针判读（四态，v1.3 收紧）

| 探针看到 | 结论 | 含义 / 下一步 |
|---|---|---|
| JSON 合法、不是死票，**且是预期成功形态**（正文是对象、`searchData` 是数组；0 行也算） | `alive` | 票有效 |
| 命中死票形态（`code=7700`，或曲线端点 `msg="token失效"` / `"请先登录"`） | `dead` | 确定性失效，**别重试，换票**；带 `code` / `restrict_action` / `where` / `form` |
| JSON 合法、不是死票，**但形态不符**（`null` / `[]` / `{}` / 缺 `searchData`） | `unknown` + `stage=unexpected_response` | **无法判定**。它会把之前的「有效」**撤回**，但不会覆盖已有的「失效」 |
| 网络错误 / 超时 / 非 2xx / 解析失败 | `error`（不确定） | 既不改「有效」也不改「失效」，只更新最近错误 |

业务调用（`mmb_search` / `mmb_trend` / `mmb_prom`）用同一把尺子，所以票在两次探针之间死掉，下一次业务调用就能反映出来。**业务 empty 不作会话证据**：0 行搜索结果、到手价的 `code=1000` + 空 `obj` 说明「没这个商品 / 没优惠」，与票的死活无关，既不记活也不撤回。逐格规则见契约 §9.4（R-9.7 / R-9.8）。

### 4.3 状态卡与状态条

设置卡顶部是常驻**状态条**（在任何输入字段之前，失效不静默）：

| 条件 | 文案 | 配色 |
|---|---|---|
| `session.result === 'dead'` | 「会话票已失效，请填新票」（附 `code` / `restrictAction`） | 错误色 |
| 票或 `dev_id` 未配置 | 「未配置会话票 token / 未配置 dev_id，请填写」 | 警告色 |
| `unknown` 且 `last_error.stage=unexpected_response` | **「无法判定：上游响应形态异常」**（不得转绿） | 中性色 |
| `unknown` 且有其它错误（如 `network_error`） | 「无法判定」+ 该 stage 的一句话（不得显示「尚未探测」） | 中性色 |
| `unknown` 且从未探测、没有错误 | 「尚未探测会话票」，提示点「立即探测」 | 中性色 |
| `alive` | 「会话票有效 · 上次业务成功 …」 | 成功色 |

卡片下方的**状态区**（人话，不是 JSON）：票龄（按写入时间估算）/ 上次业务成功 / 最近错误（`stage` 原样显示）/ 探针结果（时间、结论、`code`、`restrictAction`、耗时、下次探测）/ 会话状态 / 凭证元数据（长度、`mode`、是否软链，权限不是 `0600` 或为软链时告警）/ 导入结果 / 代理生效值。

三个手动探测入口（同一份实现）：状态区上方「**立即探测**」按钮、`mmb_status(refresh=true)`、`mmb_token(action="check")`。`mmb_status` 不联网时**票死也返回 ok**，死体现在 `data.session.result="dead"` 与 `data.session.restrict_action`。

---

## 5. 用法

### 5.1 五个工具

所有工具返回**同一个信封**：`{ ok, status: 'ok'|'empty'|'error', stage, count, elapsed_ms, text, data }`。`text` 是给模型读的一句话，`data` 是结构化结果；成败看 `status` / `stage`，不看其它。

| 工具 | 入参 | 请求 | 典型用途 |
|---|---|---|---|
| `mmb_search` | `keyword`（必填）、`page`（默认 1）、`orderby`（只支持 `"MR"`）、`include_raw`（默认 false） | 1 次，30 s | 先搜到商品行。`price` 口径是**挂牌价**（`list`）。`include_raw=true` 时每行额外带服务端原始行 |
| `mmb_trend` | `url`（必填，商品链接明文直传）、`tail`（默认 30，`0` = 全量点） | 1 次，30 s | 查历史曲线。摘要（当前 / 最低 / 最高 / 服务端史低）始终用**全部点**算，不受 `tail` 影响 |
| `mmb_prom` | `keyword`（必填）、`rank`（默认 1）、`page`（默认 1） | 2 次，60 s | 到手价。两步固定：先搜一次，取第 `rank` 行，再问到价（不透传调用方自己造的行） |
| `mmb_token` | `action`：`set` / `check` / `status`；`token`、`dev_id`（仅 `set`） | `set` / `check` 1 次，`status` 0 次 | 写票 / 立即探测 / 只看元数据（不联网） |
| `mmb_status` | `refresh`（默认 false） | 0 次，`refresh=true` 时 1 次 | 总览：会话结论、票与 `dev_id` 元数据、探针计划、上次业务成功、最近错误、导入记录、超时与代理 |

判读要点：

- `stage=token_dead` → 票死了，**别重试**，换票；`stage=config_missing` → 还没填票。
- `status=empty` 不是错误：搜索 0 行换个关键词（分词宽松，搜「2TB」会混进 1TB）；到手价 0 行说明第 `rank` 行不存在或该商品未收录。
- `stage=not_found`（曲线端点 `code=1` + 空 `single`）→ 该链接没被慢慢买收录（新品 / 下架 / 非标准链接），换链接重试没用。
- `stage=unexpected_response` → 上游回的东西不像这个端点，**无法判定票的死活**，稍后重试或看状态卡。
- 上游原始 `msg` 进文本前会把当前票与 `dev_id` 打码，不会漏票据。

调用示例（会话里说人话即可，下面是工具层的样子）：

```
mmb_search(keyword="固态硬盘 2TB", page=1)
mmb_trend(url="https://item.jd.com/100012043978.html", tail=60)
mmb_prom(keyword="AirPods Pro", rank=1)
mmb_status(refresh=true)                     # 顺带探一枪
mmb_token(action="set", token="<新票>")      # 只写不打印，写完立刻探
```

### 5.2 前端：只有一张设置卡

- 注册位置：`plugins.bundle.config` 槽位（与 zhihu / xhs 的设置卡同一处），标题「慢慢买」。**没有侧栏入口、没有第二个 slot、没有页面**。
- 卡片上的**文本输入恰好 4 个**：`token`（密码框）、`dev_id`（密码框）、`proxy`（单行文本，留空 = 直连）、探针间隔（分钟，`0` = 关闭，否则 10–10080，默认 360）。两个按钮：**保存** / **立即探测**。
- 卡片**没有任何查询入口**（没有关键词框、结果列表、曲线、到手价），查询一律回会话里调工具。
- 颜色与圆角全部走宿主主题 token（`--dsw-alias-*`），不写死色值，亮 / 暗主题都可用；三态齐全（读状态中 / 读失败可重试 / 有数据）。

服务端只注册 **3 条同源路由**（`/api/dsh-plugin-manmanbuy/*`）：

| 方法与路径 | 用途 |
|---|---|
| `GET /status` | 读状态，**不联网** |
| `POST /settings` | 写 `token` / `dev_id` / `proxy` / 探针间隔（先整体校验再一次性落盘，零半写）；本次带票时附立即探测结果 |
| `POST /probe` | 立即探测。死票也是 **HTTP 200**，失效体现在信封 `stage=token_dead` |

没有 search / trend / prom 的页面代理路由——从路线上杜绝「前端绕过工具直接查」。

---

## 6. 已知限制

1. **票不能自造，只能从真实微信客户端抓。** 没有开放平台、没有扫码登录、不做 `code2session`。这是上游限制，不是待办。抓包得到的票只贴进设置卡 / `mmb_token set`，不进仓库与文档。
2. **票会过期，且过期是确定性的。** 看到 `dead`（搜索 `code=7700`、曲线 `code=0` + `msg="token失效"`）就换票，重试无效。空票的诊断形态是 `msg="请先登录"`（`not_logged_in`），与「票失效」分开显示。
3. **频率是人工量级。** 探针最小间隔 10 分钟、默认 6 小时；一次只打一个最小搜索；没有批量探测、没有并发翻页、没有自动重试。上游没有公开配额，别拿它当爬虫用——高频请求的后果（风控 / 封票）由调用方承担。
4. **脏点与口径混串不做自动判断。** 曲线里同一个序列混着挂牌价 / 补贴价 / 到手价，还存在孤立单点（大促占位价、瞬时错抓）。插件**不清洗、不过滤、不合并口径**，只给每个数字打 `caliber` 标注；「这个点是不是脏的、现在划不划算」由调用方判断（规则见 §7）。
5. **`trend` 的两格是保守行为，按现状收口（用户 2026-11-30 裁决）。** 这不是缺陷遗漏，登记在契约 §19（K-19b / K-19c）：
   - 曲线端点**正文不是对象**（`null` / `[]` / 字符串）→ 按业务错误 `api_error` 处理，**不撤回**已有的会话结论；
   - 曲线端点 **`code=1` 但 `single` 为空** → `not_found`（该链接没收录），**不记为活票证据**（不记 `alive`）。
   - 代价（如实说）：票活过一次之后，若曲线端点回非对象，状态条仍是绿色，直到下一次探针或一次 `mmb_search` / `mmb_prom` 调用来撤回它。另外 search / prom2 遇到「形态不符」**会**撤回先前的 `alive`、trend 不会，这是与另两行的**有意差异**，理由与残余暴露都在契约 §19。
6. **预期成功形态未实测（Q-12）。** 票死期间无法复现三条链路的成功响应，判活形态取自 Hermes 源码并逐处标注。收紧后的代价：活票若搜索成功响应里 `searchData` 不是数组，会显示**「无法判定」**而不是「有效」。方向是偏安全，不会假绿。
7. **设置卡在宿主里的实际渲染位置只能人工确认**（M1）：离线已断言只注册 1 个 `plugins.bundle.config` 槽位、无第二个 slot、恰好 3 条路由，但「卡片出现在哪一格」只能重启后看一眼。见 [`docs/install-notes.md`](docs/install-notes.md) §5。
8. **不做的事**：淘口令 / 短链识别（不调 `isHistoryLink`）、自动转链、降价提醒与监控推送、批量比价、导出表格、下单 / 价保。需要这些请在上层自己做。
9. **只在 web profile 的 DSH 上验证过**（`dsh >=0.2.2-0 <0.3.0`、node ≥22.19）；desktop profile 未装、未验。

---

## 7. 价格口径

**一句话：插件只负责标注口径与透传原值，不负责替你判断。**

### 7.1 四种 `caliber`

| `caliber` | 含义 | 固定映射 |
|---|---|---|
| `list` | 挂牌价 / 页面价 | 搜索行的 `price` |
| `final` | 到手价 | `zkTitleDesc.price`（到手价接口）；曲线点 `label` 含「到手」 |
| `subsidy` | 百亿补贴等补贴价 | 曲线点 `label` 含「补贴」 |
| `unknown` | 说不清 | `thirdPartyCurrentPrice`、服务端 `lowerPriceyh`、`label` 一条都不命中 |

**没有 `caliber` 的裸价格数字不允许出现在输出里**（契约 L-1）。曲线点的 `caliber` 只由 `label` 的**显式文字**决定：含「补贴」→ `subsidy`、含「到手」→ `final`、含「挂牌」→ `list`、都没有 → `unknown`。一条都不命中的点占多数是正常的，不要为了好看放宽规则。

### 7.2 三条硬规则

- **不合并口径**：不把挂牌价与到手价平均、不跨口径算「综合最低」、不把补贴价当史低单独下结论。到手价工具里挂牌价与到手价是**并排两列**，不是「原价 → 现价」。
- **不做脏点判断**：不过滤尖峰、不要求「出现 ≥2 次才有效」、不剔除任何点。`lowest` / `highest` 就是序列里的真实极值，哪怕它是脏点。
- **原文透传**：`label`、`priceTrendTag`、`currentPriceyhStatus`、`qushi` 一律不翻译、不归一。

### 7.3 为什么不能合并（背景）

同一序列里交替入库的可能是 00:00 日快照（挂牌）、百亿补贴价、到手价，表现为 ±800~1400 的锯齿跳变；另有孤立的单点脏数据（大促占位价 / 瞬时错抓，前后跳变 ±4000 以上、备注为空、只出现一次）。趋势接口与到手价接口对同一商品还可以差 50~150 元。所以：

- 摘要里的 `lowest`（序列极值）与 `server_lowest`（服务端 `lowerPriceyh`，口径 `unknown`）是**两个独立数字**，插件不互相校正、不取较保守者——两者不一致本身就是信息。
- 每个趋势类结果的 `text` 末尾固定附一句：`口径说明：序列混有挂牌价/补贴价/到手价，未做清洗；最高最低值为原始极值，请结合各点标注判断。`

Hermes 的「目标价出现 ≥2 次且带促销备注才算有效」来自一次 iPhone 序列的人工归纳，样本量 1；写死进插件等于替所有商品做了个没验证的假设，所以仍然只做标注（契约 §11）。

---

## 8. 参考：文档、自检、目录

### 8.1 文档索引

| 文件 | 内容 |
|---|---|
| [`docs/contract.md`](docs/contract.md) | 契约 v1.5：端点 / 错误映射 / token 策略 / 探针口径 / 工具面 / 设置卡 / 脚本断言 / 装机回滚 / 安全红线 / 验收对照 / 已知取舍（§19） |
| [`docs/install-notes.md`](docs/install-notes.md) | 操作卡：安装 / 填票 / 探针 / 回滚 / 人工确认项 M1–M5 / 常见问题 |
| [`docs/verification.md`](docs/verification.md) | 打包装机与烟测证据：命令、退出码、关键输出、安全复核 |
| [`docs/acceptance.md`](docs/acceptance.md) | 逐任务验收汇总与最终基线（最后全绿的那一组数字） |

### 8.2 自检命令（在仓库根目录）

```bash
npm run build          # 编译服务端 + 客户端并包装 lib/client.js
npm run smoke          # 离线全绿：smoke:core（服务端 294 条）+ smoke:client（客户端 35 条），零外网、不读真实票
npm run smoke:live     # 在线：票死 → 三形态 SKIPPED + mmb_status 如实报 dead；票活 → 三链路结构断言
npm run verify:install # 48 条装机/契约断言（路由功能级断言也在这里）
node scripts/install-profile.mjs --dry-run   # 装机计划（零写入）
```

`smoke:live` 的凭证纪律（契约 §16 X-12）：只读真实数据目录、把票复制进 `mkdtemp`（0600）再跑、退出即删临时目录、不打印票值、不装定时器、不写仓库；真实数据目录与旧凭证文件的 `size/mtime/mode/ino` 前后不变。

### 8.3 配置面（9 个字段，零密钥）

`cordis.patch.yml`：`searchBaseUrl`、`historyBaseUrl`、`miscBaseUrl`、`timeoutMs`（20000）、`dataDir`（空 = `$DSH_HOME/data/dsh-plugin-manmanbuy`）、`proxy`（空 = 直连）、`probeIntervalMin`（360，0 = 关）、`importFromHermes`（true）、`importSourcePath`（空 = 内置默认，仅离线烟测用）。
`proxy` 与 `probeIntervalMin` 可被设置卡覆盖（存在 `settings.json` 里的优先）；`timeoutMs` 非法值一律回落 20000。

### 8.4 兼容与许可

- DSH `>=0.2.2-0 <0.3.0`，Node `>=22.19.0`；运行时**零第三方依赖**（只用 `node:http` / `node:https` / `node:fs` / `node:path` / `node:os` 等内置模块）。
- 许可：MIT。只做只读查询，不代理、不转售数据；请遵守慢慢买与微信的使用条款。
