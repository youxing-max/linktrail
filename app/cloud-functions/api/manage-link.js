import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { json, methodNotAllowed, readJson, errorResponse } from "../../shared/http.js";

function managedLink(link) {
  return {
    code: link.code,
    title: link.title,
    targetUrl: link.targetUrl,
    createdAt: link.createdAt,
    updatedAt: link.updatedAt || null,
    expiresAt: link.expiresAt,
    expiry: link.expiry || null,
    active: link.active !== false,
    isDemo: Boolean(link.isDemo),
    singleUse: Boolean(link.singleUse),
    usedAt: link.usedAt || null,
    shortPath: `/go/${link.code}`
  };
}

// Self-service management for links created by a visitor. The raw token is returned only
// by the creation response; this endpoint receives it in X-Link-Manage-Token.
export async function onRequest({ request }) {
  if (request.method !== "PATCH" && request.method !== "DELETE") return methodNotAllowed("PATCH, DELETE");
  try {
    const body = await readJson(request, { maxBytes: 16384 });
    const manageToken = request.headers.get("x-link-manage-token") || "";
    if (!manageToken) {
      return json({ error: "MANAGE_TOKEN_REQUIRED", message: "缺少管理凭据；请在创建这条短链的浏览器中管理它。" }, 401);
    }
    const service = new LinkTrailService(createStore());
    if (request.method === "PATCH") {
      const updated = await service.updateOwnedLink(body.code, manageToken, {
        targetUrl: body.targetUrl,
        title: body.title,
        expiry: body.expiry,
        active: body.active
      });
      console.log(`[linktrail] owned link updated code=${updated.code}`);
      return json({ ok: true, link: managedLink(updated) }, 200);
    }
    const result = await service.deleteOwnedLink(body.code, manageToken);
    console.log(`[linktrail] owned link deleted code=${result.code}`);
    return json({ ok: true, ...result }, 200);
  } catch (error) {
    return errorResponse(error);
  }
}
