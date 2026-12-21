import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { json, methodNotAllowed, readJson, errorResponse } from "../../shared/http.js";

function publicLink(link) {
  return {
    code: link.code,
    title: link.title,
    targetUrl: link.targetUrl,
    createdAt: link.createdAt,
    expiresAt: link.expiresAt,
    expiry: link.expiry || null,
    isDemo: link.isDemo,
    singleUse: Boolean(link.singleUse),
    usedAt: link.usedAt || null,
    manageToken: link.manageToken || undefined,
    shortPath: `/go/${link.code}`
  };
}

// Public creation endpoint. Anyone can shorten any public https destination;
// unsafe protocols, embedded credentials, non-standard ports and private hosts are rejected.
export async function onRequest({ request }) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  try {
    const body = await readJson(request, { maxBytes: 16384 });
    const service = new LinkTrailService(createStore());
    const link = await service.createLink({
      targetUrl: body.targetUrl,
      title: body.title,
      code: body.code,
      expiry: body.expiry,
      singleUse: Boolean(body.singleUse),
      isDemo: true
    });
    console.log(`[linktrail] public link created code=${link.code} expiry=${link.expiry}`);
    return json({ ok: true, link: publicLink(link) }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
