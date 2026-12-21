# LinkTrail Cloudflare Worker 备用入口

固定地址：

- 应用入口：`https://linktrail.youxing-max.workers.dev/`
- 短链入口：`https://linktrail.youxing-max.workers.dev/?go=<code>` 或 `/go/<code>`
- 健康检查：`https://linktrail.youxing-max.workers.dev/__health`

用途：GitHub Pages / Actions 刷新链路之外的备用永久入口。Worker 每次（缓存 2 小时）调用 Makers API 的 `DescribePagesEncipherToken` 取得最新预览签名并 302 到 EdgeOne，不依赖预先生成的 3 小时签名文件。

## 部署

1. 在 Cloudflare Workers 创建名为 `linktrail` 的 Worker；
2. 添加 Secret：`MAKERS_TOKEN`（具备生成 Makers 预览签名权限的 Makers Token，不要写进源码或仓库）；
3. 上传 `worker.mjs` 作为 ES Module；`workers.dev` 账号子域名已迁移为 `youxing-max`（账号下其他 Worker 的 workers.dev 地址随之迁移，routes/custom domains 不受影响）。

## 注意

- Worker 仅做固定入口跳转，真正的应用、API、Edge Function 与 Blob 仍部署在 EdgeOne Makers。
- 该入口是 Cloudflare Workers 平台域名，不是 EdgeOne 自定义域名；中国大陆网络访问 `workers.dev` 的稳定性和速度需按实际网络验证。
- 不保存/记录用户请求参数或短码到日志；仅 Makers API 错误时记录错误消息。
