import { getStore } from "@edgeone/pages-blob";
import { STORE_NAME } from "./constants.js";

export function createStore() {
  return getStore(STORE_NAME);
}
