// Cloudflare Worker backup entry for LinkTrail.
// The stable Worker URL mints a fresh EdgeOne Makers signed preview URL on demand,
// so it does not depend on GitHub Pages or a pre-generated 3-hour signed link.
//
// Secret binding required: MAKERS_TOKEN (Makers bearer token, set as secret_text).
// Routes:
//   GET /                 -> 302 to fresh signed EdgeOne project root
//   GET /?go=<code>       -> 302 to fresh signed EdgeOne /go/<code>
//   GET /go/<code>        -> 302 to fresh signed EdgeOne /go/<code>
//   GET /__health         -> static health JSON (does not call Makers)
// All other paths return 404. Only GET/HEAD are allowed.

const TARGET_HOST = "linktrail.edgeone.run";
const CODE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/;
const CACHE_MS = 2 * 60 * 60 * 1000; // Makers preview signature lives about 3 hours; refresh at 2h.
let cachedSignature = null;

function htmlPage(title, body, status = 200) {
  return new Response(
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · 链迹 LinkTrail</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3efe4;color:#11221d;font-family:"PingFang SC","Microsoft YaHei",sans-serif}.card{max-width:520px;margin:24px;padding:30px 32px;background:#fffdf7;border:1.6px solid #11221d;box-shadow:8px 8px 0 #e84c2a}.k{font:700 11px "SF Mono",Menlo,monospace;color:#e84c2a;letter-spacing:.06em}.card h1{font:900 32px "Songti SC",Georgia,serif;margin:10px 0 12px}.card p{font-size:14px;line-height:1.8;color:#40534a}.card a{color:#11221d;font-weight:700}</style></head><body><main class="card"><div class="k">LINKTRAIL / CLOUDFLARE WORKER BACKUP</div><h1>${title}</h1><p>${body}</p><p><a href="https://youxing-max.github.io/linktrail/">回到 GitHub 固定入口 →</a></p></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  );
}

async function getSignature(env, nowMs) {
  if (cachedSignature && nowMs - cachedSignature.cachedAt < CACHE_MS && cachedSignature.expiresAt > nowMs + 10 * 60 * 1000) {
    return cachedSignature;
  }
  if (!env || !env.MAKERS_TOKEN) throw new Error("MAKERS_TOKEN secret binding missing");
  const response = await fetch("https://pages-api.edgeone.ai/v1", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.MAKERS_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ Action: "DescribePagesEncipherToken", Text: TARGET_HOST })
  });
  if (!response.ok) throw new Error(`Makers API HTTP ${response.status}`);
  const data = await response.json();
  const result = data?.Data?.Response;
  if (!result?.Token || !result?.Timestamp) throw new Error("Makers API returned no signature");
  const issuedMs = Number(result.Timestamp) * 1000;
  if (!Number.isFinite(issuedMs)) throw new Error("Makers API returned invalid timestamp");
  cachedSignature = {
    token: String(result.Token),
    timestamp: String(result.Timestamp),
    cachedAt: nowMs,
    expiresAt: issuedMs + 3 * 60 * 60 * 1000
  };
  return cachedSignature;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405, headers: { "Allow": "GET, HEAD", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/__health") {
      return new Response(JSON.stringify({ ok: true, service: "linktrail-cloudflare-backup", mode: "dynamic-signature" }), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    let code = null;
    const pathMatch = url.pathname.match(/^\/go\/([^/]+)\/?$/);
    if (pathMatch) {
      code = decodeURIComponent(pathMatch[1]);
    } else if (url.pathname === "/" || url.pathname === "/index.html") {
      const rawCode = url.searchParams.get("go");
      code = rawCode ? rawCode : null;
    } else {
      return htmlPage("这里没有这条路径", "备用入口只接受根路径、?go=短码 与 /go/短码。", 404);
    }
    if (code !== null) {
      code = String(code).toLowerCase();
      if (!CODE_RE.test(code)) return htmlPage("短码格式不正确", "短码应为 3-24 位小写字母、数字、短横线或下划线。", 400);
    }
    let signature;
    try {
      signature = await getSignature(env, Date.now());
    } catch (error) {
      console.log("backup signature error", error && error.message ? error.message : String(error));
      return htmlPage("备用入口暂时不可用", "Cloudflare Worker 没能从 Makers API 拿到新的预览签名，请稍后重试，或直接访问 <a href=\"https://youxing-max.github.io/linktrail/\">GitHub 固定入口</a>。", 502);
    }
    const base = new URL(`https://${TARGET_HOST}/`);
    base.searchParams.set("eo_token", signature.token);
    base.searchParams.set("eo_time", signature.timestamp);
    let target = base;
    if (code) {
      target = new URL(`/go/${encodeURIComponent(code)}`, base.origin);
      target.search = base.search;
    }
    return new Response(null, {
      status: 302,
      headers: {
        "Location": target.toString(),
        "Cache-Control": "no-store, max-age=0",
        "X-LinkTrail-Backup": "cloudflare-worker"
      }
    });
  }
};
