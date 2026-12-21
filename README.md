# 链迹 LinkTrail

一条会记账的短链，跑在 **EdgeOne Makers** 上。  
任意公开的 **https** 网站都可以折成一条 `/go/你的后缀`：可选后缀、可选有效期，点击后由 Edge 返回 302，账本记录来源、地区与粗粒度设备，不写 Cookie、不保存原始 IP。

**稳定入口**：https://youxing-max.github.io/linktrail/  
打开固定入口后会自动跳转到项目当前有效的 EdgeOne Makers 官方签名地址；应用与账本实际运行在 `linktrail.edgeone.run` 的 Free 套餐部署上。

> 根目录的 `index.html` / `latest.json` / `scripts/refresh.mjs` 是免费的 GitHub Pages 固定入口层，不是 EdgeOne Makers 自定义域名。应用源码在 [`app/`](./app)。

## 现在能做什么

- **任意公开 HTTPS 网站**：个人网站、作品集、文档、GitHub 仓库、商店、活动页都可以，不再限制为特定目标域名或白名单。
- **自定义短链**：可选 3–24 位后缀（小写字母、数字、短横线、下划线），也可以留空自动生成；可选标题最多 48 字。
- **可选有效期**：1 天、7 天、30 天、90 天或永久有效；默认 30 天，过期自动失效并释放名额。
- **安全边界**：只接受 https；拒绝内嵌用户名密码、非标准端口、localhost / .local / .internal，以及私有、环回、链路本地、保留 IP 地址。仅做 302 跳转，不抓取目标站点内容。
- **点击账本**：今天、近 7 天、累计点击、来源域名排行、设备分布、最近点击流；支持关键词筛选；不购买服务器，不需要 Cookie 同意弹窗。
- **单链数据面板**：每条短链可打开详情，查看累计/今日/近 7 天点击、最近点击时间、7 天柱状走势、来源域名、访问地区与设备分布；数据随 `/api/overview` 一次汇总返回。
- **我的短链（本机自助管理）**：创建成功只返回一次管理凭据，服务端只保存 SHA-256 哈希；浏览器把握手凭据保存在本机 localStorage。可在「我的短链」中复制、生成二维码、修改目标/标题/有效期、暂停/启用、删除；删除会同时清理该短链的点击事件。
- **二维码与分享海报**：除二维码 SVG 外，可生成 900×1200 的品牌分享海报（标题、点击次数、短码、固定入口、二维码）并下载 PNG；海报由浏览器 Canvas 实时绘制，不依赖外部图片服务。
- **UTM 推广参数构造器**：创建短链时可选填 utm_source / utm_medium / utm_campaign，自动安全追加到目标 URL 的查询参数中，方便归因投放效果。
- **一次性短链（云端原子闸门）**：创建时可勾选一次性使用；`POST /api/consume` 通过 Blob `claims/{code}.json` 的 `onlyIfNew: true` 原子占位，并发请求只有一个能通过 302，其余得到 410（缓存刷新后 404）。首个成功点击仍记账一次；已使用后管理接口拒绝重新启用，仅可删除并清理占位与点击。常见预览爬虫 UA 跳过 consume，不会误消耗名额。
- **公开短链分享地址**：`https://youxing-max.github.io/linktrail/?go=<短码>`。固定入口拿到最新签名后转到 `linktrail.edgeone.run/go/<短码>`，任何人无需登录即可打开，签名过期由 Actions 自动续期。
- **管理接口**：管理员通过 Bearer Token 可创建、修改、删除长期链接（`POST` / `PATCH` / `DELETE /api/links`）；公开创建当前最多同时生效 200 条。

## 目录

```text
.
├── index.html / latest.json          # GitHub Pages 固定入口（自动生成）
├── scripts/refresh.mjs               # 定时刷新 Makers 官方签名地址
├── .github/workflows/refresh.yml     # 每 20 分钟检查，超过 45 分钟就续签
└── app/                              # LinkTrail 应用源码（Makers 项目根目录）
    ├── index.html / src/             # Vite + 原生 JS 前端
    ├── shared/                       # 校验、服务层、HTTP、Blob 适配
    ├── cloud-functions/api/          # public-links、links、collect、overview、snapshot、health
    ├── edge-functions/go/[code].js   # 边缘 302 与异步 click 上报
    └── tests/core.test.mjs           # node:test 单元测试
```

## 本地测试与构建

```bash
cd app
npm install
node --test tests/*.test.mjs   # 14 个用例
npm run build                  # Vite 输出 dist/
```

## 创建公开短链

```http
POST /api/public-links
Content-Type: application/json

{ "targetUrl": "https://github.com/youxing-max/linktrail", "title": "LinkTrail 源码", "code": "source", "expiry": "never" }
```

`expiry` 可选 `1d` / `7d` / `30d` / `90d` / `never`，省略为 `30d`。  
成功返回 201，包含 `code`、`shortPath`、`targetUrl`、`expiresAt`、`isDemo` 等字段。旧路径 `POST /api/demo-links` 仍保留兼容。

错误边界示例：非 https 或含账号密码返回 400；内网/保留地址返回 422；重复后缀返回 409；超过 200 条在效公开短链返回 409。

返回体额外包含一次性的 `manageToken`。公开短链管理接口（需要创建时拿到的凭据）：

```http
PATCH /api/manage-link
X-Link-Manage-Token: <manageToken>
Content-Type: application/json

{ "code": "source", "targetUrl": "https://example.org/new", "title": "新标题", "expiry": "90d", "active": true }
```

`DELETE /api/manage-link` + `X-Link-Manage-Token` + body `{ "code": "source" }` 会删除短链与其点击事件。凭据错误返回 403；同一浏览器里「我的短链」面板会自动调用这些接口。

一次性短链由公开固定入口或 Makers 跳转路径调用 `POST /api/consume`（body `{ "code": "short-code" }`）进行首次消费；它是无副作用的原子占位接口，只对 `singleUse: true` 的链接生效，普通链接始终返回 `allowed: false`。

其他接口：`GET /api/overview`、`GET /api/snapshot`、`GET /api/health`、`POST /api/collect`（内部异步记账）。管理员接口需要 `Authorization: Bearer $ADMIN_TOKEN`，支持 `POST` / `PATCH` / `DELETE /api/links`。

## 部署到 EdgeOne Makers

```bash
cd app
makers link -n linktrail             # 选择已有项目或按提示创建
makers env set ADMIN_TOKEN "<随机长令牌>"
makers deploy -n linktrail --json
```

当前线上版本：项目 `linktrail`（`makers-dgr9wemkrxzm`），Free 套餐，最新生产部署 `dpvxql5r14nl`（v1.4.0，2026-12-21 11:34 CST 上线），默认预览域名为 `linktrail.edgeone.run`。默认域名在中国大陆按官方规则需要签名预览地址，约 3 小时有效，所以本仓库根目录提供固定入口层。

根目录入口的 Actions Secret 名称为 `MAKERS_TOKEN`（仅存放在加密的 Actions Secrets 中，不写入页面或日志）。脚本超过 45 分钟才续签，签名本身有效 3 小时。GitHub 的定时排期在免费仓库上实测可能被延迟数小时，因此 workflow 每次被排期或推送触发后会驻留约 5 小时（每 15 分钟检查一次，最多 20 轮）；新的排期会自动取消旧驻留任务并接续。另可用 `workflow_dispatch` + `once=true` 做单次手动刷新。

## 还需要什么才能正式对公众开放

当前版本适合个人或小团队使用、验证和演示；若面向大量陌生用户，还需补上：

1. **防滥用与内容安全**：按 IP/设备的创建限流、人机验证、恶意/钓鱼 URL 信誉检测或黑名单、滥用举报；目前只有 200 条在效总量、有效期回收、协议/端口/内网地址拦截与管理员删除。
2. **跨设备账号与凭据找回**：当前公开创建者已可通过本机管理凭据编辑/暂停/续期/删除自己的链接，但凭据只在创建时的浏览器里；还没有账号登录、云端同步或忘记凭据找回。
3. **可扩展的统计聚合**：`/api/overview` 目前要扫描点击事件对象，约 280 次点击时中位数约 2.9 秒；事件继续增长后应做预聚合或缓存。
4. **稳定自定义域名、HTTPS 与备案**：GitHub Pages 入口只是免费过渡，正式业务应在 EdgeOne Makers 绑定自有域名（并视可用区完成备案）。
5. **合规与运营**：隐私说明、服务条款、滥用联系渠道、监控告警与备份。

## 隐私与许可证

应用不写 Cookie，不保存原始 IP、完整 User-Agent 或来源页查询串；只存点击时间、来源域名、国家/地区代码和粗粒度设备类型。  
这是个人项目的源码，按现状提供，无 SLA；请自行评估使用与部署风险。

- **Cloudflare Worker 备用永久入口**：https://linktrail.489150306abcdefg.workers.dev/ （`?go=<code>` 或 `/go/<code>`；健康检查 `/__health`）。Worker 用加密绑定 `MAKERS_TOKEN` 在服务端向 Makers API 动态取最新预览签名并 302 到 EdgeOne；不依赖 GitHub Pages/Actions，也不保存预生成的 3 小时签名文件。源码：`backup/cloudflare-worker/worker.mjs`。它是 Cloudflare `workers.dev` 平台入口，不是 EdgeOne 自定义域名；中国大陆网络访问 `workers.dev` 的连通性需按实际网络确认。
