export const STORE_NAME = "linktrail-data";
export const LINK_PREFIX = "links/";
export const CLICK_PREFIX = "clicks/";
export const CLAIM_PREFIX = "claims/";
export const HEALTH_KEY = "meta/health.json";
export const CODE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/;
export const CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const TZ_OFFSET_MS = 8 * 60 * 60 * 1000;
export const VERSION = "1.4.0";

const DAY_MS = 24 * 60 * 60 * 1000;
export const PUBLIC_LINK_LIMIT = 200;
export const DEFAULT_PUBLIC_EXPIRY = "30d";
export const PUBLIC_EXPIRY_OPTIONS = {
  "1d": DAY_MS,
  "7d": 7 * DAY_MS,
  "30d": 30 * DAY_MS,
  "90d": 90 * DAY_MS,
  "never": null
};
