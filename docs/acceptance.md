# 验收汇总（dsh-plugin-manmanbuy）

> 本文件回答一个问题：**这个交付物凭什么算验收通过，证据在哪。**
> 逐任务的「对象 / 验收 / 命令 / 结论」见 §2；最终基线见 §1；人工确认项与已裁决的取舍见 §3 / §4。
> 契约以 [`docs/contract.md`](contract.md) **v1.5** 为准；命令级证据与关键输出见
> [`docs/verification.md`](verification.md)。

- 交付版本：`dsh-plugin-manmanbuy@0.1.0`（`package.json` version `0.1.0`）
- 交付时间：2026-11-30（t9 收尾；最后一版代码含 t13 / t16 / t20 的修复）
- 仓库：`/root/github/repos/dsh-plugin-manmanbuy`
- 装机：web profile `/root/.dsh/profiles/web`，`link:` 指向本仓库，stamp `20261130_213332`
- 票状态：**已失效**（search/prom2 `code=7700`、trend `code=0` + `msg="token失效"`）。填一张新票即用，不需要重装。

---

## 1. 最终基线（以最后一次全绿为准）

最后一次全量复跑：**2026-11-30 22:32–22:45（+08:00）**，在 t13 / t16 / t20 全部落地之后。

| # | 命令（仓库根目录） | 退出码 | 断言结果 | 证据 |
|---|---|---|---|---|
| 1 | `npm run build` | 0 | `Successfully wrapped lib/client.js` / `[build] 完成` | `/tmp/t9-evidence/build.log`、[verification §1](verification.md) |
| 2 | `npm run smoke:core` | 0 | **294 PASS / 0 FAIL** | `/tmp/t9-evidence/smoke-core.log`、[verification §2](verification.md) |
| 3 | `npm run smoke:client` | 0 | **35 / 35 通过** | `/tmp/t9-evidence/smoke-client.log` |
| 4 | `npm run smoke`（聚合别名） | 0 | 294 + 35，两条子命令均 exit 0 | `/tmp/t9-evidence/smoke.log` |
| 5 | `npm run verify:install` | 0 | **48 / 48 通过**（V1–V10，含 V4p–V4v 路由功能级断言） | `/tmp/t9-evidence/verify-install.log`、[verification §7](verification.md) |
| 6 | `npm run smoke:live` | 0 | **11 PASS / 4 SKIP / 0 FAIL**（票死：form=A `code=7700` / form=B `code=0` / form=C `not_logged_in`） | `/tmp/t9-evidence/smoke-live.log`、[verification §3](verification.md) |
| 7 | `DSH_HOME=/tmp/t9-no-ticket-home npm run smoke:live` | 0 | `SKIPPED(token_missing)`，不读旧凭证、不写真实目录 | [verification §3.2](verification.md) |
| 8 | `npm pack --dry-run` | 0 | **30 files / 70.0 kB**（27 个 `lib/` + `cordis.patch.yml` + `package.json` + `README.md`） | `/tmp/t9-evidence/pack-dryrun.log`、[verification §4](verification.md) |
| 9 | `npm run install:profile -- --dry-run` | 0 | 幂等：`已安装（两处都有包名）：不做任何改动`；link 解析通过 | [verification §5/§12](verification.md) |

基线口径：**离线 294 + 35、verify:install 48/48、live 11 PASS / 4 SKIP**。旧版本曾出现过更小的计数
（判活收紧之前的实现、以及 guard 尚未落地的轮次），那些数字已作废，不在本仓库任何交付文档里保留。

> 一处例外说明：`docs/contract.md` §14 里有一条带时间戳的现场记录（t12 回填时写的），那是当时的快照而不是基线；
> 它由契约 owner 维护，本轮没有改动。任何与本表不一致的计数，**以本表为准**。

4 个 SKIP 都是**外部状态**，不是失败：票已死，所以 L1（search 探针结构）、L1b（trend 活票结构）、
L1c（空票另两形态）、L3（三链路结构断言）按设计跳过。票活后重跑 `npm run smoke:live` 会自动转成断言。

---

## 2. 逐任务验收

编号沿用团队任务图（t2 / t3 / t7 不存在）。「结论」一列是对**该任务自身的交付**下判断，
不代替复核：复核结论在「类型=review」的行里单独写。

| 任务 | 类型 | 对象 | 验收（命令 / 断言） | 结论 |
|---|---|---|---|---|
| **t1** | work（契约） | `docs/contract.md` v1：4 端点 + 公共参数 + JSONP 剥壳 + 失效识别 + token 一次性导入 + 探针口径 + 5 工具面 + 脚本清单 + 装机回滚 + 安全红线 + 开放问题 | 9 项任务要点逐条落章；真实端点只读实测（票值仅内存、输出打码、零文件写入）；假绿已复核（Hermes 探活 566 h 仍记 OK，同票 6 小时后业务端点全死） | **完成**。三项与任务书不同的事实（F-1 公共参数 10 个；F-3 trend 死票 `code=0` 不是 7700；F-2 顶层无 `restrict`）当场固化，未按错的任务书写 |
| **t4** | implementation | 服务端数据面：14 个 `src/` 模块 + `cordis.patch.yml` + `scripts/build.mjs` + `scripts/smoke-core.mjs` | `npm run build`、`npm run smoke:core`（交付时的断言条数以 §1 的 294 为准；后续由 t11 / t13 / t16 扩充） | **完成**。公共参数按契约 10 个；死票三形态（7700 / `token失效` / `请先登录`）识别落地；真实端点复核用插件自己的只读导入路径 |
| **t5** | implementation | 客户端：**单一** `plugins.bundle.config` 设置卡（v1.1 收窄后重写） | `npm run smoke:client`（SSR 渲染 + 断言）、`verify:install` V3/V10 | **完成**。整包只有一次 `slots.register`、没有侧栏页/第二个 slot/查询入口；四输入 + 两按钮 + 状态条/状态区；颜色全走主题 token |
| **t6** | verification | 打包装机与烟测：离线全绿 + 在线 SKIPPED 如实 + `pnpm link` 装机与回滚往返 | `build` / `smoke` / `smoke:live` / `pack --dry-run` / `verify:install` / `install-profile`（含真实回滚） | **完成**。五条命令顺序复跑 EXIT=0；装机双写 + 带戳备份 + link 解析；真实回滚后 `package.json`/`pnpm-lock.yaml` 与备份逐字节一致。其计数已被 t9 复核刷新（§1） |
| **t8** | review | 第一轮独立复核（契约符合性 / 无 Hermes 运行时依赖 / 密钥纪律 / 票死报死 / 口径不混） | 四条红线 + 8 条 finding | **needs_revision**。3 条红线过；必修 R-1（`api_error` 未对上游 `msg` 打码，违反 P-8.7d）→ 由 t13 关闭（R-1 三处 + `failFrom` 兜底） |
| **t10** | work（契约） | `docs/contract.md` v1.1：页签章节改写为单一设置卡 + 路由收 3 条 | 与 zhihu/xhs 注册写法逐行比对；数据面 §2–§5 逐字节未动 | **完成**。UX 收窄（用户 2026-11-30 要求）落到契约，后续 t5/t11 按此实现 |
| **t11** | repair | 路由收窄：5 条 → 恰好 3 条（`status` / `settings` / `probe`） | `verify:install` V4 / V4p–V4v；`smoke:core` J 组；`smoke:live` L0r | **完成**。`/status` 忽略 `probe` 参数（0 出网）；`/probe` 与 `mmb_token check` 同一实现；页面代理路由零残留 |
| **t12** | work（契约） | `docs/contract.md` v1.2：§14 按仓库实际回填（8 条脚本、脚本断言对照、路由断言归属、form=C 口径） | 契约切片逐字节比对（数据面与 §12 未动）；脚本清单与 `package.json` 逐条对齐 | **完成**。补 §14.5 路由断言归属（`verify:install` + `smoke:core` 两处）与 `smoke:live` 六条凭证纪律 |
| **t13** | repair | 第二轮修复：上游 message 打码、探针/业务形态守卫、保存提示配色、`/settings` 零半写、运行期软链拒绝 | `smoke:core` 扩到含 J6–J10 / Q 组 / R 组 / S 组 / G14；`smoke:client` U21 | **完成**。R-1 / R-3 / R-6 / R-7 / R-8 关闭；R-2 做了一半 → t14 追责 |
| **t14** | review | 第二轮独立复核 | 逐条核对 t8 的 8 条 + 契约 v1.3 | **needs_revision**。7 条关闭；必修 R2-1（`unknown` 未把先前 `alive` 撤回为 `unknown`，落在「不得转绿」红线上）+ R2-2 / R2-3 → 由 t16 关闭 |
| **t15** | work（契约） | `docs/contract.md` v1.3：§16 X-12 凭证例外红线、探针判活四态、L1c-3 假绿定性 | 数据面 §2–§5 逐字节未动；新增 X-12 / X-13 / Q-12 | **完成**。`smoke:live` 无票一律 `SKIPPED(token_missing)`、不读旧凭证；判活改成「要正向证据」 |
| **t16** | repair | 第三轮修复：`unknown` 撤回 `alive`、状态条「无法判定」、prom2 empty 与形态不符分界 | `smoke:core` Q10 / Q11；`smoke:client` U21 / U22 / S1a-b；`verify:install` | **完成**。R2-1 / R2-2 / R2-3 关闭；L1c-3 由恒真改为真实断言（零落盘 + 恰 1 请求） |
| **t17** | review | 第三轮独立复核 | 契约 v1.4 的 R-9.7 三端点 × 三列表逐格核对 | **needs_revision（已裁决收口，不修）**。只剩 R3-1：trend 行两格与实现不符。用户 2026-11-30 裁决「**按现状收口**」→ t19 把实现行为写进契约 §19（K-19b / K-19c），不再要求改代码；残余暴露已在 §4 与 README §6 写明 |
| **t18** | work（契约） | `docs/contract.md` v1.4：prom2 empty 与形态不符划界、`unknown` 撤回 `alive`、状态条文案 | R-9.7 三列表、R-9.8 四种处置、N1–N8、U21 断言范围收紧 | **完成**。逐格写死，不留灰色地带 |
| **t19** | work（契约） | `docs/contract.md` v1.5：trend 两格按现状收口 + §19 已知取舍 | 数据面 §2–§5 未动；R-9.6 / R-9.8 / X-13 / §17 同步 | **完成**。K-19b（`code=1` + 空 `single` → `not_found` 不记 `alive`）、K-19c（正文非对象 → `api_error` 不撤回）成为**登记在册的取舍**，README「已知限制」直接引用 |
| **t20** | repair（注释） | `src/tools.ts` 一处过时注释（prom2 与 trend 的 `not_found` 不再同理） | diff 仅 6 条注释行；去注释后全文与改动前逐字节一致 | **完成**。行为零漂移 |
| **t9** | integration（本任务） | 收尾交付：README（七节）、`docs/acceptance.md`、`docs/verification.md` 计数刷新、`package.json` 0.1.0 收敛、`.gitignore`、临时文件清理 | 见 §1 九条命令 + §5 检查清单 | **完成**。见 §5 |

---

## 3. 人工确认项（离线断言覆盖不到的部分）

离线已经断言：客户端只注册 1 个 `plugins.bundle.config`、没有第二个 slot / 侧栏页（`smoke:client` U3/U4/U7、
`verify:install` V3）、恰好 3 条路由（L0r / V4）、状态条 6 种文案（U13/U21/U22）。**但「卡片在宿主里渲染到哪一格」只能人看**：

| 编号 | 动作 | 期望 | 状态 |
|---|---|---|---|
| **M1** | 重启 `dsh web`，到 `plugins.bundle.config` 槽位（与 zhihu / xhs 设置卡同一位置）打开本插件 | 出现「慢慢买」设置卡；左侧栏**没有**入口 | ☐ 待人工 |
| M2 | `dsh --profile web --dump-config`，查 `id: dsh-plugin-manmanbuy` | 出现该条目，`config` 为契约 §4 的 9 个默认值 | ☐ 待人工 |
| M3 | 会话里调 `mmb_status` | 票未配置/已失效时直说；不出现任何票明文 | ☐ 待人工（本轮已在会话内实调：返回 `dead / code=7700 / form=A`，无明文） |
| M4 | 看设置卡状态区，点一次「立即探测」 | 四行齐全；死票时状态条变红并显示 `code` 与 `restrictAction` | ☐ 待人工 |
| M5 | `ls -la $DSH_HOME/data/dsh-plugin-manmanbuy` | `token.txt` / `dev_id.txt` 为 `0600` 普通文件（非软链） | ✅ 已复查（`0600`、`33` / `29` 字节、非软链） |

操作步骤见 [`docs/install-notes.md`](install-notes.md) §5。

---

## 4. 已裁决、不再修的取舍（复核时按此判，不算缺陷）

来自契约 §19，逐条对应 README「已知限制」：

| 编号 | 行为 | 为什么不是缺陷 | 残余暴露（如实） |
|---|---|---|---|
| **K-19b** | trend `code=1` + 空 `single` → `not_found`，**不记 `alive`** | 不以空曲线当活票证据（保守）；证明票活靠探针与 search | 少一条活票证据，没有假绿风险 |
| **K-19c** | trend 正文不是对象（`null` / `[]` / 字符串）→ `api_error`，**不撤回**既有会话结论 | 用户 2026-11-30「按现状收口」裁决：不拿未知形态去污染已有结论 | 先前的 `alive` 不会被撤回：票活过一次后 trend 回非对象，状态条仍绿，直到下一次探针或 `mmb_search` / `mmb_prom` 撤回它。**不会凭空新增 `alive`** |
| **Q-12** | 判活要「预期成功形态」，但活票的成功响应**未实测**（票死期间无法复现） | 收紧方向偏安全：拿不准就说「无法判定」，不会假绿 | 活票若搜索成功响应里 `searchData` 不是数组，会显示「无法判定」而不是「有效」 |

trend 这两格**没有脚本断言**（t17 指出，t19 登记）：票活后需人工实测一次
（`mmb_trend` 传一个非标准链接 + 一个正常链接），预期分别是 `stage=api_error` 与 `status=ok`。
这是本交付唯一一条「已裁决、但完全没有自动化覆盖」的行为（Q-12 由 N1–N8 做了间接覆盖）。

---

## 5. 交付检查清单（t9）

| 项 | 结果 |
|---|---|
| `README.md` 七节齐全 | ✅ 定位 / 安装（link + 回滚）/ 填票（只读导入 + 手动填 + `dev_id`）/ 探针与状态卡 / 用法（5 工具 + 只有一张设置卡）/ 已知限制 / 价格口径 |
| README 已知限制含 trend 两格 | ✅ §6 第 5 条，注明「用户 2026-11-30 裁决、按现状收口」，并交叉到契约 §19 |
| README 交付说明 | ✅ 顶部：票已死（`7700` / `code=0`）、填新票即用、Hermes 零改动、形态不符显示「无法判定」不假绿 |
| 本文件（`docs/acceptance.md`） | ✅ 逐任务 17 行（t1–t20，跳过不存在的 t2/t3/t7）+ 基线 + 人工项 + 取舍 + 证据路径 |
| `docs/verification.md` 计数 | ✅ 已刷新为 core 294 / client 35 / live 11 PASS 4 SKIP / pack 30 files（70.0 kB）；旧计数不再保留（含 §3.2 无票路径按 v1.3 重写） |
| `package.json` | ✅ `version` 0.1.0；`description` 与能力一致；`keywords` = dsh / dsh-plugin / manmanbuy / price-history / price-tracker / read-only；`files` 仅 `["lib","cordis.patch.yml"]`（`README.md` 由 npm 自动带上，不进 `files`） |
| `.gitignore` | ✅ 新增：`node_modules/`、`lib/`（保留产物供 pack，只是不提交）、`package-lock.json`、`pnpm-lock.yaml`、`*.tgz`、`preview/`、`*.log`、`*.tmp`、`.local/`、编辑器/OS、`.env*` |
| 临时文件与调试产物 | ✅ 仓库只留源码/脚本/文档（`preview/` 为 SSR 预览、已 gitignore）；团队 `/tmp` 下的一次性调试脚本与过期页面截图已删（§6） |
| 不提交 `node_modules` / `package-lock.json` | ✅ 仓库无 `package-lock.json`、无 `*.tgz`；`node_modules/` 与锁文件都在 `.gitignore` 里 |
| 版本号一致性 | ✅ `package.json` / `cordis.patch.yml` 头注释 / README / 证据文件均为 `0.1.0` |
| 票状态表述 | ✅ 全部文档统一写「已失效，填新票即用」，无一处暗示现在能用 |

---

## 6. 证据与复跑

```bash
cd /root/github/repos/dsh-plugin-manmanbuy
npm run build && npm run smoke && npm run verify:install && npm run smoke:live
node scripts/install-profile.mjs --dry-run
```

- 过程日志（本机、可被系统清理）：`/tmp/t9-evidence/*.log`（本轮）、`/tmp/t6-evidence/*`（t6 首测）。
  结论以本文件 §1 的命令与断言编号为准，任何一条都能重跑复现。
- 契约全文：[`docs/contract.md`](contract.md)（v1.5，§19 已知取舍、§16 红线、§17 验收对照）。
- 命令行证据与安全复核（X-1…X-13）：[`docs/verification.md`](verification.md)。
- 安装 / 填票 / 回滚操作卡：[`docs/install-notes.md`](install-notes.md)。
- **Hermes 侧零改动**：本轮与全部历史任务都没有对 Hermes 目录做写操作；旧凭证只被 `readFile` + `stat`
  读过（`smoke:live` 无票路径现在连读都不读）。
