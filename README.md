# 链迹 LinkTrail · 稳定访问入口

这是 LinkTrail 的固定访问入口层，不是 EdgeOne Makers 自定义域名，也不替代项目本身。

- 固定入口：https://youxing-max.github.io/linktrail/
- 实际部署：EdgeOne Makers 项目 `linktrail`（`makers-dgr9wemkrxzm`），Free 套餐，生产部署 `dp75hbdqx5r2`
- 访问流程：GitHub Pages 固定入口 → GitHub Actions 通过 Makers API 获取当前有效的官方签名预览地址 → 自动跳转到 EdgeOne Makers 上的真实部署。
- 官方默认预览域名在中国大陆按规则约有 3 小时签名有效期。`scripts/refresh.mjs` 在入口签发超过 45 分钟后申请新的签名；`.github/workflows/refresh.yml` 每 20 分钟检查一次，并在内容变化时提交 `index.html` 与 `latest.json`。
- `MAKERS_TOKEN` 仅存放在本仓库 Actions Secrets，不在页面、仓库文件或日志中输出。
- 页面由 `scripts/refresh.mjs` 生成；手动刷新可运行 `MAKERS_TOKEN=... node scripts/refresh.mjs --force`。
- 该方案免费，但它只是稳定跳转层；正式对外仍建议在 EdgeOne Makers 绑定自有域名并启用 HTTPS。

维护来源：LinkTrail 征文项目。此仓库只保存入口页与刷新脚本，不包含管理员令牌或项目私有密钥。
