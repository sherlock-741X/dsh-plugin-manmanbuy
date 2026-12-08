# dsh-plugin-manmanbuy

慢慢买（manmanbuy）只读插件：**比价搜索 + 历史价格曲线 + 微信扫码登录**。

> 0.2.0 起**只用网页通道**。此前依赖微信小程序 `3rd_session` 的通道已整体删除——那个票只能由真实微信客户端签发，需要人工抓包更新，不可持续。

## 装什么 / 怎么用

| 工具 | 用途 | 需要登录 |
|---|---|---|
| `mmb_login` | `start` 出二维码 · `poll` 查扫码 · `status` 看登录态 · `logout` 退出 | — |
| `mmb_search` | 关键词比价，返回价格与优惠标签（历史最低 / 历史新低 / 低于618） | 否 |
| `mmb_trend` | 商品历史价格曲线 + 五要素摘要 | 是 |
| `mmb_status` | 插件总览：登录态、探针、最近错误 | — |

设置页（插件设置卡）里点「生成登录二维码」，微信扫一下即可；二维码由服务端直接生成，不弹浏览器。

## 登录与凭据

- 登录走网页端「微信扫码登录」：`home.manmanbuy.com/reg.ashx?method=weixinQrCodeToken` 出码，`weixinQrCodeCheck` 轮询。
- 登录成功后拿到的 cookie 是**账号级凭据**（域 `.manmanbuy.com`，有效期约一年），只落 `web-session.json`（0600），
  **不进配置文件、不进日志、不回显任何值**。
- 退出登录 = 清空本地 cookie（不吊销服务端会话）。

数据目录：`$DSH_HOME/data/dsh-plugin-manmanbuy/`

```
web-session.json  0600  登录 cookie（唯一凭据文件）
state.json              会话结论 / 探针 / 最近错误 / 上次成功
settings.json           页签写入的 proxy、probeIntervalMin 覆盖
engine.log              探针与登录日志（不含凭据）
```

## 请求为什么要「像真浏览器」

网页端对非浏览器客户端有明显的降级行为。实测：同一个搜索 URL，用简化的 UA + 不带 `Accept-Language`
只返回 ~44KB 的瘦页面（不含任何商品行）；带上完整 Chrome UA、`Accept`、`Accept-Language`、`sec-ch-ua*`
后返回 ~198KB 的完整 SSR 页面。因此通道层固定做这几件事：

1. 固定一套真实浏览器头（不含任何伪造/随机指纹）；
2. 维护 cookie 罐：登录 cookie + 每次页面下发的 `ASP.NET_SessionId` 一起回传；
3. 严格顺序：先 `GET` 工具页取 `#ticket`，再带票据 `POST api.ashx`——票据与 session 绑定，跨会话会 `402`；
4. 任意两次请求强制间隔 ≥1.2 秒，不并发。

接口签名（`api.ashx` 的 `token` 参数）由站点 `customRequest.js` 的**行为**实测还原，未内嵌其混淆代码：

```
token = MD5(大写 secret + Σ(排序后 大写键+大写值) + 大写 secret).toUpperCase()
Authorization = "BasicAuth " + 票据(末 4 位挪到最前)
```

站点改版时最可能需要动的是：`signParams`（secret 变化）、`parseSearchRows`（搜索页结构变化）、
以及上游字段名（`currentPrice` / `lowerPrice` / `datePrice`）。

## 探针

定时打开一次工具页，看页面里是否还有「历史优惠」块来判断登录态；未登录直接 `skipped`（不算结论），
网络/解析异常记 `unknown`（不误判为失效），只有明确失效才记 `dead` 并写 `★` 事件日志。

间隔默认 360 分钟，可在设置页改（0 = 关闭）。

## 已知边界

- **到手价按关键词查**（原 `mmb_prom`）在网页通道下不可用：搜索结果只给促销页链接，而促销页要过人机验证。
  需要到手价时用 `mmb_trend`（序列标签本身就是「到手价」）。
- 只读：不提供下单、改价、收藏等写操作。
- 低频自用：不做并发抓取，不内置代理池/指纹伪装。

## 开发

```bash
npm run build        # 编译服务端 + 客户端并包装
npm run smoke:core   # 离线：签名向量 / 解析 / 持久化 / 工具前置条件（零外网）
npm run smoke:client # 离线：客户端只注册一张卡 + 纯函数
npm run smoke:live   # 在线：有登录态才跑真实查询，否则 SKIPPED
```

## License

MIT
