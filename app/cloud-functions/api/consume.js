import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { json, methodNotAllowed, readJson, errorResponse } from "../../shared/http.js";

// Atomically consumes a single-use link. The edge function calls this immediately before
// returning 302, so only the first successful visitor gets through.
export async function onRequest({ request }) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  try {
    const body = await readJson(request, { maxBytes: 2048 });
    const service = new LinkTrailService(createStore());
    const result = await service.consumeSingleUseLink(body.code);
    if (result.allowed) console.log(`[linktrail] single-use link consumed code=${result.code}`);
    return json({ ok: true, allowed: Boolean(result.allowed), reason: result.reason || null }, 200);
  } catch (error) {
    return errorResponse(error);
  }
}
