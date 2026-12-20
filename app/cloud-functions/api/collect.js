import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { json, methodNotAllowed, readJson, errorResponse } from "../../shared/http.js";

export async function onRequest({ request }) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  try {
    const body = await readJson(request, { maxBytes: 8192 });
    const service = new LinkTrailService(createStore());
    const event = await service.recordClick({
      code: body.code,
      source: body.source,
      country: body.country,
      device: body.device
    });
    return json({ ok: Boolean(event) }, 202);
  } catch (error) {
    return errorResponse(error);
  }
}
