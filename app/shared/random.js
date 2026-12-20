import { randomBytes as nodeRandomBytes } from "node:crypto";

export function randomBytes(length) {
  return nodeRandomBytes(length).toString("hex");
}
