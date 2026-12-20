import { createHash, timingSafeEqual } from "node:crypto";

export function hashManageToken(token) {
  return createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}

export function isManageTokenValid(storedHash, provided) {
  if (typeof storedHash !== "string" || !/^[0-9a-f]{64}$/.test(storedHash)) return false;
  if (typeof provided !== "string" || !provided) return false;
  const actual = Buffer.from(hashManageToken(provided), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
