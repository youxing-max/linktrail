import { timingSafeEqual } from "node:crypto";

export function isAdminAuthorized(request, expectedToken) {
  if (!expectedToken) return false;
  const header = request.headers.get("authorization") || "";
  const provided = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(String(expectedToken), "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
