import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const statePath = path.join(root, "latest.json");
const indexPath = path.join(root, "index.html");
const HOST = "linktrail.edgeone.run";
const TTL_MS = 3 * 60 * 60 * 1000;
const FRESH_MS = 45 * 60 * 1000;
const ENTRY_TEMPLATE_VERSION = 2;
const force = process.argv.includes("--force") || process.env.FORCE_REFRESH === "true";

let previous = null;
try {
  previous = JSON.parse(fs.readFileSync(statePath, "utf8"));
} catch {}

const now = Date.now();
const previousIsFresh = previous &&
  previous.entryTemplateVersion === ENTRY_TEMPLATE_VERSION &&
  typeof previous.issuedAt === "number" &&
  typeof previous.expiresAt === "number" &&
  now - previous.issuedAt < FRESH_MS &&
  now < previous.expiresAt - 30 * 60 * 1000;

if (!force && previousIsFresh) {
  console.log("Preview entry is still fresh; skipping refresh.");
  process.exit(0);
}

const token = process.env.MAKERS_TOKEN;
if (!token) {
  console.error("MAKERS_TOKEN is not configured.");
  process.exit(1);
}

const response = await fetch("https://pages-api.edgeone.ai/v1", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + token,
    "Content-Type": "application/json"
  },
  body: JSON.stringify({ Action: "DescribePagesEncipherToken", Text: HOST })
});

if (!response.ok) {
  console.error("Makers API HTTP status:", response.status);
  process.exit(1);
}

const payload = await response.json();
if (payload?.Code !== 0) {
  console.error("Makers API returned a non-zero code:", payload?.Code);
  process.exit(1);
}

const data = payload?.Data?.Response ?? payload?.Data ?? payload;
const urlToken = typeof data?.Token === "string" ? data.Token : "";
const timestamp = Number(data?.Timestamp);
if (!urlToken || !Number.isFinite(timestamp)) {
  console.error("Makers API response did not include a usable token and timestamp.");
  process.exit(1);
}

const issuedAt = timestamp * 1000;
const expiresAt = issuedAt + TTL_MS;
const signedUrl = `https://${HOST}?eo_token=${encodeURIComponent(urlToken)}&eo_time=${timestamp}`;
const generatedAt = new Date().toISOString();
const state = { host: HOST, signedUrl, issuedAt, expiresAt, generatedAt, ttlSeconds: 10800, entryTemplateVersion: ENTRY_TEMPLATE_VERSION };
fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");

const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const issuedLocal = new Date(issuedAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>链迹 LinkTrail · 正在打开</title>
<meta name="robots" content="index,nofollow">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 26px; color: #11221d; background-color: #11221d; background-image: radial-gradient(rgba(243,239,228,.1) .7px, transparent .7px); background-size: 6px 6px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
  .card { width: min(760px, 100%); background: #f3efe4; border: 1.5px solid #11221d; box-shadow: 8px 8px 0 #f0502d; padding: clamp(24px, 5vw, 48px); }
  .kicker { display: flex; justify-content: space-between; gap: 12px; color: #51615a; font: 700 11px/1.4 "SF Mono", Menlo, monospace; letter-spacing: .1em; }
  .kicker b { color: #c93d1e; }
  h1 { margin: 18px 0 12px; font-family: "Songti SC", "STSong", serif; font-size: clamp(36px, 7vw, 64px); line-height: 1.08; letter-spacing: -.04em; font-weight: 900; }
  .lead { margin: 0 0 22px; max-width: 610px; color: #384c43; font-size: 15px; line-height: 1.85; }
  .lead strong { color: #11221d; }
  .btn { display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 12px 20px; background: #11221d; color: #f3efe4; border: 1.5px solid #11221d; text-decoration: none; font-weight: 800; font-size: 15px; transition: transform .15s ease, background .15s ease; }
  .btn:hover { background: #f0502d; transform: translateY(-2px); }
  .status { margin-top: 20px; padding-top: 16px; border-top: 1px dashed rgba(17,34,29,.32); color: #5f7067; font: 600 11px/1.8 "SF Mono", Menlo, monospace; }
  .facts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
  .facts span { border: 1px solid rgba(17,34,29,.35); padding: 6px 9px; font: 700 10px/1.35 "SF Mono", Menlo, monospace; color: #31453c; background: #fffdf7; }
  a.plain { color: #11221d; }
  @media (prefers-reduced-motion: reduce) { .btn { transition: none; } }
</style>
</head>
<body>
<main class="card">
  <div class="kicker"><span><b>LINKTRAIL</b> / STABLE ENTRY</span><span>EDGEONE MAKERS · FREE DEPLOYMENT</span></div>
  <h1>正在打开<br>链迹 LinkTrail</h1>
  <p class="lead" id="lead">这是一个固定入口。真正的应用和点击账本运行在 <strong>EdgeOne Makers Free 套餐</strong>的生产部署上；也可以带 <strong>?go=短码</strong> 直接打开一条公开短链。若没有自动跳转，请点击下方按钮。</p>
  <a class="btn" id="enter" href="${esc(signedUrl)}">进入链迹 <span aria-hidden="true">→</span></a>
  <div class="facts"><span>0 台服务器</span><span>EDGE + CLOUD + BLOB</span><span>公开短链固定入口</span><span>签名自动刷新</span></div>
  <p class="status" id="status">当前官方签名签发于 ${esc(issuedLocal)}（北京时间），约 3 小时有效。<br>此页由 GitHub Pages 托管，GitHub Actions 定时向 Makers API 申请新的预览签名。<br>它是访问入口层，不是 EdgeOne Makers 自定义域名；实际部署为 linktrail（Free）。</p>
</main>
<script>
  (function () {
    var rootSigned = ${JSON.stringify(signedUrl)};
    var target = rootSigned;
    var rawCode = new URLSearchParams(window.location.search).get("go");
    var code = rawCode ? String(rawCode).toLowerCase() : "";
    if (/^[a-z0-9][a-z0-9_-]{2,23}$/.test(code)) {
      var signed = new URL(rootSigned);
      var next = new URL("/go/" + encodeURIComponent(code), signed.origin);
      next.search = signed.search;
      target = next.toString();
      document.getElementById("enter").href = target;
      document.getElementById("lead").innerHTML = "正在打开短链 <strong>/go/" + code + "</strong>。请求会被送到 EdgeOne Makers 上的真实部署，再由边缘返回 302。";
      document.title = "链迹 LinkTrail · 正在打开 /go/" + code;
    }
    window.setTimeout(function () { window.location.replace(target); }, 380);
  })();
</script>
</body>
</html>
`;
fs.writeFileSync(indexPath, html);
console.log("Refreshed entry. Issued:", new Date(issuedAt).toISOString(), "Expires:", new Date(expiresAt).toISOString());
