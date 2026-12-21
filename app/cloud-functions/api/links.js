import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { isAdminAuthorized } from "../../shared/auth.js";
import { json, methodNotAllowed, readJson, errorResponse } from "../../shared/http.js";

function publicLink(link) {
  return {
    code: link.code,
    title: link.title,
    targetUrl: link.targetUrl,
    createdAt: link.createdAt,
    expiresAt: link.expiresAt,
    isDemo: link.isDemo,
    singleUse: Boolean(link.singleUse),
    usedAt: link.usedAt || null,
    shortPath: `/go/${link.code}`
  };
}

export async function onRequest({ request, env }) {
  if (!["POST", "PATCH", "DELETE"].includes(request.method)) return methodNotAllowed("POST, PATCH, DELETE");
  try {
    const adminToken = env?.ADMIN_TOKEN || process.env.ADMIN_TOKEN;
    if (!adminToken) {
      return json({ error: "ADMIN_NOT_CONFIGURED", message: "管理员入口尚未配置。" }, 503);
    }
    if (!isAdminAuthorized(request, adminToken)) {
      return json({ error: "UNAUTHORIZED", message: "管理员凭据无效。" }, 401);
    }
    const body = await readJson(request, { maxBytes: 32768 });
    const service = new LinkTrailService(createStore());
    if (request.method === "DELETE") {
      const result = await service.deleteLinkByCode(body.code);
      console.log(`[linktrail] owner link deleted code=${result.code}`);
      return json({ ok: true, ...result }, 200);
    }
    if (request.method === "PATCH") {
      const updated = await service.updateLink(body.code, {
        targetUrl: body.targetUrl,
        title: body.title,
        active: body.active
      });
      console.log(`[linktrail] owner link updated code=${updated.code}`);
      return json({ ok: true, link: publicLink(updated) }, 200);
    }
    const link = await service.createLink(
      {
        targetUrl: body.targetUrl,
        title: body.title,
        code: body.code,
        singleUse: Boolean(body.singleUse),
        isDemo: false
      }
    );
    console.log(`[linktrail] owner link created code=${link.code}`);
    return json({ ok: true, link: publicLink(link) }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
