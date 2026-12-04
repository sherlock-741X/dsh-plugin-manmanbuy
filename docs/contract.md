# dsh-plugin-manmanbuy 契约（v1.7，2026-11-30）

> 作者：architect（契约与事实核验）。本文件是 t4（服务端）、t5（设置卡）、t6（装机烟测）、t8（复核）、t9（收尾）的唯一事实基准。
> 实现与本文冲突时：**实现改到符合本文**；本文有硬伤由 captain 裁决后在 §18 登记，工程师不擅改。
> 纪律：本文不复制任何密钥；不对 Hermes 做任何写操作。

> **变更记录**
>
> | 版本 | 日期 | 说明 |
> |---|---|---|
> | v1.7 | 2026-11-30 | **回填 §14.1 的 N→Q 断言编号对照 + 补 U22**，依据 t21 报告与脚本停顿点 t20（此后脚本未改）：逐条核对 `smoke-core.mjs` 的 Q 组，建立 N1–N8 与 Q1、Q5–Q15 的对照；写明对不上的地方（N1 的第五种形态与 N5 的 `null` 形态契约有、脚本无；Q10、Q13、Q15 的额外断言脚本有、契约无；Q7、Q9 不属于 N 组；Q2–Q4 不存在）；§14.2 补 U22；去掉「待回填」。只动 §14.1、§14.2 与变更记录，基线数字未改 |
> | v1.6 | 2026-11-30 | **修 R-9.7 prom2 行的过时类比 + 刷新 §14 基线快照**，依据 t9 交付时的请知悉 ①与 engineer 在 t20 报的契约残留：prom2 行去掉「与 trend 的 not_found 同理」，改为指向 §19 K-19b 的有意取舍表述，与 `src/tools.ts` 的注释一致；§14 的 216 / 31 / 48 快照刷新为实测的 294 / 35 / 48、`smoke:live` 11 PASS 4 SKIP（22:46），旧数标注为已过时、勿作基线。改写范围：§9.4、§14。数据面 §2～§5 未动 |
> | v1.5 | 2026-11-30 | **trend 两格按现状收口 + N7 措辞 + 已知取舍登记**，依据 t17 复核的 R3-1、用户 2026-11-30「按现状收口」裁决与 captain 执行：R-9.7 的 trend 行改为与实现一致的保守行为（`code=1` + 空 `single` → `not_found`，不记 alive；正文不是对象 → `api_error`，不撤回既有结论），不再为这一行开修复轮次；新增 §19「已知取舍」（K-19a～K-19c，供 README「已知限制」直接引用）；R-9.6、R-9.8、X-13、§17 同步登记例外；N7 改为只测「先前 alive」并注明原因。改写范围：§9.1、§9.4、§14.1、§16、§17、新增 §19。数据面 §2～§5 未动 |
> | v1.4 | 2026-11-30 | **prom2 的业务 empty 与形态不符划清界限 + 撤回口径写死 + 状态条文案**，依据 t14 复核的 R2-1 / R2-3 与 captain 裁决：R-9.7 的三端点表改为「记 alive / 业务 empty / 形态不符」三列，prom2 的 `{}` 与 `code=null+obj={}` 从形态不符移到业务 empty；新增 R-9.8（会话结论只有四种处置，业务 empty 不作证据、不影响会话结论）；`unknown` + `unexpected_response` 必须撤回先前的 `alive`（N5、N6）；§12.6 状态条文案与 U21 断言范围收紧；N 组补到 N8。改写范围：§9.1、§9.4、§10.4、§12.6、§14.1、§14.2、§16、§17。数据面 §2～§5 未动 |
> | v1.3 | 2026-11-30 | **§16 新增 X-12 + 探针判活收紧 + 删除 `smoke:live` 的旧凭证回落**，依据 t8 复核的 R-1 / R-2 / R-4 与本轮裁决：X-12 把 `smoke:live` 的六条凭证纪律定为红线（任一被打破即 blocker）；`smoke:live` 无票一律 SKIP，不再读旧凭证文件，G-14.0b/c 的例外相应收窄；R-9.4 探针判活改为需要正向证据，形态不符记 `unknown` + `unexpected_response`（新增 R-9.6、R-9.7 与 N1–N4）；L1c-3 由「已知缺口」改判为假绿、待修；Q-12 登记「预期成功形态未实测」。改写范围：§9.1、§9.4、§10.5、§12.3 ③、§12.6、§14.0、§14.1、§14.2、§14.3、§14.5、§16、§17、§18。数据面 §2～§5 未动 |
> | v1.2 | 2026-11-30 | **§14 回填到与仓库一致**，依据 t6 实测与 t11 路由收窄：脚本清单六条→八条（新增聚合别名 `npm run smoke` 与 `build:server`，`build` 改为仓库实际的 `node scripts/build.mjs`）；路由功能级断言的归属写进 §14.5（`verify:install` V4e–V4v 与 `smoke:core` J6–J10，`smoke:live` 只做注册面静态检查）；form=C 的观测口径写进 §14.3；`smoke:core` 补 J 组与 G14；泄漏阈值 32 位→24 位；G-14.0b/c 为 `smoke:live` 开了一条带约束的例外。数据面 §2～§5 与 §12 未动 |
> | v1.1 | 2026-11-30 | **UI 收窄为单一设置卡**，依据用户 2026-11-30 要求：取消左侧栏页面与前端查询面板，只保留一个注册在 `plugins.bundle.config` 槽位的设置卡。改写范围：§1、§12（整体重写）、§13、§14.2、§14.4 的 V3/V4、§15.4 的 M1/M4、§16、§17，以及 §8～§10 里提到界面的措辞。**数据面 §2、§3、§4、§5 逐字节未动**；其中残留的「页签」「页签设置」一律指本版的设置卡；§7、§8 里的「状态卡」指设置卡内的状态区（§12.5） |
> | v1 | 2026-11-30 | 初版（左侧栏页签 + 查价面板 + 设置视图），界面部分已被 v1.1 取代 |

---

## 0. 证据口径

| 项 | 内容 |
|---|---|
| 核验时间 | 2026-11-30 19:50–19:55 +08:00 |
| 宿主 | DSH 0.2.2-rc.5，Node v22.23.1，pnpm 12.23.0 |
| 一手源码 | Hermes `manmanbuy-price` skill：`scripts/mmb_client.py`（400 行，逐行读）、`scripts/test_mmb.py`、`references/api_notes.md`、`SKILL.md`、`tools/push_session.py` |
| 工程参照 | `/root/github/repos/dsh-plugin-tennis`：`package.json`、`cordis.patch.yml`、`src/{index,store,tools,http,config,routes,timers}.ts`、`scripts/{smoke,client-ssr,routes-shape}.mjs`、`wrap-client.cjs`、两个 tsconfig；`/root/github/repos/dsh-plugin-steam-price`：`src/http.ts`（零依赖代理隧道先例）、`docs/steam-price-contract.md` §9.3–9.5（装机先例） |
| 实测 | 对四个真实端点发了 9 个只读 POST，另有 2 次对主机根路径的连通性 GET（票值全程只在内存，输出打码，未写任何文件）；结果见 §2 |
| 未能实测 | **票已死**，搜索/趋势/到手价的成功响应形态无法当场复现。这三条成功形态取自 Hermes 源码与其 2026-11-06/07 的实测记录，本文逐处标注「〔H：源码〕」；票活后由 `smoke:live` 复核（§18 Q-3） |

标注约定：

- 〔V：实测〕= 本次亲自打到真实端点看到的事实。
- 〔H：源码〕= Hermes 客户端源码/笔记里的结论，本次无法复现。
- 〔T：tennis〕= tennis 插件在产代码的工程约定。

---

## 1. 定位与边界

把慢慢买「历史价格查询」小程序的三条数据链路（搜索 / 历史曲线 / 到手价）做成 DSH **只读**插件。

做：5 个工具、1 个设置卡（注册在 `plugins.bundle.config` 槽位）、会话票自持、真实业务端点探针。

不做：

- 不盯价、不告警、不下单、不改任何远端数据。
- 不自造票：`3rd_session` 只能由真实微信客户端签发，插件只负责存。
- 不做脏点判断、不做口径合并（§11）。
- 不做并发批量抓取、不做自动重试：单次工具调用 = 固定请求数（§10.3）。
- 不做左侧栏页面，不做前端搜索 / 曲线 / 到手价面板。查询只经 `mmb_search` / `mmb_trend` / `mmb_prom` 三个工具（§12）。
- 不改 Hermes 任何文件；只在 §8 规定的那一次导入中**只读**旧凭证文件。

---

## 2. 事实核验记录

### 2.1 实测响应原文（票值已不在响应体内，原文无密钥）

| # | 请求 | 状态 | Content-Type | 响应 | 结论 |
|---|---|---|---|---|---|
| P1 | `queryMiniPrograms`（search），现有票 | 200 | application/json | 见下方 A | 死票形态 A |
| P2 | `prom2MiniPrograms`，现有票 | 200 | application/json | 同 A | 死票形态 A |
| P3 | `trendApp.ashx`，现有票 | 200 | text/html | `{"code":0,"msg":"token失效","data":null}` | **死票形态 B** |
| P4 | `trendApp.ashx`，伪造票 | 200 | text/html | 同 B | 伪造票同形态 |
| P5 | `trendApp.ashx`，空票 | 200 | text/html | `{"code":0,"msg":"请先登录","data":null}` | **死票形态 C** |
| P6 | search，伪造票 / 空票 / 票配伪造 dev_id | 200 | application/json | 同 A | search 族一律 A |
| P7 | `index_json.ashx isHistoryLink`，现有（已死）票，`jsoncallback=?` | 200 | text/html | `{"status":"true","isHistoryLink":"false"}` | **假绿** |
| P8 | 同上，`jsoncallback=cb1` | 200 | text/html | 同 P7 | 假绿，且**无 JSONP 包装** |

形态 A 原文（P1/P2/P6，456 字节）：

```json
{"code":7700,"message":"请稍后再试!","requestId":null,"success":false,"resultObj":null,"data":{"restrict":true,"restrictAction":"requestLogin","restrictType":null,"restrictReason":null,"setTime":0,"sliderAuthUrl":null,"controls":null,"restrictDesc":null,"buttonDesc":null},"result":{"restrict":true,"restrictAction":"requestLogin","restrictType":null,"restrictReason":null,"setTime":0,"sliderAuthUrl":null,"controls":null,"restrictDesc":null,"buttonDesc":null}}
```

### 2.2 假绿证据

Hermes 的会话监控每 6 小时用 `isHistoryLink` 探活，日志 `/root/.hermes/state/manmanbuy_ttl.log` 末行：

```
2026-11-30 13:50:42,566.1h,OK
```

同一张票在 6 小时后（19:50）打业务端点全部返回形态 A/B。**`isHistoryLink` 不校验会话票，作为探针已连续假绿到 566 小时。** 它的返回值只能回答「这段文本像不像商品链接」，不能回答「票活没活」。

### 2.3 其它实测

- 直连 `apapia.manmanbuy.com` 返回 200（Node 内置 `fetch`，8 秒预算内）。〔V〕
- 旧凭证文件：普通文件，权限 `0600`，87 字节，mtime 2026-11-07 12:07，键为 `session` 与 `dev_id`（只核对了键名与长度：32 / 28，未读取、未输出值）。〔V〕
- `~/.mmb_session.json` 不存在。〔V〕
- 现有票签发于 2026-11-06 23:45（Hermes 笔记）。〔H：源码〕

### 2.4 对任务书的事实修正（须 captain 知悉）

| 编号 | 任务书/旧文档的说法 | 核验结果 | 本契约采用 |
|---|---|---|---|
| **F-1** | 「11 个公共参数」（SKILL.md 与 t1/t4 任务书） | `mmb_client.py` 第 191–197 行 `_common()` 实际返回 **10 个键**：`t, v, jsoncallback, sign, lsjyhm, c_from, 3rd_session, c_app, c_mmbDevId, c_mjtNameConfig`。本次用解释器数过 | **10 个**，逐个列在 §6.1，不多不少 |
| **F-2** | 「restrict 在顶层与 `data/result` 内均有」 | 实测响应里 **顶层没有 `restrict`**；`restrict` 只出现在 `data` 与 `result` 两处，且两处内容相同。顶层形态只存在于 Hermes 笔记的记录里（本次未复现） | 四个位置全部识别（§7.3），不依赖任何单一形态 |
| **F-3** | 任务书只提了 `code=7700` | 趋势端点（另一台网关）死票时**不返回 7700**，而是 `code=0` + `msg="token失效"`（或 `"请先登录"`）。只认 7700 会把趋势端点的死票误报成普通业务错误 | 增加形态 B/C 识别（§7.3） |
| **F-4** | 「`index_json.ashx` 带 `jsoncallback` 时回 JSONP `(…)`」 | 本次两种 `jsoncallback` 取值都返回**未包装**的纯 JSON | 剥壳做成两种都兼容（§7.2），并当成已知会漂移的行为 |
| **F-5** | t6：「在 profile 里 `npm install`」 | web profile 由 **pnpm** 管理：有 `pnpm-lock.yaml`、`pnpm-workspace.yaml`（`nodeLinker: hoisted`）、`node_modules/.modules.yaml`，**没有 `package-lock.json`**；`dsh plugin` 命令本身就把参数透传给 pnpm。在 pnpm 布局的目录里跑 `npm install` 会另生成 lock 并重排 node_modules | 装机用 pnpm（§15），备份 `package.json` **与** `pnpm-lock.yaml` |
| **F-6** | t6 只写了「写入 link: 依赖」 | 插件被加载需要 **两个**条件同时成立：`dependencies` 有该包，**且** `dsh.profile.bundles` 列表里有该包名。tennis/steam-price 均如此（profile `cordis.yml` 注释：tree = bundles → cordis.patch.yml → overlays） | 装机脚本两处都写（§15.2） |
| **F-7** | t4：配置项 `baseUrl`（单数） | 四个端点分布在 **三台主机**上，单一 `baseUrl` 拼不出来 | 拆成三个 URL 字段（§4） |
| **F-8** | 「不写 Hermes 任何路径」 | 与「必须能一次性导入」并存 | 解释为：**不对 Hermes 路径做任何写操作**；运行期对该路径的读取只允许出现在一个导入函数里（§8.6） |

---

## 3. 包与工程约定

照 tennis 的现成形态，不另起炉灶。

| 项 | 约定 | 来源 |
|---|---|---|
| 包名 / 版本 | `dsh-plugin-manmanbuy` / `0.1.0` | — |
| `type` / `main` / `types` | `module` / `lib/index.js` / `lib/index.d.ts` | 〔T：tennis〕 |
| `exports` | `.`（types+default）、`./package.json`、`./client` → `./lib/client.js` | 〔T：tennis〕 |
| `engines` | `dsh: ">=0.2.2-0 <0.3.0"`，`node: ">=22.19.0"` | 〔T：tennis〕 |
| `dsh.capabilities` | `tools:register`、`network:egress`、`fs:read`、`fs:write` | 写数据目录与 token，故需要 `fs:write` |
| `dsh.bundle.patch` | `./cordis.patch.yml` | 〔T：tennis〕 |
| `dsh.client` | `{ platform: "web", inject: ["slots"] }` | 〔T：tennis〕 |
| `files` | `["lib", "cordis.patch.yml"]` | 〔T：tennis〕 |
| `build` | `tsc -p tsconfig.json && tsc -p tsconfig.client.json && node wrap-client.cjs` | 〔T：tennis〕 |
| 两个 tsconfig | 服务端 `NodeNext`+`declaration`；客户端 `CommonJS`+`jsx: react-jsx`+`types: []` | 〔T：tennis〕 |
| `wrap-client.cjs` | 把 `lib/client.js` 包成 `window.__ModuleLoader__.load({id, factory})`，幂等 | 〔T：tennis〕 |
| 运行时依赖 | **零第三方**，只用 Node 内置模块（`node:https`/`node:http`/`node:net`/`node:tls`/`node:fs`/`node:path`/`node:os`） | t4 |
| devDependencies | `@deepseek-ai/cordis`、`@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`typescript`、`react`、`react-dom`、`@types/react`、`@types/node` | 〔T：tennis〕 |
| `.gitignore` | `node_modules/`、`lib/`、`*.tgz`、`preview/` | 〔T：tennis〕 |

服务端入口固定三件套（照 tennis `index.ts`）：`export const name = 'dsh-plugin-manmanbuy'`、`export const inject = ['tools']`、`export { Config }`，并导出 `__test`（离线烟测的注入口，§14.1）。

源码文件分工：

```
src/index.ts       apply：导入 → 加固 → 注册工具/路由 → 装探针定时器
src/config.ts      配置面（全部 volatile）+ liveConfig
src/http.ts        唯一出网点：POST 表单、超时、可选代理
src/params.ts      10 个公共参数
src/parse.ts       JSONP 剥壳、JSON 解析、序列解析、/Date()/ 解析
src/session.ts     会话失效识别（四位置 + 形态 B/C）
src/endpoints.ts   search / trend / prom2 / misc 四个端点函数
src/store.ts       数据目录、原子写、token/dev_id 读写、state.json
src/legacy-import.ts  一次性只读导入（全仓唯一允许出现旧路径的源码文件）
src/probe.ts       探针定时器（宿主 effect 内，卸载即清）
src/tools.ts       5 个工具
src/routes.ts      /api/dsh-plugin-manmanbuy/* 同源路由
src/shared.ts      错误类、结果信封、小件
src/client.tsx     页签（React 函数组件 + 宿主 slots）
```

---

## 4. 配置面（`cordis.patch.yml`，零密钥字段）

```yaml
- insert:
    - id: dsh-plugin-manmanbuy
      name: dsh-plugin-manmanbuy
      config:
        searchBaseUrl: https://apapia-search-weblogic.manmanbuy.com
        historyBaseUrl: https://apapia-history.manmanbuy.com
        miscBaseUrl: https://apapia.manmanbuy.com
        timeoutMs: 20000
        dataDir: ''
        proxy: ''
        probeIntervalMin: 360
        importFromHermes: true
        importSourcePath: ''
```

| 字段 | 类型 / 默认 | 语义 |
|---|---|---|
| `searchBaseUrl` | string，见上 | 搜索与到手价两台端点共用这台主机 |
| `historyBaseUrl` | string | 历史曲线端点主机 |
| `miscBaseUrl` | string | 杂项分发端点主机 |
| `timeoutMs` | number，`20000` | **单个 HTTP 请求**的预算。非法值（非有限数、≤0）一律回落 20000，不得把 0 或负数传给定时器 |
| `dataDir` | string，`''` | 空 = `$DSH_HOME/data/dsh-plugin-manmanbuy`；`$DSH_HOME` 未设时 = `~/.dsh` |
| `proxy` | string，`''` | HTTP(S) 代理地址；空 = 直连。可被页签设置覆盖（§12.4） |
| `probeIntervalMin` | number，`360` | 探针间隔分钟；`0` = 关闭。可被页签设置覆盖 |
| `importFromHermes` | boolean，`true` | 是否允许首次启动时做一次性导入（§8）。`false` = 这台机器永不读旧路径 |
| `importSourcePath` | string，`''` | 旧凭证文件的完整路径；空 = 内置默认值。**这个覆盖口只给离线烟测喂夹具用**，生产不配 |

硬规则：

- **C-4.1** 配置面任何字段都不得存放 session、dev_id、它们的片段或哈希。
- **C-4.2** 全部字段 `volatile()`，取值经 `liveConfig()` 现取（每次工具调用都重新读，不做启动期快照）。
- **C-4.3** `timeoutMs` 取值函数是唯一入口：返回 `(n)`，`n` 为有限正数则取 `n`，否则 `20000`。

---

## 5. 出网层（`src/http.ts`）

全仓 `fetch(` 与 `httpsRequest(` 只允许出现在 `src/http.ts`。

**请求形态**〔H：源码〕

- 方法 `POST`，`Content-Type: application/x-www-form-urlencoded`。
- 请求头：`User-Agent` = Hermes `DEFAULT_UA` 原文（微信小程序 PC 端 UA）；`Referer` = `https://servicewechat.com/wxd2eb94e7f5be3c4e/64/page-frame.html`。两个值是 2026-11-06/07 实测可用的一组，照搬进 `src/endpoints.ts` 的常量；服务端是否强校验未知（§18 Q-4），不要自作主张改。
- 表单编码：键值对一次编码，语义 = WHATWG `application/x-www-form-urlencoded`（即 `URLSearchParams().toString()`：空格转 `+`，非安全字符转百分号）。参数名 `3rd_session` 以数字开头，是合法键名。与 Hermes 的 Python `urlencode` 只在 `*` 与 `~` 两个字符上有差别（见 §18 Q-9）。
- 不跟随重定向、不带 cookie、不做 TLS 关闭（证书走系统校验）。

**代理**

Node 内置 `fetch` 不能按请求指定代理；`NODE_USE_ENV_PROXY` 只能在进程启动前设置，插件内不可用（本次实测：设了才生效，且带 experimental 警告）。〔V〕

照 steam-price `src/http.ts` 的在产做法**复制一份**到本插件（不要跨插件 import）：`node:net` CONNECT → `node:tls` 握手 → 一次性 `Agent` 交给 `node:https` 的 `request`。本插件要发 POST 体，需在 steam-price 的 GET 版本上补 `req.write(body)`。

- **H-5.1** 代理地址只接受 `http://` 或 `https://`，其它一律在发请求前判 `bad_input`。
- **H-5.2** 代理配置了但连不上：**报错，不悄悄直连**。用户配代理是出口纪律，静默绕过等于替用户换了出口。
- **H-5.3** 每个请求一个总预算 `timeoutMs`，到点销毁套接字，不留悬挂连接。
- **H-5.4** 无重试。一次工具调用发多少个请求是常量（§10.3）。

**出口函数**

```ts
postForm(url: string, params: Record<string, string>, opts: { timeoutMs: number; proxy: string }): Promise<{ status: number; text: string }>
```

返回原始状态码与正文文本；**不在这里解析 JSON、不在这里判死票**。

**传输层可注入**

`registerManmanbuyTools(ctx, cfg, deps)` 与 `registerManmanbuyRoutes(ctx, cfg, deps)` 的 `deps` 里带 `post`（默认 = `postForm`）。离线烟测注入假实现，全程零网络。

**错误分类**（`shared.ts` 的 `MmbError`，带 `stage`）

| stage | 触发 |
|---|---|
| `network_error` | DNS 失败、拒绝连接、连接重置、TLS 失败、代理拒绝建隧道。`detail.proxy = true/false` 标明是否走了代理 |
| `timeout` | 超过 `timeoutMs` |
| `http_error` | 状态码不在 2xx |
| `parse_error` | 剥壳后不是合法 JSON（含返回 HTML 网页的情况） |
| `token_dead` | §7.3 的任一形态 |
| `api_error` | 业务码不是成功码，且不是死票 |
| `not_found` | 趋势端点返回空 `single` |
| `bad_input` | 入参非法 |
| `config_missing` | token 或 dev_id 没配 |
| `internal_error` | 兜底 |

---

## 6. 端点契约

### 6.1 公共参数（10 个，见 F-1）

每个端点的请求体都先铺这 10 个，再铺各自的专属参数。〔H：源码〕

| # | 键 | 值 |
|---|---|---|
| 1 | `t` | 当前毫秒时间戳，字符串 |
| 2 | `v` | `2` |
| 3 | `jsoncallback` | `?` |
| 4 | `sign` | 与 `t` 相同（服务端不校验签名） |
| 5 | `lsjyhm` | 空串 |
| 6 | `c_from` | `wx_trend` |
| 7 | `3rd_session` | 会话票，取自 `token.txt` |
| 8 | `c_app` | `lsj_mini` |
| 9 | `c_mmbDevId` | unionId，取自 `dev_id.txt` |
| 10 | `c_mjtNameConfig` | `{"津贴":"补贴","猫超补贴":"猫超津贴","慢津贴":"慢慢买补贴"}` |

约束：键名、取值不改；`t` 与 `sign` 必须相等（同一个值赋两次）。

### 6.2 E1 搜索

```
POST {searchBaseUrl}/japi/sprice/queryMiniPrograms
专属参数：page（"1" 起）、key（关键词）、iszy（空串）、orderby（默认 "MR"）
```

响应〔H：源码，本次未复现〕：`searchData` 为行数组，行内已知字段 `id / title / price / mallDisplayName / siteid / skuid / itemid / url / prourl / spbh / stteId / actprice / promInfo / priceTag / acttype …`。成功码未记录（Hermes 客户端不检查）。

判读规则：

- **E1-1** 非死票且 JSON 合法 → `searchData` 是数组则行数 = 其长度，否则 0 行。
- **E1-2** 0 行 → `status: 'empty'`。
- **E1-3** 服务端分词很宽松（搜「2TB」会混进 1TB/512G），**插件不代为过滤**，原样返回，由调用方按标题核对。

### 6.3 E2 历史曲线

```
POST {historyBaseUrl}/weixin/trendApp.ashx
专属参数：method=get_history_trend、p_url=<商品链接明文>、cFrom=weixin
```

响应〔H：源码〕：`code: 1`，`data.single` 含

| 字段 | 含义 |
|---|---|
| `title` / `zk_scname` / `url` / `spbh` | 标题 / 商城名 / 商品链接 / 商品编号 |
| `jiagequshiyh` | **字符串**，形如 `"[ts,price,label],[ts,price,label],…"`，可能带首尾逗号 |
| `lowerPriceyh` / `lowerDateyh` | 服务端给的历史最低价 / 日期（`/Date(1762971040000-0000)/` 形式） |
| `qushi` | 趋势文字（上涨/下跌/持平） |
| `currentPriceyhStatus` | 当前价状态文字 |

判读规则：

- **E2-1** `code !== 1` 且不属于死票形态 → `api_error`，带上 `code` 与 `msg`。
- **E2-2** `code === 1` 但 `data.single` 缺失或为空 → `not_found`：该链接未被收录（新品/下架/非标准链接）。这是确定性的「没有」，**不要换链接重试**。
- **E2-3** `p_url` 明文直传、表单编码一次；不做 `\uXXXX` 转义（Hermes 笔记：对普通 URL 是空操作）。

序列解析（`parse.ts`）：

- 去首尾空白与逗号 → 两端补 `[` `]` → `JSON.parse`。
- 每点取前 3 项：`ts`（毫秒）、`price`、`label`；长度不足 2 的元素丢弃。
- 整体解析失败 → 点列 = `[]`，并在 `data.warnings` 里放 `series_parse_error`，**不抛错**（服务端给了商品但没给可用序列，是「有商品无曲线」）。
- 日期解析：`/Date(<毫秒>[-+]0000)/` 取数字部分；解析不了原样返回。

### 6.4 E3 到手价

```
POST {searchBaseUrl}/japi/appsearching/prom2MiniPrograms
专属参数：
  sourceFrom=mp_search_list
  productInfos=<JSON 数组字符串，恰好 1 个元素，见映射表>
  priceHtml=""、discountHtml=""、searchKey=<关键词>、searchId=""
  isNeedUserName=0、hasPullPromotion=false、callScene=search_price_list
  allowanceFormulaTestGroup=b、govPriceTestGroup=false
```

`productInfos` 元素由一条搜索行映射而来〔H：源码〕。**两处改名、一处必带**：

| 搜索行字段 | `productInfos` 字段 | 备注 |
|---|---|---|
| `price` | `currentPrice` | **改名** |
| `promInfo` | `prominfo` | **改名**；非字符串时 `JSON.stringify`，空值给 `""` |
| `stteId` | `stteId` | **必带**，疑似防爬票据，只能来自搜索行 |
| `id / url / actprice / acturl / actinfo / derivePrice / discountCard / acttype / priceTag / actStartTime / actEndTime / actList / actutime / spbh / baicaiFinalPromotion / baicaiFinalPromotionPrice / sptag / goodsUpdateTime` | 同名 | 直抄 |
| `siteid` | `scid` | 转字符串，缺省 `"1"` |
| `skuid` 或 `itemid` | `skuid` | 转字符串 |
| `prourl` 或 `url` | `url` | `prourl` 优先 |
| `classid / shopId / goodsClassId / count` | 同名 | 转字符串，缺省 `""` / `""` / `""` / `"0"` |

上列 11 个专属参数与映射规则照 Hermes `prom_price()` / `_prom_item()` 原样移植；缺省值（如 `actStartTime` 缺省 `"1970-01-01 08:00:00"`）也照搬。

响应〔H：源码〕：成功码 `1000`，`obj` 内 `zkTitleDesc.price`（到手价）、`thirdPartyCurrentPrice`、`priceTrendTag` 等。

判读规则：

- **E3-1** `code` 存在且不是 `1000` → `api_error`（带上 `code` 与 `message`）。`code` 缺失或为 `null` 时容忍（Hermes 如此）。
- **E3-2** `obj` 缺失或为空对象 → `empty`。
- **E3-3** `productInfos` 只能由**真实的搜索行**构造：不允许工具调用方直接传一行进来，也不允许用缓存里的旧行（§10.2 的 `mmb_prom` 自己先搜一次）。

### 6.5 E4 杂项分发

```
POST {miscBaseUrl}/index_json.ashx
专属参数：methodName（isHistoryLink / getTrendTopNum / GetHtmlTemp）+ 各方法的参数
```

响应〔V：实测 P7/P8〕：`{"status":"true","isHistoryLink":"false"}`，`Content-Type: text/html`，本次未见 JSONP 包装。

定位：

- **E4-1** 只作为内部函数 `misc(methodName, extra)` 存在于 `endpoints.ts`，供 `__test` 与日后扩展使用。
- **E4-2** **不暴露成工具**，5 个工具里没有任何一个走这条路由。
- **E4-3** **禁止用作探针**（§9.1）。
- **E4-4** 剥壳对它同样生效，因为它历史上回过 `(…)` 包装（§7.2）。

---

## 7. 响应处理

### 7.1 不信 Content-Type

趋势端点与杂项端点的 `Content-Type` 是 `text/html`，正文却是 JSON。〔V：实测〕解析一律看正文，不看头。

### 7.2 JSONP 剥壳（`parse.ts`）

```
输入：原始正文 text
1. s = text.trim()
2. 若 s 以 "(" 开头且以 ")" 结尾 → s = s.slice(1, -1).trim()
3. JSON.parse(s)，失败 → 抛 parse_error，消息里带剥壳后正文的前 120 字
```

- **J-1** 包装与不包装都必须能解（F-4）。
- **J-2** 只剥**一层**。不做 `callback(...)` 具名包装的猜测性剥离——没有证据表明存在那种形态。
- **J-3** 解析结果不是对象（数组、字符串、数字）时原样返回，由端点函数各自判读。
- **J-4** `parse_error` 消息里的正文片段必须先过 §8.7 的打码。

### 7.3 会话失效识别（`session.ts`）

```ts
classifySession(body: unknown): { dead: boolean; code: number | null; restrictAction: string | null; where: string[]; form: 'A' | 'B' | 'C' | null }
```

任一条件成立即 `dead = true`：

| 形态 | 条件 | 实测依据 |
|---|---|---|
| A | `root.code === 7700`（数字或字符串 `"7700"`） | P1/P2/P6 |
| A | 下列**四个位置**里任一处 `restrict === true`：`root`、`root.data`、`root.result`、`root.resultObj` | P1（`data` 与 `result` 两处）；顶层形态来自 Hermes 笔记 |
| B | `root.code === 0` 且 `root.msg === "token失效"` | P3/P4 |
| C | `root.code === 0` 且 `root.msg === "请先登录"` | P5 |

- **S-7.1** 四个位置**逐个独立判断**，不短路、不要求同时出现。`where` 记录命中的位置名，供状态卡与烟测断言。
- **S-7.2** 形态 B/C 是**精确匹配** `msg` 全等，不做 `includes`。原因是「失效」二字也可能出现在与票无关的业务提示里，误判成死票会让用户白白换票。
- **S-7.3** `restrictAction` 依次从 `root`、`root.data`、`root.result`、`root.resultObj` 取第一个非空值；都没有则 `null`。
- **S-7.4** 死票判定**先于**一切业务码判断。形态 A 的 `code=7700` 必须在「`code !== 1000` → api_error」之前被拦住。
- **S-7.5** 命中后抛 `MmbError(stage='token_dead')`，`data` 固定为：

```json
{ "session": "dead", "code": 7700, "restrict_action": "requestLogin", "where": ["data", "result"], "form": "A", "endpoint": "search" }
```

（形态 B/C 时 `code=0`、`restrict_action=null`、`where=[]`。）

- **S-7.6** 死票是确定性的：工具描述里必须写明「勿重试，请换票」。

### 7.4 结果信封

工具与路由共用一个信封，形状同 tennis：

```ts
{ ok: boolean; status: 'ok' | 'empty' | 'error'; stage: string; count: number; elapsed_ms: number; text: string; data: JsonValue }
```

- `ok`/`empty`：`ok: true`、`stage: ''`。
- `error`：`ok: false`、`count: 0`、`data` 尽量带上 §7.3 的诊断对象，实在没有则 `null`。
- `text` 是给模型读的一句话；`data` 是结构化结果。
- `render` 输出 `JSON.stringify(value)` 的单个 text 块。

---

## 8. token 策略

### 8.1 存储

数据目录 `$DSH_HOME/data/dsh-plugin-manmanbuy/`：

| 文件 | 内容 | 权限 | 写法 |
|---|---|---|---|
| `token.txt` | `3rd_session` + 换行 | **0600** | 原子写 |
| `dev_id.txt` | unionId + 换行 | **0600** | 原子写 |
| `state.json` | 导入记录、探针结果、上次业务成功、最近错误 | 0644 | 原子写；**不含密钥** |
| `settings.json` | 设置卡写入的两项覆盖（§12.4） | 0644 | 原子写；不含密钥 |
| `engine.log` | 探针与导入日志 | 0644 | 追加写，超 1MB 截尾 200KB（同 tennis `logLine`） |

- **K-8.1** session 与 dev_id **分两个文件**存，不合并成 JSON：换票时只动 `token.txt`，dev_id（「一次取得长期不变」〔H：源码〕）不动。
- **K-8.2** 原子写 = 写 `token.txt.tmp` → `chmod 0600` → `rename` 覆盖。权限在临时文件上设好再改名，任何时刻落盘的都是 0600。
- **K-8.3** `token.txt` 必须是**普通文件**：`lstat().isFile() === true` 且 `isSymbolicLink() === false`。
- **K-8.4** 软链自愈：启动时若 `token.txt` / `dev_id.txt` 是软链，读出其内容，落成数据目录自己的普通文件（0600），删除软链，打一行 warn。链接目标读不出内容时保持原状，由状态卡报 `token_missing`。（照 tennis `hardenTokenFile`。）
- **K-8.5** 读取时 `trim()`；空串视为未配置。

### 8.2 票的格式校验（`mmb_token set`）

| 字段 | 规则 | 依据 |
|---|---|---|
| session | `^[A-Za-z0-9_-]{16,256}$` | 现有票 32 字符〔V〕；字符集与 Hermes `push_session.py` 的 `TOKEN_RE` 一致 |
| dev_id | `^[A-Za-z0-9_-]{1,128}$` | 现有值 28 字符〔V〕 |

不合规 → `bad_input`，**不落盘**。

### 8.3 一次性只读导入

来源文件的内置默认值：`~/.hermes/secrets/manmanbuy.json`（即 `join(homedir(), '.hermes', 'secrets', 'manmanbuy.json')`），键为 `session` 与 `dev_id`。〔V：键名〕这个字面量在源码里只允许出现在 `src/legacy-import.ts`（§8.6）。

触发条件（四个**全部**成立才评估）：

1. `importFromHermes !== false`；
2. `state.json` 里 `import.attempted_at` 为空（这个数据目录从未评估过）；
3. `token.txt` 不存在（`lstat` 报 `ENOENT`）；注意「存在但内容为空」**不算**，那是用户或上一次写入留下的明确状态；
4. 配置的来源路径存在。

流程：

```
读来源文件（只读打开）→ JSON.parse → 取 session 与 dev_id 两个字段
→ 两个都非空才算成功
→ token.txt：写临时文件，mtime 设为来源文件的 mtime，chmod 0600，rename
→ dev_id.txt：同上
→ state.import = { attempted_at, result: 'ok', from: 'legacy-credential' }
```

失败分支（任一）：来源不存在 / 不可读 / 不是合法 JSON / 缺 `session` 或 `dev_id` / 字段格式不合规。处理：**不抛错、不阻断插件启动**，`state.import.result` 记为 `source_missing` / `source_unreadable` / `parse_error` / `field_missing` / `field_invalid`，状态卡显示 `token_missing`。

为什么只取两个字段而不是整文件拷贝：来源文件将来可能多出别的键，整拷会把无关内容带进插件数据目录。

**mtime 继承**：来源文件的 mtime 近似「上一次换票时间」。继承它，状态卡的票龄才不会一律显示「0 小时」。这是**近似值**（现有票签发于 11-06 23:45，文件 mtime 是 11-07 12:07，差约 12 小时），状态卡文案须写「按写入时间估算」。

### 8.4 「一次性」的含义

- **I-8.4a** 评估过一次（无论成功失败）就写 `attempted_at`，之后**永不再评估**。即使之后 `token.txt` 被删、来源文件换了新票，也不会再导入。
- **I-8.4b** `importFromHermes=false` 时不评估、不写记录。之后改回 `true` 且数据目录仍无 token，才会在下一次启动时评估。
- **I-8.4c** 用户通过 `mmb_token set` 写票，同样写 `attempted_at`，`result` 记 `skipped_user_set`——用户已经自持，不需要导入。
- **I-8.4d** 换票的唯一后续通道是 `mmb_token(action=set)` 或设置卡的密码框。旧凭证文件**不再是真相源**，两边从此各管各的。

### 8.5 并发保护

写临时文件之后、`rename` 之前再 `lstat` 一次：若 `token.txt` 这期间出现了，丢弃临时文件，本次导入记 `skipped_token_exists`。

### 8.6 路径引用纪律

- **I-8.6a** 运行期读取旧凭证文件的代码**只能**在 `src/legacy-import.ts` 的那一个函数里。
- **I-8.6b** 该函数只被 §8.3 的条件 1–3 守着调用，条件之外不可达。
- **I-8.6c** `tools.ts` / `routes.ts` / `probe.ts` / `endpoints.ts` / `client.tsx` **不得**出现那个路径的任何字面量，也不得 import `legacy-import.ts`。
- **I-8.6d** 对来源文件只做 `readFile` + `stat`：不写、不改权限、不 rename、不建链接、不删除。

### 8.7 只写不打印

- **P-8.7a** 任何工具返回值、路由响应、日志行、错误消息里都**不得**出现 session 或 dev_id 的值、前缀、后缀、哈希。
- **P-8.7b** 允许出现的只有元数据：`configured`、`length`、`updated_at`、`mode`、`symlink`。
- **P-8.7c** 发给模型的 `text` 与给页面看的文案里用「••••」占位，不露任何真实字符。
- **P-8.7d** 上游正文片段进入错误消息前，先把当前 session 与 dev_id 的值替换成 `***`（防御性；正常响应里不含票，但不能假设永远如此）。
- **P-8.7e** 导入成功的日志行只写 `已从旧凭证一次性导入 session(len=N) dev_id(len=M)`。

---

## 9. 探针

### 9.1 探针 = 一次最小搜索

```
POST {searchBaseUrl}/japi/sprice/queryMiniPrograms
公共参数 + page="1" + key="mmb_probe" + iszy="" + orderby="MR"
```

- **R-9.1** 探针**必须**打业务端点，固定用上面这一次搜索。
- **R-9.2** **禁止**用 `isHistoryLink` 或任何 `index_json.ashx` 方法判断会话存活（§2.2）。
- **R-9.3** 探针响应里的 `searchData` **不存盘、不进日志**，只取会话判定结果。
- **R-9.4** 判定四态（v1.3 收紧：`alive` 需要**正向证据**，理由见 R-9.6）：

| 探针看到 | `result` |
|---|---|
| JSON 合法、不是死票，**且是预期的成功形态**（正文是对象，`searchData` 是数组；0 行也算） | `alive` |
| §7.3 任一形态 | `dead`（带 `code` / `restrict_action` / `where` / `form`） |
| JSON 合法、不是死票，**但形态不符预期**（`null` / `[]` / `{}` / 缺 `searchData` / 杂项端点形态等） | `unknown` + `stage='unexpected_response'`——**不得** `alive` |
| 网络错误 / 超时 / 非 2xx / 解析失败 | `error`——**不确定**，不是 dead |

- **R-9.5** `error` 不得把之前的 `alive`/`dead` 改掉，只更新 `last_check_at` 与 `last_error`。「不确定」不能被写成「失效」，反过来也一样。`unknown`（形态不符）多一条：它会把之前的 `alive` **撤回**为 `unknown`——此刻拿不到活票证据，就不能继续显示有效；但它同样**不覆盖**已有的 `dead`。撤回之后，`mmb_status` 的 `text` 与设置卡状态条都不得再出现「有效」。
  业务 empty **不属于**形态不符，**不影响会话结论**：既不记 `alive`，也不撤回既有的 `alive` / `dead`（v1.4，R-9.8）。
- **R-9.6** 为什么收紧（v1.3，依据 t8 复核的 R-2）：「合法 JSON 且非死票」不是活票证据。网关、WAF 或风控页回一段 JSON，按旧口径探针就会报 `alive`、状态条转绿——这与 566 小时假绿（§2.2）是同一类风险。收紧之后的失败方向是安全的：拿不准就显示「无法判定」，不会凭空新增任何 `alive`。**唯一登记在册的例外是 trend 行**（K-19c）：trend 正文不是对象时不撤回先前的 `alive`，见 §19。预期成功形态的出处见 §18 Q-12。

### 9.2 调度

- 定时器挂在宿主 `effect` 上，卸载即清（照 tennis `index.ts`）。effect 不可用时退化为 `scheduler.start()`。
- 间隔 = 生效的 `probeIntervalMin` 分钟；`0` = 不装定时器。
- 启动后延迟 30 秒发第一枪，避免与宿主启动抢网。
- 未配置 token 或 dev_id 时跳过（写一行日志），到点再评估。
- 一次探针超时或未返回时，不叠加下一枪。
- 改设置、`mmb_token set` 之后 `scheduler.refresh()` 重排。

### 9.3 探针失败不得静默

每次探针（无论 `alive` / `dead` / `unknown` / `error` 哪一态）都落 `state.json` 的 `probe` 段并写一行 `engine.log`。`dead` 时日志行带 `★` 标记。设置卡顶部的状态条与 `mmb_status` 都从这里取。

### 9.4 业务调用也是证据

`mmb_search` / `mmb_trend` / `mmb_prom` 每次拿到确定结论（`alive` 或 `dead`）时，同样更新 §9.3 的状态。这样票在两次探针之间死掉，下一次业务调用就能立刻反映出来，`mmb_status` 不需要联网也给出最新结论。

- **R-9.7** 业务调用沿用 R-9.6 的同一口径：只有响应是**该端点的预期成功形态**时才记 `alive`。v1.4 把「业务 empty」与「形态不符」划清（依据 t14 复核 R2-3 与 captain 裁决），三个端点逐格写死，不留灰色地带：

| 端点 | 预期成功形态 → 记 `alive` | 业务 empty → **不作会话证据** | 形态不符 → `unknown` + `unexpected_response` |
|---|---|---|---|
| search（含探针） | 正文是对象，且 `searchData` 是数组。**0 行也算**（I7、N2）；工具返回 `ok` / `empty` | ——（0 行属于左列，是活票证据） | 正文不是对象，或对象里没有 `searchData` 这个数组。工具返回 `status='error'` + `stage='unexpected_response'`，**不是** `empty`（没有 `searchData` 不等于 0 行） |
| trend | `code === 1` 且 `single` 非空：工具 `ok`，记 `alive` | `code === 1` 但 `single` 缺失或为空 → `not_found`（E2-2）。工具 `status='error'` + `stage='not_found'`，**不记 `alive`**，也不改动既有结论（K-19b） | 正文不是对象（`null` / `[]` / 字符串）→ **与其它业务码一样按 `api_error` 处理**：工具 `status='error'` + `stage='api_error'`，**不撤回**既有会话结论（K-19c）。`code` 为其它业务码 → `api_error`（不作证据） |
| prom2 | 正文是对象，且 `code === 1000`（`obj` 为空时工具返回 `empty`，**仍记 `alive`**：`code === 1000` 是成功码，本身就是正向证据。**这与 trend 的 `code === 1` + 空 `single` 不同**——后者不记 `alive`。两者是有意取舍，不是漏改，见 §19 K-19b）；或 `code` 缺失 / 为 `null` 且 `obj` 是非空对象（§6.4 E3-1 的容忍） | 正文是对象、`code` 缺失或为 `null`，且 `obj` 缺失 / 为 `null` / 为空对象——即 `{}`、`{"code":null,"obj":{}}`，以及没有 `code` 也没有 `obj` 的任意对象。工具返回 `empty`（§6.4 E3-2） | 正文不是对象（`null` / `[]` / 字符串等）。`code` 为其它业务码 → `api_error` |

- **R-9.8** 会话结论只有下面四种处置（v1.4 写死，实现不得自行增减）：

| 处置 | 触发 | 对 `state.session` 的影响 |
|---|---|---|
| 记 `alive` | R-9.7 左列 | 置 `alive`，刷新 `last_ok_at` |
| 记 `dead` | §7.3 任一形态 | 置 `dead` |
| 撤回 | `unknown` + `stage='unexpected_response'`（**仅 search 与 prom2 两行**；trend 行见 K-19c） | 之前是 `alive` → 改为 `unknown`；之前是 `dead` → **保持 `dead`**（R-9.5） |
| **不作证据** | 业务 empty（R-9.7 中列，含 trend 的 `not_found`，K-19b）；`api_error`（含 trend 正文不是对象，K-19c）；网络 / 解析类 `error` | **不动**：不记 `alive`，也不撤回既有的 `alive` / `dead` |

为什么业务 empty 不作证据（captain 裁决）：到手价接口缺 `obj` 的意思是「该商品未收录 / 无优惠」，与票的死活无关。所以它既不能证明票活，也不构成「响应形态异常」。它与形态不符的分界线是**响应整体像不像该端点的合法形态**：缺 `obj` 仍在 §6.4 的合法范围内（E3-1 容忍无 `code`，E3-2 把缺 `obj` 定为 `empty`）；正文不是对象则是封装异常。

**trend 行与 search / prom2 行不同，是有意取舍，不是漏改**（v1.5，依据 t17 复核 R3-1 与用户 2026-11-30「按现状收口」裁决）：search 与 prom2 的形态不符会撤回先前的 `alive`，trend 不会；prom2 的 `code=1000` + 空 `obj` 记 `alive`，trend 的 `code=1` + 空 `single` 不记。两格的理由与残余暴露登记在 §19（K-19b、K-19c）。复核时按 §19 判，不再按「与另两行不一致」判。

`state.json` 结构：

```json
{
  "import": { "attempted_at": "2026-11-30T12:00:00.000Z", "result": "ok", "from": "legacy-credential" },
  "session": {
    "result": "dead",
    "code": 7700,
    "restrict_action": "requestLogin",
    "where": ["data", "result"],
    "form": "A",
    "checked_at": "2026-11-30T11:50:01.000Z",
    "checked_by": "probe",
    "endpoint": "search"
  },
  "last_ok_at": "2026-11-30T13:50:42.000Z",
  "last_error": { "at": "2026-11-30T11:50:01.000Z", "stage": "token_dead", "text": "会话票失效…", "endpoint": "search" },
  "probe": { "last_check_at": "2026-11-30T11:50:01.000Z", "elapsed_ms": 171, "result": "dead" }
}
```

`session.result` 的初值是 `unknown`；`checked_by` ∈ `probe | search | trend | prom`。

---

## 10. 工具面（5 个）

全部走 `defineTool`，`output` 用 §7.4 的信封，描述以「只读：」开头并写明判读方法（照 tennis 文案风格）。

公共前置：每次调用现取 token 与 dev_id。

| 情况 | 返回 |
|---|---|
| 两者都缺或缺其一 | `error` / `config_missing`，`data.missing` 列出缺哪几个（`["token"]`、`["dev_id"]` 或两个） |
| 拿到 §7.3 的死票 | `error` / `token_dead`，`data` 为 §7.5 的诊断对象，同时更新 `state.json` |

### 10.1 五个工具一览

| 工具 | 入参 | 请求数 | `timeoutMs` | 并发安全 | 成功 → `data` |
|---|---|---|---|---|---|
| `mmb_search` | `keyword`（必填）、`page`（默认 1）、`orderby`（默认 `"MR"`）、`include_raw`（默认 false） | 1 | 30000 | 是 | `{ keyword, page, rows[], count }` |
| `mmb_trend` | `url`（必填）、`tail`（默认 30，`0` = 全量点） | 1 | 30000 | 是 | `{ product, summary, points[], warnings[] }` |
| `mmb_prom` | `keyword`（必填）、`rank`（默认 1）、`page`（默认 1） | 2（先搜索后到手价） | 60000 | 是 | `{ item, raw_obj }` |
| `mmb_token` | `action`（必填：`set` / `check` / `status`）、`token`、`dev_id` | `set` 1、`check` 1、`status` 0 | 30000 | **否** | 见 §10.5 |
| `mmb_status` | `refresh`（默认 false） | 0，`refresh=true` 时 1 | 30000 | 是 | 见 §10.6 |

### 10.2 `mmb_search`

- `keyword` 去空白后为空 → `bad_input`。`page` 须为 ≥ 1 的整数。`orderby` 只允许 `"MR"`（唯一有实测记录的取值）。
- `rows[]` 是白名单投影（只保留行里**实际存在**的键）：`id, title, price, mall, mallDisplayName, spbh, skuid, stteId, siteid, url, prourl, actprice, promInfo, priceTag, acttype`。
- `include_raw=true` 时每行额外带 `raw`（服务端原始行，不裁不改名）。
- 为什么要投影：原始行的体积本次无法测量（票死）。默认投影是为了不让模型上下文被几十行未知长度的原始数据吃掉；`include_raw` 留给确实要看全貌的调用方。
- `count` = 行数；0 行 → `empty`。
- `text` 给紧凑列表（至多 15 行：`价格 | 商城 | 标题前 56 字`），与 Hermes CLI 的非 JSON 输出一致。

### 10.3 `mmb_trend`

- `url` 去空白后为空 → `bad_input`。不要求必须是 http(s) 链接（淘口令的识别是 `isHistoryLink` 的事，本工具不做）。
- `data.product`：`{ title, mall, url, spbh }`。
- `data.summary`（五要素，**全部点**参与统计，不受 `tail` 影响）：

| 字段 | 含义 | 附带的 `caliber` |
|---|---|---|
| `point_count` / `range` | 点数 / 起止时间 | — |
| `current` | 最后一个点 | 该点的口径 |
| `lowest` / `lowest_date` | 序列里的最小值点 / 其时间 | 该点的口径 |
| `highest` / `highest_date` | 序列里的最大值点 / 其时间 | 该点的口径 |
| `server_lowest` | `{ price, date }`，来自 `lowerPriceyh` / `lowerDateyh` | `unknown`（服务端没说这是哪种价） |
| `trend_text` / `status` | `qushi` / `currentPriceyhStatus` 原文 | — |

- `lowest` 与 `server_lowest` 是两个独立数字，**不互相校正、不取较保守者**。两者不一致本身就是信息（序列里混着不同口径的点）。
- `data.points[]`：末尾 `tail` 个点，每个 `{ ts, dt, price, label, caliber }`；`dt` 是宿主本地时区的 `YYYY-MM-DD HH:mm`。
- `points` 为空时 `current/lowest/highest` 为 `null`；若 `warnings` 含 `series_parse_error`，`status` 仍为 `ok`（商品查到了）。
- `not_found`（E2-2）→ `error`，`text` 写「该链接未被慢慢买收录」。

### 10.4 `mmb_prom`

- 内部固定两步：`search(keyword, page)` → 取 `rows[rank-1]` → 构造 `productInfos` → E3。
- 搜索 0 行或 `rank` 越界 → `empty`，`text` 写明共几行。
- `rank` 须为 ≥ 1 的整数。
- 第二步 prom2 返回业务 empty（§6.4 E3-2）时 `status='empty'`，**不作会话证据**：不记 `alive`，也不改动既有结论（R-9.8）。prom2 返回非对象则是形态不符，按 R-9.7 处理。
- `data.item`：

```json
{
  "title": "…",
  "url": "…",
  "list_price":       { "value": 499.0, "raw": "499.00", "caliber": "list" },
  "final_price":      { "value": 429.0, "raw": "429",    "caliber": "final", "source": "zkTitleDesc" },
  "third_party_price":{ "value": 435.0, "raw": "435",    "caliber": "unknown" },
  "price_trend_tag":  "…",
  "prom_info":        "…"
}
```

- `final_price.source` ∈ `zkTitleDesc`（取 `obj.zkTitleDesc.price`）| `thirdPartyCurrentPrice`（前者缺失时的回落，与 Hermes `test_mmb.py` T4 一致）| `null`（都没有）。
- `value` 是有限数字时转成数字，否则 `null`；`raw` 永远是服务端原值。
- `data.raw_obj` 是服务端 `obj` 原样。

### 10.5 `mmb_token`

| action | 入参 | 行为 | 返回 |
|---|---|---|---|
| `set` | `token`（必填）、`dev_id`（可选） | 按 §8.2 校验 → 原子写 `token.txt`；给了 `dev_id` 则一并原子写 `dev_id.txt` → 写 `import` 记录（§8.4c）→ 清空 `state.session` 为 `unknown` → `scheduler.refresh()` → **立即探一枪** | `ok`，`data = { saved: true, token: { configured, length, updated_at, mode, symlink }, dev_id: { configured, length }, probe: { result, code, restrict_action } }` |
| `check` | — | 立即探一枪并落盘 | 存活 → `ok`；死票 → `error` / `token_dead`；形态不符 → `error` / `unexpected_response`（R-9.6）；网络问题 → `error` / 对应 stage |
| `status` | — | 不联网 | `ok`，`data = { token: {…元数据}, dev_id: {…元数据}, session: state.session }` |

- `action` 不在三者之内 → `bad_input`。
- `set` 的返回值里**不回显** token 与 dev_id（§8.7）。设置卡保存后需要的掩码与更新时间由 `data.token` 提供。
- `set` 之后立即探测的意义：换票的人当下就知道新票能不能用，不必再调一次 `check`。
- `set` 写盘成功但探测失败：返回 `ok`（写盘这件事成功了），`data.probe.result` 如实给出 `dead` 或 `error`，`text` 写「已写入；探测结果：…」。

### 10.6 `mmb_status`

不联网（`refresh=true` 时先探一枪）。`ok`，`data`：

```json
{
  "session": { "result": "dead", "code": 7700, "restrict_action": "requestLogin", "checked_at": "…", "checked_by": "probe" },
  "token":   { "configured": true, "length": 32, "updated_at": "…", "age_hours": 566.1, "mode": "0600", "symlink": false },
  "dev_id":  { "configured": true, "length": 28 },
  "probe":   { "interval_min": 360, "next_at": "2026-12-01T01:50:31.000Z", "last_check_at": "…", "result": "dead", "elapsed_ms": 171 },
  "last_ok_at": "…",
  "last_error": { "at": "…", "stage": "…", "text": "…", "endpoint": "…" },
  "import":  { "attempted_at": "…", "result": "ok" },
  "config":  { "timeout_ms": 20000, "proxy_in_use": false, "proxy_host": null }
}
```

- `session.result` ∈ `alive | dead | unknown`。票死时 `mmb_status` 本身是 `ok`（它如实读到了状态），死体现在 `data.session.result = "dead"`。
- `age_hours` = `(now − token.txt 的 mtime) / 3600000`，保留 1 位小数；未配置时 `null`。**这是按写入时间估算的持票时长，不是服务端的会话剩余寿命。**
- `mode` 是 `token.txt` 实际权限的八进制字符串；不是 `0600` 时原样报出，不修饰。
- `proxy_in_use` = 是否配了代理；`proxy_host` 只给 `host:port`，代理地址里的用户名密码**不出**。
- 票死、票缺、dev_id 缺任一成立时，`text` 必须直说（「会话票已失效，请换票」「未配置 token」），不能是中性的「状态已刷新」。

---

## 11. 口径标注规则

背景〔H：源码，Hermes SKILL.md 故障判定表〕：趋势序列**不是单一口径**。同一序列里交替入库的是挂牌价（00:00 日快照）、百亿补贴价、到手价，表现为 ±800~1400 的锯齿跳变；另存在孤立的单点脏数据（大促占位价/瞬时错抓，前后跳变 ±4000 以上、备注为空、只出现一次）。趋势与到手价两个接口的结果可以相差 50~150 元。

| 编号 | 规则 |
|---|---|
| **L-1** | 输出里**每一个价格数字**都带 `caliber` 字段，取值 `list`（挂牌/页面价）、`final`（到手价）、`subsidy`（百亿补贴等补贴价）、`unknown`（说不清）。没有 `caliber` 的裸价格数字不允许出现 |
| **L-2** | 固定映射：搜索行 `price` → `list`；`zkTitleDesc.price` → `final`；`thirdPartyCurrentPrice` → `unknown`；`lowerPriceyh` → `unknown` |
| **L-3** | 趋势点的 `caliber` 只由 `label` 的**显式文字**决定：含「补贴」→ `subsidy`；含「到手」→ `final`；含「挂牌」→ `list`；都没有 → `unknown`。一条都不命中的点占多数是正常的，不要为了让它好看而放宽规则 |
| **L-4** | **不合并口径**：不把挂牌价与到手价平均、不跨口径算「综合最低」、不把补贴价当成史低单独下结论 |
| **L-5** | **不做脏点判断**：不过滤尖峰、不做「出现 ≥2 次才有效」、不剔除任何点。`lowest`/`highest` 就是序列里的真实最小/最大值，哪怕它是脏点 |
| **L-6** | `label`、`priceTrendTag`、`currentPriceyhStatus`、`qushi` 一律原文透传，不翻译、不归一 |
| **L-7** | 每个趋势类结果的 `text` 末尾固定附一句：`口径说明：序列混有挂牌价/补贴价/到手价，未做清洗；最高最低值为原始极值，请结合各点标注判断。` |
| **L-8** | 判断（这个点是不是脏的、现在划不划算）**留给调用方**。工具描述里写明这一点 |

为什么插件不判断（L-5）：Hermes 的经验规则是「目标价位出现 ≥2 次且带促销备注才算有效」，来自一次 iPhone 序列的人工归纳，样本量为 1。把它写死进插件，等于替所有商品做了一个没有验证的假设。

---

## 12. 设置卡（唯一的前端界面）

> v1.1：用户 2026-11-30 要求收窄——**不要左侧栏页面，不要前端查询面板**，只保留一个与 zhihu / xhs 同构的设置卡。本节整体取代 v1 的「页签 + 查价视图 + 设置视图」。

### 12.1 注册

- `CARD_KEY = 'dsh-plugin-manmanbuy'`。
- `package.json` 的 `dsh.client` 保持 `{ platform: "web", inject: ["slots"] }`（§3）；`src/client.tsx` 导出 `inject = ['slots']`。
- **整个客户端只有一次 `slots.register`**，写法与 zhihu / xhs 的 `apply` 逐行同构：

```ts
export const inject = ['slots']

export function apply(ctx: SlotsContext): void {
  let mounted: { dispose: () => void } | null = null
  ctx.slots.inject('plugins.bundle.config', () => {
    if (mounted === null) {
      mounted = ctx.slots.register({ key: 'dsh-plugin-manmanbuy', name: 'plugins.bundle.config' }, Card)
    }
    return () => {
      mounted?.dispose()
      mounted = null
    }
  })
}
```

- **U-12.1a** `slots.inject` 恰好调用 1 次，槽位名恰为 `'plugins.bundle.config'`；`slots.register` 恰好调用 1 次，声明深等于 `{ key: 'dsh-plugin-manmanbuy', name: 'plugins.bundle.config' }`。
- **U-12.1b** **不得注册第二个 slot**：不得出现 `'sidebar.panellist'`、`'main'` 或任何其它槽位名，不得导出侧栏图标或页面组件。
- **U-12.1c** 幂等：宿主重复触发回调时不重复注册（`mounted === null` 守卫）。回调返回的清理函数负责 dispose 并置空，之后再触发会重新注册一次。
- **U-12.1d** 无条件等槽位声明后注册，不依赖任何可能不存在的设置域服务（与 zhihu / xhs 的注释口径一致）。

### 12.2 查询能力只经工具（写死）

- **U-12.2a** 搜索、历史曲线、到手价的查询能力**只**经 `mmb_search` / `mmb_trend` / `mmb_prom` 三个工具提供（§10）。
- **U-12.2b** 设置卡里**没有任何查询入口**：没有关键词输入框、没有结果列表、没有曲线图、没有到手价展示。卡片上的文本输入**恰好 4 个**：token、dev_id、proxy、探针间隔。
- **U-12.2c** 服务端不注册 search / trend / prom 的页面代理路由（§12.3 只有 3 条），从路线上杜绝「前端绕过工具直接查」。
- **U-12.2d** 卡片文案不出现「搜索」「曲线」字样。需要指路时写「查询请在会话中调用 mmb_search / mmb_trend / mmb_prom」。
- **U-12.2e** 卡片自发请求只打 §12.3 的三条同源路由。除用户点「立即探测」之外，卡片不触发任何上游请求。
- **U-12.2f** §11 的口径标注规则只作用于**工具输出**。设置卡不展示任何价格，因此没有口径标签。

### 12.3 路由（同源 `/api/dsh-plugin-manmanbuy/*`，恰好 3 条）

| # | 方法与路径 | 入参 | 出参 |
|---|---|---|---|
| ① | `GET /api/dsh-plugin-manmanbuy/status` | 无 | 信封，`data` 同 `mmb_status`（§10.6）。不联网，只读 `state.json` |
| ② | `POST /api/dsh-plugin-manmanbuy/settings` | JSON 体：`token?`、`dev_id?`、`proxy?`、`probeIntervalMin?`，至少带一项 | 信封，`data` 为 token / dev_id 元数据（同 `mmb_token set`，不回显明文）；本次提交了 `token` 时附带立即探测的 `probe` |
| ③ | `POST /api/dsh-plugin-manmanbuy/probe` | 空对象或无请求体 | 信封。存活 → `status='ok'`；死票 → `status='error'`、`stage='token_dead'`；形态不符 → `status='error'` + `stage='unexpected_response'`；网络问题 → `status='error'` + 对应 stage。`data = { result, code, restrict_action, where, form, elapsed_ms }` |

- **U-12.3a** **每条路由都必须声明 `requestBody: 'buffered'`，GET 也不例外。** 缺省会落到宿主的 streaming 分支，用 GET 带流式 body 组 `Request` 直接抛错，宿主回 400 + 空 body，卡片只看到 `Unexpected end of JSON input`。这个坑在 tennis 上真实发生过。
- **U-12.3b** 每条路由各占一个 `cctx.effect`，返回清理函数（照 tennis `routes.ts` 的 `reg`）。
- **U-12.3c** `connection` 服务不可用时 `console.warn`，不静默。
- **U-12.3d** 路由处理函数只做入参校验与转发，业务逻辑全部复用 `tools.ts` / `probe.ts` 的同一份实现，**不写第二套**。③ 与 `mmb_token(action='check')` 是同一个探测函数，结果同样落 `state.json`。
- **U-12.3e** HTTP 状态码：入参非法 → 400；其余一律 200，成败看信封的 `status`。死票也是 200——请求本身成功了，失效体现在 `data.result='dead'`。
- **U-12.3f** 响应头带 `Cache-Control: no-store`（返回里有 token 元数据）。
- **U-12.3g** 注册的路由**恰好**是上表 3 条。不得有 search / trend / prom 路由。
- **U-12.3h** ① 不带 `probe` 参数。「立即探测」只走 ③，读状态与打上游是两个动作，不让读状态顺带出网。

### 12.4 设置卡字段

| 区块 | 控件 | 规则 |
|---|---|---|
| 标题 | 文本 | 「慢慢买」+ 一句说明（只读查询插件，查询经工具） |
| 会话票 `token` | **密码框**（`type="password"`） | 只写。保存后输入框清空，旁边只显示「••••（32 位）· 更新于 …」。任何情况下不回填明文，不提供「显示」按钮 |
| `dev_id` | **密码框** | 同上。unionId 是账号级身份标识，与票同等对待 |
| `proxy` | 单行文本 | 默认空 = 直连。须能解析成 `http://` 或 `https://` 地址，否则前端就拦下并提示 |
| 探针间隔 | 数字输入，单位分钟 | `0` = 关闭；否则 10–10080。下方说明文字：「默认 360（6 小时）。票失效后探针照常运行，换票后自动恢复。」 |
| 保存 | 按钮 | 提交 ②。只提交改动过的字段：没动 `token` / `dev_id` 就不带这两个键。提交中禁用 |
| 立即探测 | 按钮 | 提交 ③，完成后重拉 ①。进行中禁用，防重复出网。未配置 token 或 dev_id 时禁用并提示。③ 返回 `dead` 时状态条立刻变红，并就地显示 `code` 与 `restrict_action` |

**设置覆盖的生效规则**

- `proxy` 与 `probeIntervalMin` 两项存在数据目录的 `settings.json` 里：键存在且值非 `null` → 覆盖 cordis 配置；值显式为 `null` 或键不存在 → 用 cordis 配置。
- `proxy` 传空串是合法覆盖，意思是「这台机器直连」，不要把空串当成「没填」而丢弃。
- 生效值 = `settings.json` 覆盖 → cordis 配置 → §4 默认值。
- 提交成功后前端重新拉 ① 刷新状态区；服务端 `scheduler.refresh()`。
- token / dev_id 的落盘走 `store.ts` 的原子写，与 `mmb_token set` 是同一个函数。

### 12.5 状态区（卡片内）

| 行 | 取自 | 文案要点 |
|---|---|---|
| 票龄 | `token.age_hours` | 「约 N 小时（按写入时间估算）」；导入来的票同样适用（§8.3 mtime 继承） |
| 上次业务成功 | `last_ok_at` | 绝对时间 + 相对时间；从未成功过显示「尚无」 |
| 最近错误 | `last_error` | 时间 + stage + 一句话；`stage` 原样显示，便于排障 |
| 探针结果 | `probe` + `session` | 最近一次探测时间、结果、`code`、`restrict_action`、耗时、下次探测时间 |
| 会话状态 | `session.result` | 有效 / 已失效 / 未知，配色与状态条一致 |
| token / dev_id | 元数据 | 已配置（长度）或未配置；`mode` 不是 `0600` 或 `symlink=true` 时给警告 |
| 导入 | `import` | 结果与时间（`ok` / `source_missing` / … 原样显示） |
| 代理 | `config.proxy_in_use` / `proxy_host` | 「直连」或 `host:port` |

### 12.6 状态条（卡片顶部常驻）

| 条件 | 展示 |
|---|---|
| `session.result === 'dead'` | 错误色：「会话票已失效，请填新票」 |
| token 或 dev_id 未配置 | 警告色：「未配置会话票 / dev_id，请填写」 |
| `session.result === 'unknown'`、已配置、且没有任何探测记录也没有错误记录 | 中性：「尚未探测」，提示点「立即探测」 |
| `session.result === 'unknown'` 且 `last_error.stage === 'unexpected_response'` | 中性色：**「无法判定：上游响应形态异常」**。**不得转绿**（R-9.6、R-9.8） |
| `session.result === 'unknown'` 且 `last_error.stage` 是别的错误（如 `network_error`、`timeout`） | 中性色：「无法判定」+ 该 stage 的一句话。已探测过但有错，**不得**显示「尚未探测」 |
| `alive` | 成功色：「会话票有效 · 上次业务成功 …」 |

- 状态条是 `state.session` 的纯函数：业务 empty 不改会话结论，所以状态条也不变，不需要单列一行（R-9.8）。
- **U-12.6a** 失效时状态条**必须**出现在卡片顶部、任何输入字段之前。填票的密码框就在同一张卡上，不需要跳转。
- **U-12.6b** 票失效、票缺失都**不允许静默**：不允许只显示一个中性的「已配置」了事。
- **U-12.6c** 三态齐全：① 拉取中显示加载文案；① 失败显示错误文案与「重试」；拿到数据后显示状态区。不允许渲染成空白卡。

### 12.7 视觉

- 颜色、圆角、间距全部用宿主主题 token（`--dsw-alias-*`），不写内联硬编码色值。照 tennis `client.tsx` 的 `TENNIS_CSS` 写法：在组件根节点上定义一组 `--mmb-*` 局部变量映射到 `--dsw-alias-*` 并带回退值。
- 版式可参照 zhihu 的 `Card`（标题 + 分组面板 + 状态标签）；zhihu 卡片里的内联样式只可用于布局，颜色仍受上一条约束。

---

## 13. 数据目录总表

```
$DSH_HOME/data/dsh-plugin-manmanbuy/
├── token.txt        0600 普通文件，原子写
├── dev_id.txt       0600 普通文件，原子写
├── state.json       导入记录 / 会话结论 / 探针 / 上次成功 / 最近错误
├── settings.json    设置卡写入的 proxy、probeIntervalMin 覆盖
└── engine.log       探针与导入日志（不含密钥）
```

---

## 14. 脚本清单与断言

`package.json` 的 `scripts`：

| 名 | 命令 | 联网 | 用途 |
|---|---|---|---|
| `build` | `node scripts/build.mjs` | 否 | 构建。先跑服务端 `tsc -p tsconfig.json`；存在 `src/client.tsx` 才编客户端，存在 `wrap-client.cjs` 才包装 `lib/client.js`（缺哪个就跳过并告警） |
| `build:server` | `tsc -p tsconfig.json` | 否 | 只编服务端 |
| `smoke` | `node scripts/smoke-core.mjs && node scripts/smoke-client.mjs` | **否** | **聚合别名**（v1.2 回填）：把 `smoke:core` 与 `smoke:client` 串起来，供验收命令一条跑完 |
| `smoke:core` | `node scripts/smoke-core.mjs` | **否** | 离线核心烟测 |
| `smoke:client` | `node scripts/smoke-client.mjs` | 否 | 设置卡 SSR |
| `smoke:live` | `node scripts/smoke-live.mjs` | 是 | 在线三链路 |
| `verify:install` | `node scripts/verify-install.mjs` | 否 | stub 上下文装机校验 |
| `install:profile` | `node scripts/install-profile.mjs` | 否 | 装机 / 回滚 |

关于 `npm run smoke`：

- **N-14a** 它是 **t6 为验收命令增加的聚合入口，不是独立的测试域**：自己不含任何断言，两条子命令原样就是 §14.1 与 §14.2 的那两条，都离线。
- **N-14b** `smoke` 不含 `smoke:live`。在线烟测必须单独跑，因为它依赖外部状态（§14.3）。
- **N-14c** 构建命令以本表为准。§3 表格里 `build` 一行仍是 v1 的写法（三条命令串联），那是数据面章节，本版未动；两者的产物相同。

逐条命令的退出码与关键输出记录在 `docs/verification.md`，装机操作卡在 `docs/install-notes.md`。

**基线快照**（v1.6 刷新。2026-11-30 22:46 由 architect 对当前构建实测；跑之前核对过 `lib/` 不早于任何 `src/` 文件）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `smoke:core` | 0 | 294 / 294 |
| `smoke:client`（加 `--no-preview`） | 0 | 35 / 35 |
| `verify:install` | 0 | 48 / 48 |
| `smoke:live` | 0 | 11 PASS / 4 SKIP / 0 FAIL。票死，form=A（`code=7700`），form=B、form=C 也都观测到；真实数据目录前后一致，无临时目录残留 |

数字的来历：v1.2 那版快照是 21:50 的 216 / 31 / 48，**已过时，勿作基线**。此后 t13 的修复把 `smoke:core` 从 216 加到 267、`smoke:client` 从 31 加到 34；t16 的修复再加到 294 与 35。t20 只改注释，数字不变。t9 在 22:32–22:45 做过一轮全量复跑，结论与上表一致（它的 `smoke:client` 没带 `--no-preview`，多写了一个预览页，断言数相同）。

### 14.0 所有脚本的共同纪律

- **G-14.0a** 离线脚本**不得发起任何网络请求**：一律注入假的 `post`。
- **G-14.0b** 任何脚本都**不得读写真实的旧凭证文件**，没有例外。离线脚本另外**不得读写真实数据目录里的 `token.txt` / `dev_id.txt`**：要数据目录就用 `mkdtemp` 建临时目录；要导入来源就在临时目录里造夹具并通过 `importSourcePath` 指过去。**唯一例外是 `smoke:live`**：它是唯一允许读真实数据目录里凭证的脚本，且必须同时满足 §14.3 的六条硬条件（C-14.3L，红线 X-12）。（v1.3 收窄：v1.2 曾允许它在无票时读旧凭证文件，已删除。）
- **G-14.0c** 脚本一律 `importFromHermes: false`，**没有例外**。（v1.3 收窄：v1.2 为 `smoke:live` 开的例外已删除。）`smoke-core` 的 G 组夹具用例会显式传 `importFromHermes: true`，但 `importSourcePath` 指向临时目录里的夹具，不是真实旧凭证。
- **G-14.0d** 断言失败 → `process.exitCode = 1`；全部通过 → 0。每条断言打印一行 `[ PASS ]` / `[ FAIL ]` + 编号。
- **G-14.0e** 任何输出里出现 **24 位**以上的连续字母数字串即视为泄漏事故——夹具里的假票用明显是假的短串，如 `FAKE_SESSION_0`。（v1.2 把阈值从 32 位收紧到 24 位：现有 session 是 32 位、dev_id 是 28 位，32 位的阈值拦不住 dev_id；`smoke:live` 的 `mask()` 与 `docs/verification.md` 的 X-5 扫描本来就用 24 位。）

### 14.1 `smoke:core`（`scripts/smoke-core.mjs`，离线）

注入口：`index.ts` 导出

```ts
__test = {
  stripJsonp(text), classifySession(body), parseSeries(raw), parseMsDate(v), summarize(single),
  endpoints(post, cfg, token, devId), tools(post, cfg), applyOnce(cfg),   // applyOnce = 走一遍启动期的导入与加固
  probeNow(post, cfg), postForm, createScheduler(cfg, post)               // v1.2：后三个是仓库实际导出
}
```

**A 组：JSONP 剥壳**

| 编号 | 输入 | 期望 |
|---|---|---|
| A1 | `({"a":1})` | `{a:1}` |
| A2 | `  ( {"a":1} )  `（带空白） | `{a:1}` |
| A3 | `{"status":"true","isHistoryLink":"false"}`（未包装，实测形态） | 原样对象 |
| A4 | `(<html>…` | 抛 `parse_error` |
| A5 | `""` | 抛 `parse_error` |
| A6 | `((1))` | 只剥一层，结果抛 `parse_error`（`(1)` 不是 JSON） |

**B 组：会话失效识别**（每条调用 `mmb_search`，夹具 `post` 返回指定正文）

| 编号 | 夹具正文 | 期望 |
|---|---|---|
| **B1** | §2.1 形态 A 原文 | `status='error'`、`stage='token_dead'`、`data.session='dead'`、`data.code=7700`、`data.restrict_action='requestLogin'`、`data.where` 含 `data` 与 `result` |
| B2 | `{"code":7700,"restrict":true,"restrictAction":"requestLogin"}`（顶层形态） | `token_dead`，`where` 含 `root` |
| B3 | `{"code":0,"data":{"restrict":true,"restrictAction":"requestLogin"}}`（只在 `data`） | `token_dead`，`where=['data']` |
| B4 | `{"code":0,"result":{"restrict":true}}`（只在 `result`） | `token_dead`，`restrict_action=null` |
| B5 | `{"code":0,"msg":"token失效","data":null}`（`mmb_trend`） | `token_dead`，`form='B'` |
| B6 | `{"code":0,"msg":"请先登录","data":null}`（`mmb_trend`） | `token_dead`，`form='C'` |
| B7 | `{"code":0,"msg":"链接失效","data":null}`（`mmb_trend`） | **不是** `token_dead`；`stage='api_error'`（验证精确匹配） |
| B8 | `{"code":500,"message":"系统异常","data":null}` | `api_error`，`session` 状态不变 |

**C 组：死票用例（任务书点名的「必须报 dead」）**

| 编号 | 场景 | 期望 |
|---|---|---|
| **C1** | 数据目录里放一张夹具假票，`post` 对所有业务端点返回形态 A | `mmb_search`、`mmb_trend`、`mmb_prom` 三个工具全部 `stage='token_dead'` |
| **C2** | 承 C1，调 `mmb_status`（不联网） | `data.session.result === 'dead'`；`data.session.restrict_action === 'requestLogin'` |
| **C3** | 承 C1，调 `mmb_token(action='check')` | `status='error'`、`stage='token_dead'` |
| **C4 假绿守卫** | `post` 对 search 返回形态 A，对 `index_json.ashx` 返回 `{"status":"true","isHistoryLink":"true"}`；记录每次调用的 URL | 探针结果为 `dead`；**被调用的 URL 里没有任何一条含 `index_json.ashx`**；被调用的恰是 1 次 `queryMiniPrograms` |
| C5 | 同 C4，再跑一遍 `mmb_token(action='check')` | 仍为 `token_dead` |
| **C6** | 真实传输层 + 烟测自己起的一个本地假代理（`127.0.0.1` 随机端口，对 CONNECT 一律回 `403`，不转发），用夹具假票 | `stage='network_error'`；`data.detail.proxy === true`；**不是** `token_dead`、**不是** `parse_error`（证明走了代理且没有悄悄直连——本机直连是通的，一旦回落直连拿到的就是形态 A）；假代理恰好收到 1 个 CONNECT。全程只有回环流量 |

**D 组：序列解析与五要素**

| 编号 | 输入 | 期望 |
|---|---|---|
| D1 | `"[1700000000000,10,\"a\"],[1700086400000,5,\"补贴\"],[1700172800000,20,]" ,` | 3 个点；`ts` 为数字；`price` 为数字；`label` 原样 |
| D2 | `""` / `","` / `null` | `[]`，无异常 |
| D3 | `"not json"` | `[]`，`warnings` 含 `series_parse_error` |
| D4 | D1 的点列做 `summarize` | `current=20`、`lowest=5`、`highest=20`、`lowest_date` 与 `highest_date` 是 `YYYY-MM-DD HH:mm` |
| D5 | 带孤立尖峰的 10 点序列（其中一点为 9999，其余 4000–5000） | `highest === 9999`（不清洗）；`point_count === 10`（不丢点） |
| D6 | `/Date(1762971040000-0000)/` | 解析为对应毫秒数的日期串 |
| D7 | `mmb_trend` 夹具：`code=1`、`single` 齐全 | `status='ok'`；每个点都有 `caliber`；含「补贴」的点 `caliber='subsidy'`；`summary.lowest.caliber` 等于最低点的口径；`text` 含「口径说明」 |
| D8 | `mmb_trend` 夹具：`code=1`、`data:{}` | `status='error'`、`stage='not_found'`；**只发 1 个请求**（不重试） |
| D9 | `mmb_trend` 夹具：`code=1`、`single` 有但 `jiagequshiyh` 是乱码 | `status='ok'`，`points=[]`，`warnings=['series_parse_error']` |

**E 组：到手价映射**

| 编号 | 场景 | 期望 |
|---|---|---|
| E1 | 搜索夹具 1 行（`price`、`promInfo`、`stteId`、`siteid`…），prom 夹具 `code=1000`、`obj` 齐全 | 共 2 个请求；第 2 个请求体的 `productInfos` 解码后：`currentPrice` 等于行的 `price`、`prominfo` 等于行的 `promInfo`、**不含** `price`/`promInfo` 键、`stteId` 存在 |
| E2 | 承 E1 | `item.final_price.caliber='final'`、`source='zkTitleDesc'`；`item.list_price.caliber='list'` |
| E3 | prom 夹具 `obj` 只有 `thirdPartyCurrentPrice` | `source='thirdPartyCurrentPrice'` |
| E4 | prom 夹具 `code=500` | `api_error`；请求体含 `callScene=search_price_list` 与全部 10 个公共参数 |
| E5 | 搜索夹具 0 行 | `status='empty'`；**只发 1 个请求** |

**F 组：公共参数与请求形态**

| 编号 | 断言 |
|---|---|
| F1 | 捕获的请求体解码后，公共键**恰好是** §6.1 的 10 个，无多无少 |
| F2 | `t === sign` 且都是 13 位数字 |
| F3 | `3rd_session` 等于夹具票、`c_mmbDevId` 等于夹具 dev_id |
| F4 | `v='2'`、`c_from='wx_trend'`、`c_app='lsj_mini'`、`lsjyhm=''`、`jsoncallback='?'` |
| F5 | 请求头 `Content-Type` 为表单、含 `User-Agent` 与 `Referer` |
| F6 | 三台主机的 URL 拼接结果与 §6 一致（末尾无多余斜杠、无 `undefined`） |

**G 组：token 导入与存储**（全部在 `mkdtemp` 临时目录，夹具写在临时目录的另一个子目录）

| 编号 | 场景 | 期望 |
|---|---|---|
| **G1** | 空数据目录 + 夹具来源（`{"session":"FAKE_SESSION_0123456789","dev_id":"FAKE_DEV_0123456789"}`，mtime 设为一个已知时间） | `token.txt`、`dev_id.txt` 出现；`lstat().isFile()` 为真、`isSymbolicLink()` 为假；权限为 `0600`；内容等于夹具值 + 换行；`token.txt` 的 mtime 等于夹具来源的 mtime；`state.import.result='ok'` |
| **G2** | 承 G1，把夹具来源改成另一张票，再跑一遍 `applyOnce` | `token.txt` 内容**不变**；`state.import.attempted_at` **不变**（一次性） |
| **G3** | 承 G2，把夹具来源删掉，再跑一遍 | 不抛错；`token.txt` 不变 |
| G4 | 空数据目录 + 来源不存在 | 不抛错；无 `token.txt`；`state.import.result='source_missing'`；`mmb_status` 的 `token.configured=false` |
| G5 | 空数据目录 + 来源是乱码 | `result='parse_error'`；无 `token.txt` |
| G6 | 空数据目录 + 来源缺 `dev_id` | `result='field_missing'`；无 `token.txt`（两者缺一不导入） |
| G7 | `token.txt` 已存在（内容随意）+ 夹具来源存在 | 不导入；`state.import.attempted_at` 为空 |
| G8 | `importFromHermes:false` + 空数据目录 + 夹具来源 | 不导入；`attempted_at` 为空 |
| **G9** | `token.txt` 是指向临时目录外一个文件的软链 | 变成普通文件，内容等于链接目标的内容，权限 `0600`，`isSymbolicLink()` 为假 |
| **G10** | G1 前后对夹具来源分别取内容哈希、mtime、权限 | 三者**完全不变**（只读） |
| G11 | `mmb_token(action='set', token='SHORT')` | `bad_input`；`token.txt` 不存在或未变 |
| G12 | `mmb_token(action='set', token=合法夹具票)`，`post` 返回形态 A | `status='ok'`；返回值序列化后**不含**夹具票明文；`data.probe.result='dead'` |
| G13 | 承 G12 | `token.txt` 为 0600 普通文件；`state.import.result='skipped_user_set'` |
| G14 | 全程（A–G）捕获所有 `console.*` 输出、工具返回值、`state.json` 与 `engine.log` 内容 | 不含任何夹具票 / 夹具 dev_id 明文 |

**H 组：缺配置与非法入参**

| 编号 | 调用 | 期望 |
|---|---|---|
| H1 | 无 token、无 dev_id → `mmb_search` | `config_missing`，`data.missing` 含两项；**0 个请求** |
| H2 | 有 token、无 dev_id | `config_missing`，`data.missing=['dev_id']`；0 个请求 |
| H3 | `mmb_search({keyword:'   '})` | `bad_input` |
| H4 | `mmb_search({keyword:'x', page:0})`、`{orderby:'XX'}` | `bad_input` |
| H5 | `mmb_trend({url:''})`、`mmb_prom({keyword:'x', rank:0})` | `bad_input` |
| H6 | `mmb_token({action:'nope'})` | `bad_input` |
| H7 | `timeoutMs: 0` / `-1` / `NaN` 配置下调用 | 不抛错；实际预算为 20000 |
| H8 | `proxy:'socks5://x'` 配置下调用 | `bad_input`；0 个请求 |

**I 组：状态与错误分类**

| 编号 | 夹具 `post` 行为 | 期望 |
|---|---|---|
| I1 | 抛网络错误 | `network_error`；`state.session.result` 保持调用前的值 |
| I2 | 抛超时 | `timeout`；同上 |
| I3 | 返回 `{status: 503, text:'x'}` | `http_error` |
| I4 | 返回 `{status: 200, text:'<html>'}` | `parse_error` |
| I5 | 搜索成功夹具 3 行 | `status='ok'`、`count=3`、`state.session.result='alive'`、`state.last_ok_at` 被刷新 |
| I6 | 承 I5，`include_raw:true` | 每行有 `raw`；默认调用每行没有 `raw` |
| I7 | 搜索成功夹具 0 行 | `status='empty'`；`state.session.result='alive'`（0 行也是活票的证据） |
| I8 | 先 I1 后读 `mmb_status` | `data.session.result` 不是因为网络错误而改变 |

**N 组：判活口径**（v1.3 新增，v1.4 补到 N8；R-9.6～R-9.8 的离线证据。下表是契约编号，与脚本编号的对应见紧随其后的「N → Q 对照」；v1.7 已回填）

| 编号 | 场景 | 期望 |
|---|---|---|
| **N1** | 探针夹具五种，每种一发：`null` / `[]` / `{}` / 缺 `searchData` 的对象 / 杂项端点形态 `{"status":"true","isHistoryLink":"false"}` | 每一发 `result='unknown'`、`stage='unexpected_response'`；`state.session.result` **不变成 `alive`**（之前是 `alive` 的被撤回为 `unknown`，之前是 `dead` 的保持 `dead`）；`last_error.stage='unexpected_response'` |
| N2 | 探针夹具 `{"searchData":[]}` | `result='alive'`（0 行是活票证据，I7） |
| **N3** | `POST /probe`，形态不符夹具 | HTTP 200；信封 `status='error'`、`stage='unexpected_response'`、`data.result='unknown'`；不是 `ok` |
| **N4** | `mmb_search` 夹具 `{}`（缺 `searchData`） | `status='error'`、`stage='unexpected_response'`（**不是** `empty`）；`state.session.result` 不被记成 `alive` |
| **N5** | 先让会话记成 `alive`（`{"searchData":[]}`），再让探针与 `mmb_search` **各**拿到一次形态不符（`{}` / `null`） | 两条路径都把 `state.session.result` 改成 `unknown`；`mmb_status` 的 `text` 与设置卡状态条都不再出现「有效」（撤回这一半，t14 复核 R2-1） |
| **N6** | 先让会话记成 `dead`（形态 A），再拿到一次形态不符 | `state.session.result` 仍是 `dead`（R-9.5：不覆盖 `dead`） |
| **N7** | `mmb_prom`：搜索步合法（≥ 1 行），prom2 返回 `{}`，以及 `{"code":null,"obj":{}}`；初始状态为「先前 `alive`」 | 工具 `status='empty'`（E3-2）；prom2 业务 empty **本身不改动**结论：`state.session.result` 仍是 `alive`；`last_error.stage` 不是 `unexpected_response`。不测「先前 `dead`」——经 `mmb_prom` 路径到不了：搜索步先跑，合法成功形态会先把结论记成 `alive`（t17 复核的规格备注，v1.5 采纳；实现语义无需改动） |
| **N8** | `mmb_prom`：搜索步合法（≥ 1 行），prom2 返回 `null`（非对象） | 工具 `status='error'` + `stage='unexpected_response'`；同一次调用里搜索步记下的 `alive` 被撤回为 `unknown` |

**N → Q 对照**（v1.7 回填。依据 `scripts/smoke-core.mjs` 的 Q 组逐条核对，脚本自 t20 之后未改；Q 组共 57 条断言）

| 契约 | 脚本 | 对得上的部分 | 对不上的部分 |
|---|---|---|---|
| N1 | Q1 | 四种形态 `null` / `[]` / `{}` / 杂项端点形态，每种 5 条断言：`unknown`、`stage`、未记 `alive`、`state.probe.result`、`engine.log` 记了 stage | **契约有、脚本无**：N1 写的是五种，脚本只有四种——`{}` 之外另一种「缺 `searchData` 的对象」没有单独用例。撤回的两半不在 Q1（它跑在全新目录上），在 Q10 / Q11 |
| N2 | Q5 | 完全一致 | —— |
| N3 | Q8 | 完全一致（夹具正文是 `null`） | —— |
| N4 | Q6 | 完全一致 | —— |
| N5 | Q10 + Q12 | Q10 是探针路径，Q12 是 `mmb_search` 路径；都断言 `alive` 被撤回为 `unknown`、`mmb_status.text` 不含「有效」 | 撤回只用了一种形态（`{}`）；N5 写的 `null` 没有单独用例。**脚本有、契约无**：Q10 另断言 `last_error.stage` 与文案含「无法判定」 |
| N6 | Q11 | 完全一致 | —— |
| N7 | Q13 | 两种形态、先前 `alive`、`status='empty'`、结论不变、`last_error.stage` 不是 `unexpected_response` | **脚本有、契约无**：Q13 另断言 `last_error` 整体未被改写 |
| N8 | Q14 | 完全一致 | —— |

脚本里有、N 组里没有的三条：

| 脚本 | 断言的是 | 归属 |
|---|---|---|
| Q7 | `mmb_prom`，夹具对搜索与 prom2 都返回 `{}` | 先失败的是**搜索步**，所以它测的是「`mmb_prom` 路径上搜索步形态不符」——N4 在另一条路径上的重复覆盖 |
| Q9 | `mmb_search` 夹具 `{"searchData":[]}` → `empty` 且记 `alive` | 对应已有的 **I7**，不属于 N 组 |
| Q15 | prom2 `code=1000` + 空 `obj` → 工具 `empty`、仍记 `alive`、文案含「成功码 1000」 | 对应 R-9.7 prom2 行左列与 K-19b，此前没有断言行。文案那一条（`text` 含「成功码 1000」）契约正文没有要求 |

编号说明：脚本的 Q 组从 Q1 直接跳到 Q5，**Q2–Q4 不存在**（全文核对无命中），不是遗漏。

脚本在 A～I 各组里另有四条同组的补充用例，不单列：`A7`（`parse_error` 消息里不得含票值）、`B4b`（`restrict` 只在 `resultObj` 位置）、`G13b`（`mmb_token set` 只传票时不写 `dev_id.txt`）、`H1b`（没票时 `mmb_status` 也是 `ok`，文案直说「未配置」）。

**J 组：注册面与路由功能级断言**（v1.2 回填；全部用假 `post` + 临时数据目录，零网络。归属说明见 §14.5）

| 编号 | 调用 | 期望 |
|---|---|---|
| J1 | stub 上下文 `apply` | 工具名恰为 5 个；每个工具都有入参 schema，描述以「只读：」开头 |
| J2 | 同上 | 路由恰为 `GET /status`、`POST /settings`、`POST /probe` 三条；每条 `requestBody='buffered'`；没有 search / trend / prom 路由 |
| J3 | `disposeAll()`；`createScheduler` 的 start / stop | dispose 不抛错；start 后 `next_at` 已排程，stop 后清空 |
| J4 | 静态红线：读 `src/*.ts` 源码 | 旧凭证路径字面量只命中 `legacy-import.ts`；`isHistoryLink` 只命中 `endpoints.ts`；`fetch(` 与 `httpsRequest(` 只出现在 `http.ts` |
| J5 | 临时数据目录 + `importFromHermes:false` | 目录下没有 `token.txt` |
| J6 | `GET /status?probe=1&refresh=true`（活票夹具） | HTTP 200、信封 `ok`；**忽略 `probe` 参数，0 个上游请求**；`data` 没有 `probe_now`，是 `mmb_status` 的形状；`Cache-Control: no-store` |
| J7 | `POST /probe`（死票形态 A） | HTTP 200；`status='error'`、`stage='token_dead'`；`data.result='dead'`、`restrict_action='requestLogin'`、`code=7700`；`data` 的键恰为 §12.3 ③ 的 6 个；恰 1 次最小搜索；结论写进 `state.json`；`no-store` |
| J8 | `POST /probe`（活票夹具） | HTTP 200、`status='ok'`、`data.result='alive'`、`stage=''` |
| J9 | `POST /probe`（未配置凭证） | HTTP 200、`stage='not_configured'`、`data.result='skipped'`、**0 个上游请求** |
| J10 | `POST /settings` | 空 body → 400 + `bad_input`；短票 → 400 且不落盘；只改间隔 → 200、写进 `settings.json`、不触发探测；写票 → 200 且带 `probe.result='dead'`、不回显票值、`token.txt` 为 0600 |

**G14：全局泄漏检查**（`smoke:core` 收尾）：把捕获的全部控制台输出、工具信封、各临时目录的 `state.json` / `engine.log` / `settings.json` 拼在一起，不含夹具票与夹具 dev_id。

### 14.2 `smoke:client`（`scripts/smoke-client.mjs`，离线 SSR）

照 tennis `client-ssr.mjs` 的做法：stub `window.__ModuleLoader__.load` → 取出模块 → 用假的 `slots` 上下文调 `apply` → `renderToStaticMarkup`。假的 `slots.inject(name, cb)` 记录 `name` 并调用 `cb()` 取回清理函数；假的 `slots.register(decl, comp)` 记录声明并返回带 spy 的 `{ dispose }`。

| 编号 | 断言 |
|---|---|
| U1 | loader 的 `id === 'dsh-plugin-manmanbuy'` |
| U2 | 导出含 `inject`，且 `inject` 恰为 `['slots']`；导出 `apply` 为函数 |
| **U3** | `slots.inject` 恰被调用 1 次，槽位名 === `'plugins.bundle.config'` |
| **U4** | `slots.register` 恰被调用 1 次；声明深等于 `{ key: 'dsh-plugin-manmanbuy', name: 'plugins.bundle.config' }`（无 `order`、`label`、`id` 等多余键）；第二个参数是函数组件 |
| U5 | 把 `inject` 的回调再触发 3 次 → 累计仍只有 1 次注册（幂等） |
| U6 | 调用回调返回的清理函数 → `dispose` 恰被调用 1 次；再触发回调 → 累计 2 次注册（卸载后可重挂） |
| **U7** | U4 之外没有任何槽位注册：假上下文收到的 `inject` 名与 `register` 声明里都不含 `'sidebar.panellist'`、`'main'`；`src/client.tsx` 与 `lib/client.js` 全文也不含这两个字符串 |
| U8 | 卡片 · `alive` 夹具：`type="password"` 的输入框**恰好 2 个**（token、dev_id）；`<input` 元素**恰好 4 个**；有代理输入、探针间隔输入、「保存」按钮、「立即探测」按钮 |
| **U9** | 承 U8：不含 `<textarea`、`<svg`、`<canvas`；HTML 不含「搜索」「曲线」（无查询入口） |
| **U10** | `session.result='dead'`：状态条出现在**卡片顶部**（首个容器内、第一个 `<input` 之前），文案含「会话票已失效」与「填新票」 |
| U11 | token 未配置：状态条文案含「未配置」 |
| U12 | `alive`：状态条含「有效」；不出现「失效」 |
| U13 | `unknown`、已配置、且没有错误记录：含「尚未探测」 |
| U14 | 状态区夹具（`age_hours=566.1` 等）：渲染出票龄数值、「上次业务成功」、最近错误的 stage 文本、「requestLogin」 |
| U15 | 密码框没有 `value` 属性；token 未配置夹具下「立即探测」按钮为 `disabled` |
| U16 | token 已配置夹具：渲染出「••••」、长度「32」与更新时间 |
| U17 | 样式文本里不出现 `#RRGGBB`、`rgb(`、`rgba(` 形式的硬编码色值，除非它在 `var(…, 回退值)` 的回退位置（照 tennis 的写法允许带回退） |
| U18 | 全部渲染结果的 HTML 里不含夹具票 / 夹具 dev_id 明文 |
| U19 | 状态拉取中：含加载文案；状态拉取失败：含错误文案与「重试」 |
| U20 | 探测进行中：「立即探测」按钮为 `disabled` |
| **U21** | `unknown` 且 `last_error.stage='unexpected_response'`：**状态条元素本身**（不是整张卡的 HTML）为中性色，文案含「无法判定：上游响应形态异常」；**不含「尚未探测」与「有效」**（不得转绿，R-9.6、R-9.8；t14 复核 R2-2） |
| **U22** | `unknown` 且 `last_error.stage='network_error'`（最近一次探测 `result='error'`）：状态条元素本身为中性色，文案含「无法判定」与该 `stage`；**不含「尚未探测」**（§12.6「无法判定」的其它错误行；脚本自 t16 起已有，v1.7 回填） |

`smoke:client` 可选把各状态渲染成 `preview/index.html` 供人眼复核（该目录在 `.gitignore` 里）；`--no-preview` 只跑断言。

### 14.3 `smoke:live`（`scripts/smoke-live.mjs`，在线）

> v1.2：按仓库实际脚本回填。脚本的断言编号比 v1 细（`L0r`、`L2b`…），下表用「契约编号 → 脚本编号」对照。
>
> v1.3：下文的「无票分支」与「`unknown` 分支」是**待 t13 落地的要求**。t13 落地前，脚本仍会在无票时读旧凭证文件，也没有 `unknown` 分支。

用法：`node scripts/smoke-live.mjs [--keyword <词>] [--no-form-c]`。关键词默认 `iPhone`。

流程：

```
[0]  路由注册面检查（另开一个临时数据目录 + 假 post；不出网）
[1]  定位票——真实数据目录只读
       有票 → 只读复制进 mkdtemp 临时目录（0600）
       无票 → SKIPPED(token_missing)，exit 0
              不读旧凭证文件，不以 importFromHermes 触发导入（X-12）
[1b] 探一枪（最小搜索）
       → skipped（未配置）→ SKIPPED(token_missing)，exit 0
       → error（网络/解析）→ ERROR，exit 1（票的生死未知，不算 SKIPPED）
       → unknown（形态不符）→ UNDETERMINED，exit 1（同上：不是 SKIPPED，更不是 alive）
       → dead  → L1 SKIPPED + 死票断言 + form=B/C 观测 + L3 SKIPPED，exit 0
       → alive → [2] search → [3] trend → [4] prom 结构断言
```

| 契约编号 | 脚本编号 | 断言 |
|---|---|---|
| — | L0 | 找不到构建产物、`import` 失败、没有 `__test` 注入口 → exit 1 |
| — | （契约要求，脚本无独立编号） | **无票分支不读旧凭证**：不 import `lib/legacy-import.js`，不传 `importFromHermes: true`，不出现旧凭证路径字面量。v1.2 的 `L0a`（导入前后比对旧凭证文件）随该回落一并删除。复核方式见 X-12 |
| — | （待 t13 编号） | 探针 `unknown`（形态不符，R-9.6）→ 打印 `UNDETERMINED` 且 exit 1；不得落入票活分支 |
| **L6** | L0b | 真实数据目录全程零写入：`token.txt` / `dev_id.txt` / `state.json` / `engine.log` 四个文件的 size + mtime + mode + ino 前后不变 |
| — | L0r、L0r-2、L0r-3 | 路由注册面静态检查：恰为三条；无 search / trend / prom 路由且每条 `requestBody='buffered'`；`GET /status` 离网可读（0 个上游请求） |
| **L1** | L1 | 票死 → 打印 `SKIPPED(code=7700 …)` 且**退出码 0**（形态 A 时字面含 `SKIPPED(code=7700`） |
| **L2** | L2、L2b、L2c | `mmb_status` 如实报 `dead`，带可读的 `restrict_action` 或 `code`；`mmb_status` 自身 `status='ok'`，死体现在 `data.session.result` |
| — | L1b、L1b-2 | **form=B**：用真实票直打趋势端点，应为 `token_dead` + `form='B'` + `code=0`，不是普通业务错误 |
| — | L1c、L1c-2、L1c-3 | **form=C**：空票诊断，见下 |
| L3 | L3a–L3h | 票活 → 三条链路结构断言，退出码 0；**不断言任何具体价格数字或行数下限**（行情会变，数字断言会制造假失败） |
| L4 | （无独立编号） | 票活但某条链路结构不对 → 退出码 1，明细带脱敏后的 `text` 前 200 字 |
| L5 | `L3d` 的 `WARN` | 趋势 `not_found`（商品未收录）→ 记 `WARN`，不算失败 |
| L6 | `mask()` + L0b | 全程不打印 token / dev_id 明文；真实数据目录零写入（写入只发生在临时目录） |

L3 的细分：`L3a` search 信封 `status ∈ {ok, empty}`；`L3b` 行里有价格且标了口径 `list`；`L3c` 行里带商品链接；`L3d` trend 点列非空且每点带 `caliber`；`L3e` 五要素齐全；`L3f` trend 的 `text` 末尾有「口径说明」；`L3g` prom 到手价 `caliber='final'`；`L3h` prom 挂牌价 `caliber='list'`。search 0 行或没有可用链接时，相应子项记 `SKIPPED`。

「票死 → SKIPPED 且 exit 0」的理由：票的生死是外部状态，不是插件缺陷。把外部状态当构建失败，会让 CI 永远红；但静默通过又掩盖问题，所以必须大字打印并附带 `dead` 断言。

**`smoke:live` 的六条硬条件**（C-14.3L；它是 G-14.0b 的唯一例外。六条必须同时成立，**任一被打破即 blocker**，红线见 §16 X-12）

| 编号 | 约束 | 怎么查 |
|---|---|---|
| C-14.3L-a | **只读**：真实数据目录一个字节都不写 | L0b 前后比对 |
| C-14.3L-b | 票只落 **`mkdtemp` 临时目录**，文件 **0600** | 代码评审：写入只指向 `mkdtempSync` 返回的目录，且带 `mode: 0o600` 与 `chmodSync` |
| C-14.3L-c | **退出即删**：`process.on('exit')` 里整目录删除 | 代码评审 |
| C-14.3L-d | **不打印**：所有输出先过 `mask()`（已知密钥值 + 24 位以上连续字母数字串） | 代码评审；跑一次后扫描输出 |
| C-14.3L-e | **不装定时器**：`probeIntervalMin: 0`；探针与工具的落盘只发生在临时目录 | 代码评审 |
| C-14.3L-f | **不写仓库**：不写仓库里的任何文件 | 跑前后比对仓库文件 |

六条之外另有一条硬禁令（v1.3，不属于例外）：**不触碰旧凭证文件**。真实数据目录无票时一律 `SKIPPED(token_missing)`，不得读旧凭证文件，也不得以 `importFromHermes: true` 间接触发导入。旧凭证文件的读取只属于插件启动期那一次导入（§8.3），任何脚本都没有这个权限。

用空的 `DSH_HOME` 跑一次即可验证无票分支：应打印 `SKIPPED(token_missing)` 且 exit 0。

**form=C 的观测口径**（v1.2 写死）

形态 C（趋势端点 `code=0` + `msg="请先登录"`）是**空票**的服务端响应。插件在未配置票时根本不发请求（工具返回 `config_missing`，探针返回 `skipped`，0 个上游请求——见 H1、J9），所以**经工具或路由永远观察不到形态 C**。

- 契约里的识别逻辑用夹具覆盖，不联网（§14.1 的 B6）。
- 在线要看到真实响应，只能**绕过工具层**：用 `__test.endpoints(post, cfg, '', '')`，以空 `3rd_session` 与空 `c_mmbDevId` 直打一次趋势端点。脚本必须做到：
  - **C-14.3a** 在输出里明确标注「空票诊断」；
  - **C-14.3b** **不带任何真实凭证**：这一发的票与 dev_id 都是空串，与真实票无关；
  - **C-14.3c** 不落盘：端点直调不经探针与工具，不写 `state.json`，不改变真实票的会话结论；
  - **C-14.3d** 恰好 1 个请求，不重试；`--no-form-c` 可跳过；
  - **C-14.3e** 观察到形态 C 时记 `SKIPPED`，并断言 `error_code='not_logged_in'`（与失效票的 `session_invalid` 区分）；观察到别的响应记 FAIL。

> **`L1c-3` 已判假绿，待修**（v1.3，t8 复核后 captain 定性）。v1.2 时这条断言把条件写成了恒真的 `true`，**没有**验证 C-14.3c——与本项目要防的 566 小时假绿同源。复核时不要把修复前的 `L1c-3` 当作通过依据。
>
> 修复要求（t13 / R-8）：改成真断言——空票诊断前后，对**脚本实际使用的数据目录**（`cfg.dataDir`，即那个临时目录）比对文件集合与每个文件的 size / mtime / ino，均不变。真实数据目录已由 L0b 覆盖，不必重复；只比对真实数据目录证明不了「端点直调不落盘」，因为脚本本来就不往那里写。

### 14.4 `verify:install`（`scripts/verify-install.mjs`，离线）

用 stub 上下文真实 `import('../lib/index.js')` 并调 `apply`。

| 编号 | 断言 |
|---|---|
| V1 | `import` 成功；`name === 'dsh-plugin-manmanbuy'`；`inject` 含 `'tools'`；`Config` 已导出 |
| **V2** | stub `tools.register` 收到的工具名**恰为** `mmb_prom, mmb_search, mmb_status, mmb_token, mmb_trend`（排序后逐项相等，5 个，无多无少） |
| **V3** | 客户端：stub `window.__ModuleLoader__` 加载 `lib/client.js`，`apply` 后 `slots.inject` 恰 1 次且槽位名为 `plugins.bundle.config`，`slots.register` **恰 1 次**，声明深等于 `{ key: 'dsh-plugin-manmanbuy', name: 'plugins.bundle.config' }` → **单一 `plugins.bundle.config` 设置卡，无多余 slot、无侧栏入口** |
| **V4** | stub `connection.fetch.register` 收到的路由**恰为 §12.3 的 3 条**（`status` / `settings` / `probe`），每条 `requestBody === 'buffered'`；**不含** search / trend / prom 路由（注册面对应脚本 V4a–V4d；功能级断言 V4e–V4v 见下表） |
| **V5** | `dataDir()`（不传参、`DSH_HOME` 指向临时目录）=== `join(临时目录, 'data', 'dsh-plugin-manmanbuy')` |
| V6 | `apply` 传入的配置 `importFromHermes:false` + 临时 `dataDir` → 全程无异常；临时目录下**没有** `token.txt`（证明没有去读真实旧凭证） |
| V7 | `apply` 的 dispose 调用后，`setTimeout` 定时器被清（探针句柄数为 0） |
| V8 | `package.json` 的 `name`、`engines`、`dsh.capabilities`、`dsh.client`、`files`、`exports` 与 §3 逐项一致 |
| V9 | `cordis.patch.yml` 能被解析，含 `id: dsh-plugin-manmanbuy`，`config` 的键恰为 §4 的 9 个，且**没有任何键名含 `token`、`session`、`secret`、`dev_id`** |
| V10 | `lib/client.js` 以 `window.__ModuleLoader__.load(` 开头且只出现一次（未被重复包装） |

每条 V 断言在脚本里拆成子断言：V1a–V1c、V3a–V3f、V4a–V4v、V5 / V5b、V6a–V6c、V8a–V8f、V9a–V9c。

**V4 的功能级断言**（v1.2 回填；假 `post` + 临时数据目录，零网络。归属说明见 §14.5）

| 编号 | 调用 | 期望 |
|---|---|---|
| V4a–V4d | 读注册声明 | 路径恰为三条；无 search / trend / prom；每条 `requestBody='buffered'`；方法是 `GET /status`、`POST /settings`、`POST /probe` |
| V4e–V4h | `GET /status`（未配置票） | HTTP 200 + 信封；0 个上游请求；`Cache-Control: no-store`；`token.configured=false`（不静默） |
| V4i | `GET /status?probe=1` | HTTP 200 且上游调用数不变（读状态与出网是两件事） |
| V4j–V4o | `POST /settings`（票 + dev_id + proxy + 探针间隔） | HTTP 200；响应不含票与 dev_id 明文；`token.txt` 为 0600；`proxy` 与 `probeIntervalMin` 写进 `settings.json`；提交票后恰 1 次最小搜索；信封 `status='ok'` 且 `probe.result='dead'`（死票下写入仍成功，不假装活票） |
| V4p | `GET /status`（已写入死票） | `session.result='dead'`，带 `code` 或 `restrict_action` |
| V4q–V4v | `POST /probe`（死票） | HTTP 200；`status='error'` + `stage='token_dead'`；不得被判为 `ok`；`data.result='dead'` 且带 `code=7700` 或 `restrict_action`；恰 1 次上游调用；打的是 `queryMiniPrograms`，**不是** `index_json.ashx` |

### 14.5 路由断言的归属（v1.2）

| 层次 | 放在哪 | 传输 | 做什么 |
|---|---|---|---|
| 注册面静态检查（在线脚本里） | `smoke:live` 的 L0r / L0r-2 / L0r-3 | 假 `post`，不出网 | 只看注册了几条、是哪几条、`requestBody` 是否声明，外加一次离网的 `GET /status` |
| 功能级断言 | `verify:install` 的 V4e–V4v | 假 `post`，临时数据目录 | 真调三条路由的 `fetch`，断言状态码、信封、落盘结果、出网次数 |
| 功能级断言（第二处） | `smoke:core` 的 J6–J10 | 假 `post`，临时数据目录 | 同上；另外覆盖了 V4 没覆盖的三种情形：未配置凭证、活票、只改间隔 |

- **O-14.5a** 路由的**功能级断言不放进 `smoke:live`**。live 的 L6 约束是「真实数据目录零写入、出网请求可数」；而 `POST /probe` 按设计会写 `state.json` / `engine.log` 并打出网请求，`POST /settings` 还会落票。把功能断言放进 live 会与它自己的约束自相矛盾。
- **O-14.5b** `smoke:live` 不真调 `POST /settings` 与 `POST /probe`，只调一次离网的 `GET /status`。
- **O-14.5c** V4 与 J6–J10 是互补而非各写一套：它们断言的是同一批契约条款（§12.3 的 U-12.3a / e / f / g / h、§10.5、§10.6）。

**实现里出现、契约 §12 与 §7、§9 还没写明的三个细节**（v1.2 只在 §14 如实记录；是否补进对应章节由 captain 定，本版不动那几章）

| 编号 | 细节 | 现状 |
|---|---|---|
| D-14.5a | `POST /probe` 在未配置凭证时返回 HTTP 200 + `stage='not_configured'` + `data.result='skipped'`（J9） | §12.3 只写了「入参非法 → 400；其余一律 200」。路由用 `not_configured`、工具用 `config_missing`，两套词指同一件事 |
| D-14.5b | 死票诊断对象多了一个 `error_code`：形态 A/B 为 `session_invalid`，形态 C 为 `not_logged_in` | §7.5 的 `data` 没有列这个字段 |
| D-14.5c | `probeNow` 的 `result` 有第四个值 `skipped`（未配置） | §9.1 的 R-9.4 现列 `alive` / `dead` / `unknown` / `error` 四态（v1.3）；`skipped` 仍只在 §9.2 以文字出现，没有正式定名 |

---

## 15. 装机与回滚（`scripts/install-profile.mjs`）

### 15.1 事实前提

- web profile 目录：`$DSH_HOME/profiles/web`（本机 `/root/.dsh/profiles/web`），`DSH_HOME` 未设时为 `~/.dsh`。
- 由 **pnpm** 管理（F-5）。
- 加载 = `dependencies` 有包 **且** `dsh.profile.bundles` 有包名（F-6）。
- 开发期用 `link:` 指向仓库（tennis 的现状：`"dsh-plugin-tennis": "link:/root/github/repos/dsh-plugin-tennis"`）。〔V〕
- 插件自带的 `cordis.patch.yml` 经 bundle 并入 profile 树，**不需要**手改 profile 的 `cordis.patch.yml`。

### 15.2 脚本行为

用法：`node scripts/install-profile.mjs [--dry-run] [--profile web] [--repo <path>]`，以及 `node scripts/install-profile.mjs --rollback <stamp>`。

正常流程：

| 步骤 | 动作 | 失败处理 |
|---|---|---|
| 1 | 定位 profile 目录；校验 `package.json` 可解析、`dsh.profile.bundles` 是数组 | 退出 2，不写任何东西 |
| 2 | 校验仓库已构建（`lib/index.js` 与 `lib/client.js` 都在） | 退出 2，提示先 `npm run build` |
| 3 | 幂等检查：`dependencies` 与 `bundles` 里都已有该包 → 打印「已安装」后退出 0 | — |
| 4 | `--dry-run` → 打印将要做的改动（新增的两行、备份文件名、将要执行的安装命令）后退出 0，**零写入** | — |
| 5 | 备份：`cp package.json package.json.bak-<stamp>-manmanbuy`；`pnpm-lock.yaml` 存在时同样备份 | 备份失败 → 退出 3，不继续 |
| 6 | 写 `package.json`：`dependencies` 增加 `"dsh-plugin-manmanbuy": "link:<仓库绝对路径>"`；`dsh.profile.bundles` 末尾追加 `"dsh-plugin-manmanbuy"`。写完立即重新解析，核对**其余键值与备份完全相同** | 核对不符 → 用备份覆盖回去，退出 4 |
| 7 | 在 profile 目录执行 `pnpm install`（不走 `pnpm add`：它会把整个文件重新格式化） | 失败 → 执行回滚，退出 5 |
| 8 | 校验 `node_modules/dsh-plugin-manmanbuy` 解析后指向仓库路径 | 不符 → 执行回滚，退出 6 |
| 9 | 打印：已安装、备份文件名、**完整的回滚命令**、以及「需重启 `dsh web` 生效」 | — |

`<stamp>` = `YYYYMMDD_HHMMSS`，与 profile 目录里既有备份的命名习惯一致。

硬规则：

- **N-15a** **不自动重启宿主。** 只打印提示，由用户择时重启。
- **N-15b** **不用 `npm install`**（F-5）。
- **N-15c** 写 `package.json` 用原子写，保持原有缩进风格。
- **N-15d** 不碰 profile 的 `cordis.patch.yml`。
- **N-15e** 每一步失败都要把 profile 恢复到步骤 5 之前的状态再退出。

### 15.3 回滚

`--rollback <stamp>`（或照安装结束时打印的命令手工执行）：

```
1. cp package.json.bak-<stamp>-manmanbuy package.json
2. pnpm-lock.yaml.bak-<stamp>-manmanbuy 存在 → 覆盖回去
3. 在 profile 目录执行 pnpm install
4. 打印：已回滚；重启 dsh web 后生效
```

- **N-15f** 回滚**不删**数据目录：token 与 dev_id 是机器资产，重装时直接可用。确需清空由用户手工删除。
- **N-15g** 回滚前若指定 stamp 的备份不存在 → 退出 2，什么都不做。

### 15.4 装机后人工确认

| 编号 | 动作 | 期望 |
|---|---|---|
| M1 | 重启 `dsh web`，到 `plugins.bundle.config` 槽位所在处（与 zhihu / xhs 设置卡同一位置）打开本插件 | 出现「慢慢买」设置卡；左侧栏**没有**「慢慢买」入口 |
| M2 | `dsh --profile web --dump-config`，查找 `id: dsh-plugin-manmanbuy` | 出现该条目，`config` 为 §4 默认值 |
| M3 | 会话里调用 `mmb_status` | 票未配置或已失效时 `text` 直说；不出现任何票明文 |
| M4 | 查看设置卡的状态区；点一次「立即探测」 | 有票龄、上次业务成功、最近错误、探针结果四行；探测后结果刷新 |
| M5 | 查看数据目录 | `token.txt` / `dev_id.txt` 为 0600 普通文件（首次启动已导入）或不存在 |

---

## 16. 安全红线（复核 t8 的逐条依据）

| 编号 | 红线 | 怎么查 |
|---|---|---|
| **X-1** | 仓库、文档、日志、构建产物里**没有任何真实 session / dev_id** | 全仓 grep 现有票的值；应为 0 命中 |
| **X-2** | 运行期对旧凭证路径的读取只存在于 `src/legacy-import.ts` 一个函数 | `grep -rn "\.hermes" src/ scripts/` 只命中该文件（`docs/` 里的提及是规范说明，不算运行期引用） |
| **X-3** | `token.txt` / `dev_id.txt` 是数据目录下的 0600 普通文件，不是软链 | `ls -la` + `readlink`；G1、G9 |
| **X-4** | 对 Hermes 任何文件零写入 | G10；代码评审确认只有 `readFile` 与 `stat` |
| **X-5** | 写票不回显 | G12、G14、U15、U16、U18、L6 |
| **X-6** | 探针打的是业务端点，死票必报 `dead` | C1–C5 |
| **X-7** | 口径显式标注、不偷偷合并 | D5、D7、E2（口径只存在于工具输出，§12.2f） |
| **X-8** | 票失效在设置卡与 `mmb_status` 两处都显式可见 | C2、U10、U11、L2 |
| **X-11** | 前端只有一个 `plugins.bundle.config` 设置卡，没有侧栏页面与查询入口 | U3、U4、U7、U9；V3、V4 |
| **X-12** | `smoke:live` 读真实凭证的六条硬条件（C-14.3L-a～f）：只读、票只落 `mkdtemp` 且 0600、退出即删、不打印、不装定时器、不写仓库。**任一被打破即 blocker**。它是 G-14.0b 的**唯一例外**（仅限读真实数据目录里的 `token.txt` / `dev_id.txt`），不适用于任何其他脚本。对旧凭证文件**没有**例外：无票一律 `SKIPPED(token_missing)`，不得以任何形式读旧凭证 | L0b；修复后的 L1c-3；代码评审（`process.on('exit')` 删临时目录、`mask()`、`probeIntervalMin: 0`、没有指向仓库或真实目录的写调用）；`grep -n "importFromHermes\|legacy-import" scripts/smoke-live.mjs` 只允许命中 `importFromHermes: false`；用空的 `DSH_HOME` 跑一次应 `SKIPPED(token_missing)` + exit 0 |
| **X-13** | 探针与业务调用只在拿到**正向证据**时才判 `alive`；形态不符一律 `unknown` 并**撤回先前的 `alive`**，不得转绿；业务 empty 不作证据、不改动既有结论（R-9.6～R-9.8）。**trend 行是登记在册的例外**：正文不是对象按 `api_error` 处理、不撤回（K-19c，§19） | C4；N1–N8；U21；trend 两格无脚本断言，见 §17 对应行与 §19；在线实测正文为 `null` / `{}` / 杂项端点形态时状态条不转绿 |
| **X-9** | 配置面零密钥字段 | V9 |
| **X-10** | 不发 `isHistoryLink` 作为任何工具或探针的请求 | C4；`grep -n "isHistoryLink" src/` 只命中 `endpoints.ts` 的 `misc` 与注释 |

---

## 17. 验收对照

| 契约条款 | 验收动作 |
|---|---|
| §3 包约定 | V8 |
| §4 配置面、零密钥、`timeoutMs` 回落 | V9；H7 |
| §5 出网层、代理不悄悄直连 | C6；F5；代码评审：`fetch(`/`request(` 只在 `http.ts` |
| §6.1 公共参数 10 个 | F1–F4 |
| §6.2–6.4 三端点 | E1–E5；D7–D9；I5–I7；L3 |
| §6.5 杂项端点不暴露、不作探针 | C4；V2 |
| §7.2 JSONP 剥壳 | A1–A6 |
| §7.3 四位置 + 形态 B/C 识别 | B1–B8；C1 |
| §8.1–8.2 存储 0600 普通文件、原子写 | G1、G9、G13；M5 |
| §8.3–8.5 一次性只读导入 | G1–G3、G7、G8、G10 |
| §8.6 路径引用纪律 | X-2；代码评审 |
| §8.7 只写不打印 | G12、G14；U15、U16、U18；L6 |
| §9 探针打业务端点、判活四态、失败不静默 | C1–C6；I1、I8；**N1–N8**；V7 |
| §16 X-12 `smoke:live` 六条硬条件 | L0b；修复后的 L1c-3；静态检查；空 `DSH_HOME` 运行 |
| §16 X-13 判活需正向证据、撤回、empty 不作证据 | N1–N8；U21 |
| §9 R-9.7 **trend 行两格**（K-19b / K-19c，§19） | **无脚本断言**：本轮裁决不再修，未补用例。以 t17 第三轮复核的人工实测为准：`code=1` + 空 `single` → `not_found`，先前 `dead` 仍 `dead`；正文 `null` / `[]` / 字符串 → `api_error`，先前 `alive` 仍 `alive`。代码锚点：`endpoints.ts` 的 `trend()` 里 `asRecord(body) ?? {}`；`tools.ts` 的 `doTrend` 捕获 `not_found` 后直接回信封 |
| §10 五工具入参出参与错误码 | B–I 全组；V2 |
| §11 口径标注 | D5、D7、E2 |
| §12 单一 `plugins.bundle.config` 设置卡 + 无多余 slot（§12.1、§12.2） | **U3–U9**；**V3**；M1 |
| §12 三条路由（status / settings / probe） | **V4** |
| §12 设置卡字段、状态区、状态条 | U8、U10–U20；M4 |
| §14 脚本齐全 | `npm run` 八条命令全部存在且退出码符合；`smoke` 恰为 `smoke:core && smoke:client` |
| §14.5 路由断言归属 | `smoke:live` 只有 L0r 系；V4e–V4v 与 J6–J10 通过 |
| §15 装机与回滚 | `install-profile.mjs --dry-run` 零写入；装后再回滚，profile 与备份逐字节一致 |

---

## 18. 开放问题（须 captain / owner 知悉）

| 编号 | 问题 | 当前处理 | 怎么闭环 |
|---|---|---|---|
| Q-1 | **F-1**：任务书写「11 个公共参数」，实际 10 个 | 本契约按 10 个写 | captain 确认后同步修 t4 任务书与 Hermes SKILL.md 的措辞（后者不在本团队范围，仅告知） |
| Q-2 | **F-5 / F-6**：t6 写「`npm install`」且只提了依赖 | 本契约改为 pnpm，并要求同时写 `bundles` | captain 确认；t6 按本契约执行 |
| Q-3 | 搜索 / 趋势 / 到手价的成功响应形态本次未能复现（票死） | 按 Hermes 源码移植 | 票活后跑 `smoke:live`；结构不符即报 captain |
| Q-4 | 服务端是否校验 `User-Agent` / `Referer` 未知 | 照搬 Hermes 的那组值 | 不主动验证；除非出现「带对票却 403/非 JSON」 |
| Q-5 | 趋势点的 `label` 实际文案未见过，§11 L-3 的三条关键词规则可能大面积落到 `unknown` | 保守：不放宽 | 票活后取一条真实序列，按实际文案在契约里补规则（登记修订），**不**在实现里自行加规则 |
| Q-6 | 搜索行原始体积未知，§10.2 默认投影是否必要待定 | 默认投影 + `include_raw` | 票活后量一次行体积；若很小可改默认带 `raw` |
| Q-7 | `dev_id` 是否参与服务端校验未知（本次「真票 + 假 dev_id」的实验因票本身已死而无结论） | 缺 dev_id 即 `config_missing`，不做乐观放行 | 票活后做一次对照 |
| Q-8 | `orderby` 除 `"MR"` 外的合法取值未知 | 只允许 `MR` | 需要时抓包补充 |
| Q-9 | 表单编码差异：Hermes 用 Python `urlencode`（`*` 与 `~` 不转义），本契约规定用 WHATWG 语义（两者都转义） | 关键词或链接含这两个字符时服务端解码结果可能不同 | 票活后用含 `~` 与 `*` 的关键词各打一次对照；若服务端解码异常，在 `http.ts` 里对这两个字符做定点不转义，并在契约登记修订 |
| Q-10 | `dsh --profile web --dump-config` 是否适用于当前宿主版本未验证 | M2 列为人工确认项 | 装机时实跑 |
| Q-11 | 现有票已死。首次导入会导入一张**死票**，用户仍需换票 | 属预期；导入的意义是 dev_id 一并带过来，用户只需填新票 | t9 的交付说明里写明 |
| Q-12 | R-9.6「预期成功形态」里，search 的 `searchData` 是数组这一点取自 Hermes 源码〔H：源码〕，票死后未能实测（t8 复核 R-2 要求 architect 定夺并登记于此） | 保守收紧：拿不准就记 `unknown`，绝不假绿。代价是成功形态假设若错，活票也会显示「无法判定」而不是「有效」 | 票活后跑 `smoke:live`：探针若报 `unexpected_response`，说明成功形态假设错了，按真实响应修正 R-9.4 / R-9.7 并登记修订 |

---

## 19. 已知取舍（供 README「已知限制」直接引用）

这里登记的是**已经裁决、不再修**的行为，不是缺陷，也不是开放问题（开放问题在 §18）。复核时以本章为准。

| 编号 | 取舍 | 与什么不同 | 理由 | 残余暴露（如实） | 依据 |
|---|---|---|---|---|---|
| **K-19a** | prom2 的业务 empty（`{}`、`{"code":null,"obj":{}}`）**不作会话证据**：不记 `alive`，也不改动既有结论（R-9.8） | search 的 0 行、prom2 的 `code=1000` + 空 `obj` 都记 `alive` | 到手价接口缺 `obj` 意思是「该商品未收录 / 无优惠」，与票的死活无关 | 既无 `code` 又无 `obj` 的任意 JSON 对象（如网关页）打到 prom2 时，不会撤回先前的 `alive`。兜底：`mmb_prom` 的搜索步先跑，下一次探针也会撤回 | v1.4，t14 复核 R2-3 与 captain 裁决 |
| **K-19b** | trend 的 `code=1` + 空 `single` → `not_found`，**不记 `alive`**，也不改动既有结论 | prom2 的 `code=1000` + 空 `obj`：工具同样返回 `empty`，但**记 `alive`** | 不以空曲线作为活票证据（保守） | 没有假绿风险，只是少一条活票证据；证明票活靠探针与 search | v1.5，t17 复核 R3-1 第 2 点；用户 2026-11-30「按现状收口」裁决，captain 执行 |
| **K-19c** | trend 正文不是对象（`null` / `[]` / 字符串）→ 按 `api_error` 处理，**不撤回**既有会话结论 | search 与 prom2 的形态不符 → `unknown` + `unexpected_response`，会撤回先前的 `alive` | captain 给出的理由：不拿未知形态去污染已有的死票结论 | 需要说清一点：search / prom2 的撤回本来也**不覆盖 `dead`**（R-9.5），所以这一格与另两行的实际差别只有一条——**先前的 `alive` 不会被撤回**。票活过一次之后 trend 端点回非对象，会话结论仍是 `alive`、状态条仍是绿色，直到下一次探针或 search / prom2 调用撤回它。它不会新增 `alive` | 同上 |

给 README 的一句话版本：

> 探针与搜索、到手价接口遇到「形态不符」的响应时，会把之前的「有效」撤回为「无法判定」。历史曲线接口例外：响应不是对象时按业务错误处理，不改动已有的会话结论；返回空曲线时也不计为活票证据。

---

## 修订记录

| 版本 | 日期 | 说明 |
|---|---|---|
| v1.7 | 2026-11-30 | **回填 §14.1 的 N→Q 断言编号对照 + 补 U22**，依据 t21 报告与脚本停顿点 t20。N1–N8 与脚本 Q 组逐条对齐并写明对不上之处；§14.2 补 U22（`network_error` 的无法判定文案）；去掉表头「待回填」。只动 §14.1、§14.2 与变更记录，基线数字未改。详见文件开头变更记录 |
| v1.6 | 2026-11-30 | **修 R-9.7 prom2 行的过时类比 + 刷新 §14 基线快照**，依据 t9 交付时的请知悉 ①与 engineer 在 t20 报的契约残留。prom2 行去掉「与 trend 的 not_found 同理」，改为与 §19 K-19b 一致；§14 快照刷新为 `smoke:core` 294 / `smoke:client` 35 / `verify:install` 48/48 / `smoke:live` 11 PASS 4 SKIP（22:46 实测），旧的 216 / 31 / 48 标注为已过时。数据面 §2～§5 未动。详见文件开头变更记录 |
| v1.5 | 2026-11-30 | **trend 两格按现状收口 + N7 措辞 + 已知取舍登记**，依据 t17 复核的 R3-1、用户 2026-11-30「按现状收口」裁决与 captain 执行。R-9.7 的 trend 行改为与实现一致：`code=1` + 空 `single` → `not_found`、不记 `alive`（K-19b）；正文不是对象 → `api_error`、不撤回（K-19c）。新增 §19 已知取舍；R-9.6、R-9.8、X-13、§17 同步；N7 只测「先前 `alive`」并注明原因。这两格没有脚本断言。数据面 §2～§5 未动。详见文件开头变更记录 |
| v1.4 | 2026-11-30 | **prom2 的业务 empty 与形态不符划清界限 + 撤回口径写死 + 状态条文案**，依据 t14 复核的 R2-1 / R2-3 与 captain 裁决。R-9.7 改为三列（记 alive / 业务 empty / 形态不符），prom2 的 `{}` 与 `code=null+obj={}` 归业务 empty；新增 R-9.8 四种处置（业务 empty 不作证据、不影响会话结论；`unknown` + `unexpected_response` 必须撤回先前的 `alive`，`dead` 不覆盖）；§12.6 状态条文案与 U21 断言范围收紧；N 组补到 N8。数据面 §2～§5 未动。详见文件开头变更记录 |
| v1.3 | 2026-11-30 | **§16 新增 X-12 与 X-13 + 探针判活收紧 + 删除 `smoke:live` 的旧凭证回落**，依据 t8 复核的 R-1 / R-2 / R-4 与本轮裁决。X-12 把 `smoke:live` 的六条凭证纪律定为红线（任一被打破即 blocker，它是 G-14.0b 的唯一例外）；`smoke:live` 无票一律 SKIP，不再读旧凭证文件，G-14.0b/c 的例外相应收窄；R-9.4 探针判活改为需要正向证据，形态不符记 `unknown` + `unexpected_response`（新增 R-9.6、R-9.7 与 N1–N4）；`L1c-3` 由「已知缺口」改判为假绿、待修；Q-12 登记「预期成功形态未实测」。数据面 §2～§5 未动。详见文件开头变更记录 |
| v1.2 | 2026-11-30 | **§14 回填到与仓库一致**，依据 t6 实测与 t11 路由收窄： |脚本清单六条→八条（`npm run smoke` 聚合别名、`build:server`、`build` 实际命令）；新增 §14.5 路由断言归属（V4e–V4v 与 J6–J10 做功能级断言，`smoke:live` 只做 L0r 注册面检查）；§14.3 补 form=C 空票诊断口径与 live 的六条凭证纪律；§14.1 补 J 组与 G14；§14.4 补 V4 功能级断言表；G-14.0e 阈值 32→24 位；G-14.0b/c 为 `smoke:live` 开例外。数据面 §2～§5 与 §12 未动 |
| v1.1 | 2026-11-30 | **UI 收窄为单一设置卡**，依据用户 2026-11-30 要求：取消左侧栏页面与前端查询面板，只保留一个 `plugins.bundle.config` 设置卡；路由收为 3 条；查询只经三个工具。数据面 §2～§5 未动。详见文件开头变更记录 |
| v1 | 2026-11-30 | 初版。基于 Hermes 客户端源码逐行核对 + 10 次真实端点只读实测 + tennis/steam-price 在产代码；提出 F-1～F-8 八项事实修正与 Q-1～Q-11 十一项开放问题 |
