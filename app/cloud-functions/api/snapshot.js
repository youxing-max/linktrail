import { LinkTrailService } from "../../shared/service.js";
import { createStore } from "../../shared/store.js";
import { json, methodNotAllowed, errorResponse } from "../../shared/http.js";

export async function onRequest({ request }) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  try {
    const service = new LinkTrailService(createStore());
    return json(await service.getSnapshot());
  } catch (error) {
    return errorResponse(error);
  }
}
