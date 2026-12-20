import { AppError } from "./validation.js";

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...BASE_HEADERS, ...extraHeaders }
  });
}

export function methodNotAllowed(allow) {
  return json({ error: "METHOD_NOT_ALLOWED", message: "该接口不支持此请求方法。" }, 405, { Allow: allow });
}

export async function readJson(request, { maxBytes = 32768 } = {}) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new AppError("BODY_TOO_LARGE", "请求体过大。", 413);
  }
  if (!text.trim()) return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AppError("INVALID_JSON", "请求体不是有效的 JSON。", 400);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("INVALID_JSON", "请求体必须是 JSON 对象。", 400);
  }
  return value;
}

export function errorResponse(error, logger = console) {
  if (error instanceof AppError) {
    return json({ error: error.code, message: error.message }, error.status);
  }
  const code = error?.code;
  if (code === "QUOTA_EXCEEDED" || code === "RATE_LIMITED") {
    return json({ error: "STORAGE_BUSY", message: "账本存储暂时繁忙，请稍后再试。" }, 503);
  }
  logger?.error?.("[linktrail] unhandled error", error);
  return json({ error: "INTERNAL_ERROR", message: "服务暂时开小差，请稍后再试。" }, 500);
}
