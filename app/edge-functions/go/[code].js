// Edge hot path for LinkTrail.
// A tiny in-isolate snapshot cache avoids a control-plane round trip for hot links.
// Click logging is dispatched with waitUntil so the 302 never waits on storage.

const SNAPSHOT_TTL_MS = 30000;
const CACHE_NAMESPACE = "linktrail-edge-snapshot-v1";
let snapshotCache = { origin: "", at: 0, data: null };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function page(status, title, message, origin) {
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · 链迹</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3efe4;color:#11221d;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}.card{max-width:480px;margin:24px;padding:40px 36px;background:#fffdf7;border:1.5px solid #11221d;box-shadow:5px 5px 0 #11221d}.tag{font:700 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.14em;color:#d64424}.card h1{margin:18px 0 10px;font-size:30px;line-height:1.2}.card p{margin:0 0 26px;color:#56645c;line-height:1.75}.card a{display:inline-block;padding:12px 18px;background:#11221d;color:#f3efe4;text-decoration:none;font-weight:700;font-size:14px}.card a:hover{background:#d64424}</style></head><body><main class="card"><div class="tag">LINKTRAIL / 404 LEDGER</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a href="${escapeHtml(origin)}/">回到链迹账本 →</a></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function pickSource(request) {
  const raw = request.headers.get("referer") || "";
  if (!raw) return "direct";
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "direct";
    return url.hostname.toLowerCase().replace(/^www\./, "").slice(0, 80) || "direct";
  } catch {
    return "direct";
  }
}

function pickDevice(request) {
  const ua = request.headers.get("user-agent") || "";
  if (!ua) return "unknown";
  if (/bot|crawler|spider|slurp|preview/i.test(ua)) return "bot";
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobile|iphone|android/i.test(ua)) return "mobile";
  return "desktop";
}

function pickCountry(request) {
  const eo = request.eo || {};
  const nested = eo.geo || eo.geoInfo || eo.location || {};
  const value =
    nested.countryCodeAlpha2 ||
    nested.countryCode ||
    nested.country ||
    eo.countryCodeAlpha2 ||
    eo.countryCode ||
    eo.country ||
    "";
  return String(value).toUpperCase().slice(0, 24);
}

async function openSnapshotCache() {
  try {
    if (typeof caches !== "undefined" && typeof caches.open === "function") {
      return await caches.open(CACHE_NAMESPACE);
    }
  } catch {
    // Cache API is an optimization; resolution still works without it.
  }
  return null;
}

async function getSnapshot(origin, force) {
  const cache = await openSnapshotCache();
  const cacheKey = new Request(`${origin}/__linktrail_snapshot__?v=1`);
  if (cache && !force) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const data = await cached.json();
        const generatedAt = Date.parse(data?.generatedAt || "");
        if (data?.links && Number.isFinite(generatedAt) && Date.now() - generatedAt < SNAPSHOT_TTL_MS) {
          return { data, state: "hit" };
        }
      }
    } catch {
      // Ignore malformed cache entries and refresh from the cloud control plane.
    }
  }
  try {
    const response = await fetch(`${origin}/api/snapshot`, {
      headers: { Accept: "application/json", "X-LinkTrail-Client": "edge-redirect" }
    });
    if (!response.ok) throw new Error(`snapshot HTTP ${response.status}`);
    const data = await response.json();
    if (!data || typeof data !== "object" || !data.links || typeof data.links !== "object") {
      throw new Error("snapshot payload is malformed");
    }
    snapshotCache = { origin, at: Date.now(), data };
    if (cache) {
      try {
        await cache.put(
          cacheKey,
          new Response(JSON.stringify(data), {
            headers: { "Content-Type": "application/json", "Cache-Control": "s-maxage=30" }
          })
        );
      } catch {
        // A cache write failure must not break the redirect path.
      }
    }
    return { data, state: force ? "refresh" : "miss" };
  } catch (error) {
    if (cache) {
      try {
        const stale = await cache.match(cacheKey);
        if (stale) return { data: await stale.json(), state: "stale" };
      } catch {}
    }
    if (snapshotCache.data && snapshotCache.origin === origin) {
      return { data: snapshotCache.data, state: "stale" };
    }
    return { data: null, state: "error", error };
  }
}

export async function onRequest(context) {
  const { request, params } = context;
  const origin = new URL(request.url).origin;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const code = String(params?.code || "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(code)) {
    return page(404, "这条短链没有记账", "后缀格式不对，或者它从未被创建。回账本再生成一条吧。", origin);
  }

  let lookup = await getSnapshot(origin, false);
  let entry = lookup.data?.links?.[code];
  if (!entry && lookup.data) {
    lookup = await getSnapshot(origin, true);
    entry = lookup.data?.links?.[code];
  }
  if (!lookup.data) {
    return page(503, "账本正在翻页", "短链解析服务暂时不可用，请稍等几秒再试。", origin);
  }
  if (!entry) {
    return page(404, "这条短链没有记账", `后缀 ${code} 不存在，可能已过期或被清理。`, origin);
  }
  if (entry.e && Number(entry.e) <= Date.now()) {
    return page(410, "这条短链已经过期", "演示短链的有效期为 30 天。回账本可以再生成一条新的。", origin);
  }
  if (typeof entry.u !== "string" || !entry.u.startsWith("https://")) {
    return page(502, "目标地址不可用", "这条短链保存的目标地址无效，已停止跳转。", origin);
  }

  const device = pickDevice(request);
  if (entry.s) {
    // Link preview crawlers should not burn a one-time link before its recipient opens it.
    if (device !== "bot") {
      let allowed = false;
      try {
        const gate = await fetch(`${origin}/api/consume`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code })
        });
        if (gate.ok) {
          const result = await gate.json().catch(() => null);
          allowed = Boolean(result?.allowed);
        }
      } catch {}
      if (!allowed) {
        return page(410, "这条一次性短链已经使用", "它只在第一次成功跳转时有效。需要再发一次，可以在账本里重新生成。", origin);
      }
    }
  }
  const payload = JSON.stringify({
    code,
    source: pickSource(request),
    device,
    country: pickCountry(request)
  });
  const logClick = fetch(`${origin}/api/collect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload
  }).catch(() => {});
  if (typeof context.waitUntil === "function") context.waitUntil(logClick);

  return new Response(null, {
    status: 302,
    headers: {
      Location: entry.u,
      "Cache-Control": "no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "X-LinkTrail-Cache": lookup.state
    }
  });
}